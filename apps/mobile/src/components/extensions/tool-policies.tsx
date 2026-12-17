import type { Extension, ToolPolicy } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { Section, Segmented, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { putExtension } from './ext-queries';

const OPTIONS: { value: ToolPolicy; label: string }[] = [
  { value: 'allow', label: 'Erlaubt' },
  { value: 'ask', label: 'Fragen' },
  { value: 'off', label: 'Aus' },
];

/** Optimistic PATCH of an installed server. */
export function usePatchExtension() {
  const qc = useQueryClient();
  return async (ext: Extension, body: { enabled?: boolean; botIds?: string[] | null; toolPolicies?: Record<string, ToolPolicy> }, optimistic: Partial<Extension>) => {
    putExtension(qc, { ...ext, ...optimistic });
    try {
      putExtension(qc, await api().call('PATCH /api/extensions/:id', { params: { id: ext.id }, body }));
    } catch (e) {
      putExtension(qc, ext);
      showToast('error', errorText(e));
    }
  };
}

/** Each tool with its gate: run freely, ask first (approval), or hidden from bots. */
export function ToolPolicies({ ext }: { ext: Extension }) {
  const c = useColors();
  const patch = usePatchExtension();
  if (!ext.tools.length) {
    return (
      <Section title="Werkzeuge">
        <View style={styles.row}>
          <Txt variant="small" muted>
            {ext.status === 'needs_auth' ? 'Die Werkzeuge erscheinen, sobald ein Konto verbunden ist.' : 'Keine Werkzeuge gefunden.'}
          </Txt>
        </View>
      </Section>
    );
  }

  function setPolicy(name: string, policy: ToolPolicy) {
    const toolPolicies = Object.fromEntries(ext.tools.map((t) => [t.name, t.name === name ? policy : t.policy]));
    void patch(ext, { toolPolicies }, { tools: ext.tools.map((t) => (t.name === name ? { ...t, policy } : t)) });
  }

  return (
    <Section title="Werkzeuge" footer="Erlaubt läuft ohne Rückfrage, Fragen zeigt dir vorher eine Freigabe, Aus versteckt das Werkzeug.">
      {ext.tools.map((t, i) => (
        <View key={t.name} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
          <Txt weight="500" numberOfLines={1}>
            {t.title || t.name}
          </Txt>
          {t.description ? (
            <Txt variant="small" muted numberOfLines={2}>
              {t.description}
            </Txt>
          ) : null}
          <View style={{ marginTop: space.sm }}>
            <Segmented value={t.policy} options={OPTIONS} onChange={(p) => setPolicy(t.name, p)} />
          </View>
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 },
});
