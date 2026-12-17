import type { Message } from '@bibubots/shared';
import * as Clipboard from 'expo-clipboard';
import { Alert } from 'react-native';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { removeMessage, showToast } from '@/lib/store';

import type { IconName } from './icon';
import { openWorklog, stepCount } from './worklog';

export interface MessageAction {
  id: string;
  title: string;
  icon: IconName;
  destructive?: boolean;
  /** Runs after the overlay has closed. */
  run: () => void;
}

export function messageText(m: Message): string {
  return m.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { text: string }).text)
    .join('\n\n')
    .trim();
}

function confirmDelete(message: Message) {
  haptic.warn();
  Alert.alert('Nachricht löschen?', 'Sie wird für alle in diesem Chat entfernt.', [
    { text: 'Abbrechen', style: 'cancel' },
    {
      text: 'Löschen',
      style: 'destructive',
      onPress: async () => {
        try {
          await api().call('DELETE /api/messages/:id', { params: { id: message.id } });
          removeMessage(message.conversationId, message.id);
        } catch (e) {
          showToast('error', errorText(e));
        }
      },
    },
  ]);
}

/** Long-press actions of a message, grouped: reply/copy · worklog · delete. */
export function messageActionSections(message: Message, opts: { reply: () => void }): MessageAction[][] {
  const text = messageText(message);
  const main: MessageAction[] = [{ id: 'reply', title: 'Antworten', icon: 'reply', run: opts.reply }];
  if (text) {
    main.push({
      id: 'copy',
      title: 'Kopieren',
      icon: 'copy',
      run: () => {
        void Clipboard.setStringAsync(text);
        showToast('success', 'Kopiert');
      },
    });
  }
  const sections: MessageAction[][] = [main];
  if (message.author.kind === 'bot' && stepCount(message) > 0) {
    // The overlay is a Modal; give it a beat to go before the worklog sheet presents.
    sections.push([{ id: 'worklog', title: 'Arbeitsverlauf', icon: 'list', run: () => setTimeout(() => openWorklog(message), 120) }]);
  }
  sections.push([{ id: 'delete', title: 'Löschen', icon: 'trash', destructive: true, run: () => confirmDelete(message) }]);
  return sections;
}
