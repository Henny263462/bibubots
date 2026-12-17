import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { BotAvatar } from '@/components/bot-avatar';
import { AccountSection } from '@/components/extensions/account-section';
import { ExtIcon } from '@/components/extensions/ext-icon';
import { invalidateAll, putExtension, STATUS_LABEL, useInstalled } from '@/components/extensions/ext-queries';
import { ToolPolicies, usePatchExtension } from '@/components/extensions/tool-policies';
import { Empty, Header, Row, Section, Spinner, Toggle, ToggleRow, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

/** One installed MCP server: on/off, accounts, which bots, tool gates, reload, remove. */
export default function ExtensionDetailScreen() {
  const { id, connect } = useLocalSearchParams<{ id: string; connect?: string }>();
  const c = useColors();
  const qc = useQueryClient();
  const q = useInstalled();
  const ext = q.data?.extensions.find((e) => e.id === id);
  const patch = usePatchExtension();
  const bots = useApp(useShallow((s) => Object.values(s.bots).filter((b) => !b.archivedAt)));
  const sorted = useMemo(() => [...bots].sort((a, b) => a.name.localeCompare(b.name, 'de')), [bots]);
  const [refreshing, setRefreshing] = useState(false);

  if (!ext) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Erweiterung" />
        {q.isLoading ? (
          <View style={{ paddingVertical: space.xxl }}>
            <Spinner />
          </View>
        ) : (
          <Empty title="Nicht gefunden" text="Diese Erweiterung ist nicht mehr installiert." />
        )}
      </View>
    );
  }
  const e = ext;

  async function refresh() {
    setRefreshing(true);
    try {
      putExtension(qc, await api().call('POST /api/extensions/:id/refresh', { params: { id: e.id } }));
      haptic.success();
    } catch (err) {
      showToast('error', errorText(err));
    } finally {
      setRefreshing(false);
    }
  }

  function remove() {
    Alert.alert(`${e.name} entfernen?`, 'Verbundene Konten werden getrennt, und deine Bots können die Werkzeuge nicht mehr nutzen.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Entfernen',
        style: 'destructive',
        onPress: async () => {
          haptic.warn();
          try {
            await api().call('DELETE /api/extensions/:id', { params: { id: e.id } });
            invalidateAll(qc);
            router.back();
          } catch (err) {
            showToast('error', errorText(err));
          }
        },
      },
    ]);
  }

  const selected = new Set(e.botIds ?? []);
  function toggleBot(botId: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(botId);
    else next.delete(botId);
    const botIds = sorted.map((b) => b.id).filter((b) => next.has(b));
    void patch(e, { botIds }, { botIds });
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={e.name} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <ExtIcon icon={e.icon} name={e.name} size={56} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="title" numberOfLines={2}>
              {e.name}
            </Txt>
            <Txt variant="small" muted>
              {e.enabled ? STATUS_LABEL[e.status] : STATUS_LABEL.disabled}
            </Txt>
          </View>
        </View>
        {e.description ? (
          <Txt muted style={{ marginBottom: space.lg }}>
            {e.description}
          </Txt>
        ) : null}
        {e.error && e.status === 'error' ? (
          <View style={[styles.error, { borderColor: c.danger }]}>
            <Txt variant="small" color={c.danger}>
              {e.error}
            </Txt>
          </View>
        ) : null}

        <Section>
          <ToggleRow first title="Eingeschaltet" subtitle="Aus: kein Bot sieht die Werkzeuge" value={e.enabled} onChange={(v) => void patch(e, { enabled: v }, { enabled: v })} />
        </Section>

        <AccountSection ext={e} autoConnect={connect === '1'} />

        <Section title="Bots">
          <ToggleRow
            first
            title="Alle Bots"
            subtitle={e.botIds === null ? 'Jeder deiner Bots darf ihn nutzen' : `${selected.size} von ${sorted.length} Bots`}
            value={e.botIds === null}
            onChange={(all) => {
              const botIds = all ? null : sorted.map((b) => b.id);
              void patch(e, { botIds }, { botIds });
            }}
          />
          {e.botIds !== null
            ? sorted.map((b) => (
                <Row key={b.id} title={b.name} left={<BotAvatar appearance={b.appearance} state="idle" size={30} animated={false} />} right={<Toggle value={selected.has(b.id)} onChange={(on) => toggleBot(b.id, on)} />} />
              ))
            : null}
        </Section>

        <ToolPolicies ext={e} />

        <Section>
          <Row first title="Neu laden" subtitle="Werkzeuge und Status neu abfragen" right={refreshing ? <Spinner /> : undefined} onPress={refreshing ? undefined : () => void refresh()} />
          <Row title="Entfernen" danger onPress={remove} />
        </Section>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.md },
  error: { borderWidth: 1, borderRadius: 14, padding: space.md, marginBottom: space.lg },
});
