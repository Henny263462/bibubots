import { uiText, type Bot, type Message } from '@bibubots/shared';

import type { AppState } from './app-state';


export function previewOf(msg: Message, bots: Record<string, Bot>): string | null {
  const prefix = msg.author.kind === 'user' ? 'Du: ' : '';
  for (const p of msg.parts) {
    if (p.type === 'text' && p.text.trim()) return prefix + p.text.trim().replace(/\s+/g, ' ').slice(0, 140);
  }
  for (const p of msg.parts) {
    switch (p.type) {
      case 'attachment': {
        const files = msg.parts.filter((x) => x.type === 'attachment').length;
        return `${prefix}📎 ${files > 1 ? `${files} Dateien` : p.name}`;
      }
      case 'ui': {
        const line = uiText(p.blocks).split('\n').find((l) => l.trim());
        return `${prefix}${line ? line.trim().slice(0, 140) : 'Karte'}`;
      }
      case 'task':
        return 'Auftrag gestartet';
      case 'approval':
        return 'Freigabe angefragt';
      case 'suggestion':
        return `Vorschlag: ${p.name}`;
      case 'notice':
        return p.text;
      case 'tool':
        return `${bots[msg.author.id ?? '']?.name ?? 'Bot'} arbeitet …`;
      default:
        break;
    }
  }
  return null;
}

export const selectPendingApprovals = (s: AppState) =>
  Object.values(s.approvals)
    .filter((a) => a.status === 'pending')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

export const selectPendingCount = (s: AppState) => {
  let n = 0;
  for (const a of Object.values(s.approvals)) if (a.status === 'pending') n++;
  return n;
};

export const selectUnreadTotal = (s: AppState) => {
  let n = 0;
  for (const c of Object.values(s.conversations)) n += c.unread;
  return n;
};
