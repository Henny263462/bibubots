import type { Bot } from '@bibubots/shared';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { useColors } from '@/lib/theme';

import { Row, RowIcon, Section, ToggleRow } from '../ui';
import { patchBot } from './use-bot-draft';

/** "Erweitert": own box and archive (immediate), delete (confirmed). Every bot can use every tool. */
export function BotAdvanced({ bot }: { bot: Bot }) {
  const c = useColors();

  function remove() {
    haptic.warn();
    Alert.alert(`${bot.name} löschen?`, 'Der Bot, sein Chat, sein Gedächtnis und seine Routinen werden entfernt.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          haptic.warn();
          try {
            await api().call('DELETE /api/bots/:id', { params: { id: bot.id } });
            router.dismissTo('/');
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  return (
    <>
      <Section title="Erweitert">
        <ToggleRow
          first
          left={<RowIcon name="server" />}
          title="Eigene Box"
          subtitle="Arbeitet isoliert in einem eigenen Container."
          value={bot.isolated}
          onChange={(isolated) => void patchBot(bot, { isolated }, (b) => (b.isolated ? 'Eigene Box an' : 'Eigene Box aus'))}
        />
        <Row
          left={<RowIcon name="archive" />}
          title={bot.archivedAt ? 'Wiederherstellen' : 'Archivieren'}
          subtitle={bot.archivedAt ? 'Der Bot erscheint wieder in der Liste.' : 'Blendet den Bot aus, ohne etwas zu löschen.'}
          onPress={() => void patchBot(bot, { archived: !bot.archivedAt }, (b) => (b.archivedAt ? 'Bot archiviert' : 'Bot wiederhergestellt'))}
        />
        <Row left={<RowIcon name="trash" color={c.danger} />} title="Bot löschen" danger onPress={remove} />
      </Section>
    </>
  );
}
