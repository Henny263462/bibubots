import type { Conversation } from '@bibubots/shared';
import { router } from 'expo-router';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertConversation, useApp } from '@/lib/store';

import { showActionSheet } from './action-sheet';
import type { MenuItem, MenuSections } from './native-menu-types';

/** Pin / unpin a chat: optimistic (the list re-sorts at once), rolled back with a toast if the server refuses. */
export async function setPinned(conv: Conversation, pinned: boolean) {
  const before = useApp.getState().conversations[conv.id] ?? conv;
  upsertConversation({ ...before, pinnedAt: pinned ? new Date().toISOString() : null });
  haptic.light();
  try {
    upsertConversation(await api().call('PATCH /api/conversations/:id', { params: { id: conv.id }, body: { pinned } }));
  } catch (e) {
    const now = useApp.getState().conversations[conv.id];
    if (now) upsertConversation({ ...now, pinnedAt: before.pinnedAt ?? null });
    showToast('error', `${pinned ? 'Anheften' : 'Loslösen'} fehlgeschlagen: ${errorText(e)}`);
  }
}

async function patchConversation(conv: Conversation, body: { settings?: { muted: boolean }; archived?: boolean }, done?: string) {
  try {
    upsertConversation(await api().call('PATCH /api/conversations/:id', { params: { id: conv.id }, body }));
    if (done) showToast('success', done);
  } catch (e) {
    showToast('error', errorText(e));
  }
}

/**
 * Actions of a chat (row context menu, chat header "Mehr"): pin + mute, profile, archive/restore.
 * Used by the native menus (iOS UIMenu / Android Material) and the in-app sheet fallback.
 */
export function chatMenuSections(conv: Conversation, opts: { profile?: boolean } = {}): MenuSections {
  const pinned = !!conv.pinnedAt;
  const muted = conv.settings.muted;
  const first: MenuItem[] = [];
  // Archiving clears the pin server-side, so archived chats offer no pin.
  if (!conv.archived) first.push({ id: 'pin', title: pinned ? 'Loslösen' : 'Anheften', sf: pinned ? 'pin.slash' : 'pin', run: () => void setPinned(conv, !pinned) });
  first.push({ id: 'mute', title: muted ? 'Ton an' : 'Stummschalten', sf: muted ? 'bell' : 'bell.slash', run: () => void patchConversation(conv, { settings: { muted: !muted } }, muted ? 'Ton an' : 'Stummgeschaltet') });
  const sections: MenuSections = [first];
  if (opts.profile !== false) {
    const direct = conv.kind === 'direct' && !!conv.botId;
    sections.push([
      {
        id: 'profile',
        title: direct ? 'Bot-Profil' : 'Gruppe bearbeiten',
        sf: direct ? 'person.crop.circle' : 'person.2',
        run: () => {
          if (direct) router.push({ pathname: '/bot/[id]', params: { id: conv.botId! } });
          else router.push({ pathname: '/group/[id]', params: { id: conv.id } });
        },
      },
    ]);
  }
  sections.push([
    conv.archived
      ? { id: 'restore', title: 'Wiederherstellen', sf: 'tray.and.arrow.up', run: () => void patchConversation(conv, { archived: false }, 'Chat wiederhergestellt') }
      : { id: 'archive', title: 'Archivieren', sf: 'archivebox', destructive: true, run: () => void patchConversation(conv, { archived: true }, 'Chat archiviert') },
  ]);
  return sections;
}

/** In-app sheet with the chat actions – the long-press fallback where no native context menu is used (Android rows). */
export function openChatMenu(conv: Conversation, opts: { profile?: boolean } = {}) {
  haptic.light();
  showActionSheet(
    conv.title,
    chatMenuSections(conv, opts)
      .flat()
      .map((it) => ({ label: it.title, destructive: it.destructive, run: it.run })),
  );
}
