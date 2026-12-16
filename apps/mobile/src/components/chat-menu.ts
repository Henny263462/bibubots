import type { Conversation } from '@bibubots/shared';
import { router } from 'expo-router';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertConversation } from '@/lib/store';

/** Long-press menu of a chat row: mute, archive/restore, profile. */
export function openChatMenu(conv: Conversation) {
  haptic.select();
  const patch = async (body: { settings?: { muted: boolean }; archived?: boolean }, done?: string) => {
    try {
      upsertConversation(await api().call('PATCH /api/conversations/:id', { params: { id: conv.id }, body }));
      if (done) showToast('success', done);
    } catch (e) {
      showToast('error', errorText(e));
    }
  };
  const actions: { label: string; destructive?: boolean; run: () => void }[] = [
    { label: conv.settings.muted ? 'Stummschaltung aufheben' : 'Stummschalten', run: () => void patch({ settings: { muted: !conv.settings.muted } }) },
    conv.archived
      ? { label: 'Wiederherstellen', run: () => void patch({ archived: false }, 'Chat wiederhergestellt') }
      : { label: 'Archivieren', run: () => void patch({ archived: true }, 'Chat archiviert') },
    {
      label: conv.kind === 'direct' ? 'Bot-Profil' : 'Gruppe bearbeiten',
      run: () => {
        if (conv.kind === 'direct' && conv.botId) router.push({ pathname: '/bot/[id]', params: { id: conv.botId } });
        else router.push({ pathname: '/group/[id]', params: { id: conv.id } });
      },
    },
  ];
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions({ options: [...actions.map((a) => a.label), 'Abbrechen'], cancelButtonIndex: actions.length, title: conv.title }, (i) => actions[i]?.run());
  } else {
    Alert.alert(conv.title, undefined, [...actions.map((a) => ({ text: a.label, onPress: a.run })), { text: 'Abbrechen', style: 'cancel' as const }], { cancelable: true });
  }
}
