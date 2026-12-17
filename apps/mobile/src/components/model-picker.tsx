import { Effort, type ModelInfo } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { ScrollView, View } from 'react-native';

import { EFFORT_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api } from '@/lib/session';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { HarnessLogo } from './harness-logo';

import { Chip, Spinner, Txt } from './ui';

export interface ModelValue {
  harness?: string;
  model?: string;
  effort?: Effort;
}

/** Harness → model → effort chips. Models come from GET /api/harness/:id/models. */
export function ModelPicker({ value, onChange }: { value: ModelValue; onChange: (v: ModelValue) => void }) {
  const c = useColors();
  const instance = useApp((s) => s.instance);
  const auth = useApp((s) => s.harnessAuth);
  const harnesses = (instance?.harnesses ?? []).filter((h) => h.enabled);
  const harness = value.harness ?? instance?.defaultHarness;
  const models = useQuery({
    queryKey: qk.models(harness ?? ''),
    queryFn: () => api().call('GET /api/harness/:id/models', { params: { id: harness! } }),
    enabled: !!harness,
  });
  const list: ModelInfo[] = models.data ?? [];
  const current = list.find((m) => m.id === value.model);
  const efforts = current?.efforts.length ? current.efforts : Effort.options;

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Txt variant="label" muted>
          Harness
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {harnesses.map((h) => {
            const ready = auth.find((a) => a.harness === h.id)?.status === 'ready';
            return (
              <Chip
                key={h.id}
                label={ready ? h.label : `${h.label} (nicht verbunden)`}
                left={<HarnessLogo harnessId={h.id} size={15} color={h.id === harness ? c.onAccent : c.text} />}
                selected={h.id === harness}
                onPress={() => {
                  haptic.select();
                  onChange({ harness: h.id, model: undefined, effort: undefined });
                }}
              />
            );
          })}
          {harnesses.length === 0 ? <Txt muted>Keine Harnesses aktiv.</Txt> : null}
        </View>
      </View>
      <View style={{ gap: space.sm }}>
        <Txt variant="label" muted>
          Modell
        </Txt>
        {models.isLoading ? (
          <Spinner />
        ) : list.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {list.map((m) => (
              <Chip key={m.id} label={m.isDefault ? `${m.label} · Standard` : m.label} selected={m.id === value.model || (!value.model && !!m.isDefault)} onPress={() => {
                  haptic.select();
                  onChange({ ...value, harness, model: m.id });
                }} />
            ))}
          </ScrollView>
        ) : (
          <Txt variant="small" muted>
            {value.model ? `Aktuell: ${value.model}` : 'Standardmodell des Harness'}
          </Txt>
        )}
      </View>
      <View style={{ gap: space.sm }}>
        <Txt variant="label" muted>
          Effort
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {efforts.map((e) => (
            <Chip key={e} small label={EFFORT_LABEL[e] ?? e} selected={value.effort === e} onPress={() => {
                haptic.select();
                onChange({ ...value, harness, effort: value.effort === e ? undefined : e });
              }} />
          ))}
        </View>
      </View>
    </View>
  );
}
