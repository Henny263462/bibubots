import type { AvatarState, Bot, Conversation, PublicInstance } from '@bibubots/shared';

import { HARNESS_FALLBACK_LABEL } from './format';
import type { Activity, ActivityEntry } from './store';

export function avatarState(bot: Bot | undefined, activity?: Activity): AvatarState {
  if (activity) return activity;
  if (!bot) return 'idle';
  return bot.status;
}

export function statusText(bot: Bot | undefined, activity?: Activity): string {
  const st = avatarState(bot, activity);
  switch (st) {
    case 'thinking':
      return 'denkt nach …';
    case 'working':
      return 'arbeitet …';
    case 'waiting':
      return 'wartet auf Freigabe';
    case 'error':
      return 'Fehler';
    case 'sleeping':
      return 'schläft';
    default:
      return bot?.role || 'bereit';
  }
}

export function harnessLabel(instance: PublicInstance | null, id: string): string {
  return instance?.harnesses.find((h) => h.id === id)?.label ?? HARNESS_FALLBACK_LABEL[id] ?? id;
}

/** Bots that are members of a conversation (in member order). */
export function conversationBots(conv: Conversation | undefined, bots: Record<string, Bot>): Bot[] {
  if (!conv) return [];
  const ids = conv.kind === 'direct' && conv.botId ? [conv.botId] : conv.members.filter((m) => m.kind === 'bot').map((m) => m.id);
  return ids.map((id) => bots[id]).filter((b): b is Bot => !!b);
}

export function conversationTitle(conv: Conversation, bots: Record<string, Bot>): string {
  if (conv.kind === 'direct' && conv.botId) return bots[conv.botId]?.name ?? conv.title;
  return conv.title;
}

/** Most interesting activity of any bot in the conversation. */
export function conversationActivity(act: Record<string, ActivityEntry> | undefined): { botId: string; activity: Activity } | null {
  if (!act) return null;
  let best: { botId: string; activity: Activity } | null = null;
  for (const [botId, entry] of Object.entries(act)) {
    if (!best || entry.state === 'working') best = { botId, activity: entry.state };
  }
  return best;
}
