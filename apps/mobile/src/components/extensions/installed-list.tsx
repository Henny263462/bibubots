import type { Extension, Plugin } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { Empty, IconButton, Row, RowIcon, Section, Spinner } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { ExtIcon } from './ext-icon';
import { invalidateAll, STATUS_LABEL, useInstalled } from './ext-queries';

function subtitle(e: Extension, plugins: Plugin[]) {
  const parts = [e.enabled ? STATUS_LABEL[e.status] : STATUS_LABEL.disabled];
  if (e.accounts.length > 1) parts.push(`${e.accounts.length} Konten`);
  else if (e.accounts[0]) parts.push(e.accounts[0].label);
  const plugin = e.pluginId ? plugins.find((p) => p.id === e.pluginId) : null;
  if (plugin) parts.push(`aus ${plugin.name}`);
  return parts.join(' · ');
}

export function InstalledList() {
  const c = useColors();
  const qc = useQueryClient();
  const q = useInstalled();
  const extensions = q.data?.extensions ?? [];
  const plugins = q.data?.plugins ?? [];

  function removePlugin(p: Plugin) {
    Alert.alert(`${p.name} entfernen?`, 'Die Skills und MCP-Server aus diesem Plugin werden mit entfernt.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Entfernen',
        style: 'destructive',
        onPress: async () => {
          haptic.warn();
          try {
            await api().call('DELETE /api/plugins/:id', { params: { id: p.id } });
            invalidateAll(qc);
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  if (q.isLoading) {
    return (
      <View style={{ paddingVertical: space.xxl }}>
        <Spinner />
      </View>
    );
  }
  if (!extensions.length && !plugins.length) {
    return <Empty title="Noch nichts installiert" text="Verbinde Dienste wie Gmail oder Kalender, damit deine Bots sie nutzen können." />;
  }
  return (
    <>
      {extensions.length ? (
        <Section title="MCP-Server" footer="Zugangsdaten bleiben auf dem Server und erreichen nie einen Bot.">
          {extensions.map((e, i) => (
            <Row
              key={e.id}
              first={i === 0}
              title={e.name}
              subtitle={subtitle(e, plugins)}
              subtitleLines={1}
              left={<ExtIcon icon={e.icon} name={e.name} size={32} status={e.enabled ? e.status : 'disabled'} />}
              chevron
              onPress={() => router.push({ pathname: '/extensions/[id]', params: { id: e.id } })}
            />
          ))}
        </Section>
      ) : null}
      {plugins.length ? (
        <Section title="Plugins">
          {plugins.map((p, i) => (
            <Row
              key={p.id}
              first={i === 0}
              title={p.name}
              subtitle={[p.skillIds.length ? `${p.skillIds.length} Skills` : null, p.extensionIds.length ? `${p.extensionIds.length} Server` : null, p.origin.replace(/^github:/, '')].filter(Boolean).join(' · ')}
              subtitleLines={1}
              left={<RowIcon name="archive" />}
              right={<IconButton name="trash" label="Plugin entfernen" size={34} color={c.muted} onPress={() => removePlugin(p)} />}
            />
          ))}
        </Section>
      ) : null}
    </>
  );
}
