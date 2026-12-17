import type { Skill } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';

import { Empty, Section, Spinner, Toggle, Row } from '@/components/ui';
import { api, errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { space } from '@/lib/theme';

import { putSkill, useAllSkills } from './ext-queries';

/** Skills with an on/off switch. */
export function SkillsList() {
  const qc = useQueryClient();
  const q = useAllSkills();
  const bots = useApp((s) => s.bots);

  async function toggle(s: Skill, enabled: boolean) {
    putSkill(qc, { ...s, enabled });
    try {
      putSkill(qc, await api().call('PATCH /api/skills/:id', { params: { id: s.id }, body: { enabled } }));
    } catch (e) {
      putSkill(qc, s);
      showToast('error', errorText(e));
    }
  }

  if (q.isLoading) {
    return (
      <View style={{ paddingVertical: space.xxl }}>
        <Spinner />
      </View>
    );
  }
  if (!q.data?.length) return <Empty title="Noch keine Skills" text="Skills legst du am Computer an oder lädst sie von GitHub." />;
  return (
    <Section title={`${q.data.length} Skills`} footer="Ausgeschaltete Skills sehen deine Bots nicht. Bearbeiten geht am Computer.">
      {q.data.map((s, i) => (
        <Row
          key={s.id}
          first={i === 0}
          title={s.name}
          subtitle={[s.botId ? (bots[s.botId]?.name ?? 'Bot') : 'Alle Bots', s.description].filter(Boolean).join(' · ')}
          right={<Toggle value={s.enabled} onChange={(v) => void toggle(s, v)} />}
        />
      ))}
    </Section>
  );
}
