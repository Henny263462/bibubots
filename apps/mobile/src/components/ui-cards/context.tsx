import type { UiPart, UiResponse, UiValue } from '@bibubots/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertMessage } from '@/lib/store';

/**
 * Shared state of one interactive card (one `ui` part): which action is being sent, and the
 * stored answer once the person responded (then every control is locked).
 */
export interface UiCardState {
  messageId: string;
  /** Answer stored on the part; set = locked. */
  response?: UiResponse;
  /** Action id currently being sent. */
  pending: string | null;
  /** Live card: action id the bot is still working on (tapped, card not updated yet). */
  awaiting: string | null;
  /** Sends an action (button / list item / form submit). Resolves true on success. */
  act: (action: string, values?: Record<string, UiValue>) => Promise<boolean>;
}

const Ctx = createContext<UiCardState | null>(null);

export function UiCardProvider({
  messageId,
  response,
  awaiting = null,
  children,
}: {
  messageId: string;
  response?: UiResponse;
  awaiting?: string | null;
  children: ReactNode;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const act = useCallback(
    async (action: string, values?: Record<string, UiValue>) => {
      if (response || pending) return false;
      haptic.light();
      setPending(action);
      try {
        const msg = await api().call('POST /api/messages/:id/ui-action', { params: { id: messageId }, body: { action, ...(values ? { values } : {}) } });
        upsertMessage(msg);
        haptic.success();
        return true;
      } catch (e) {
        haptic.warn();
        showToast('error', errorText(e));
        return false;
      } finally {
        setPending(null);
      }
    },
    [messageId, pending, response],
  );
  const value = useMemo(() => ({ messageId, response, pending, awaiting, act }), [messageId, response, pending, awaiting, act]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const NOOP: UiCardState = { messageId: '', pending: null, awaiting: null, act: async () => false };

export function useUiCard(): UiCardState {
  return useContext(Ctx) ?? NOOP;
}

/** Interaction state of one action id: locked (answered or another action pending), chosen, busy. */
export function useUiActionState(id: string) {
  const card = useUiCard();
  const locked = !!card.response || (!!card.pending && card.pending !== id);
  return {
    locked,
    chosen: card.response?.action === id,
    busy: card.pending === id || card.awaiting === id,
    answered: !!card.response,
    run: (values?: Record<string, UiValue>) => card.act(id, values),
  };
}

/** How long a live card shows "the bot is on it" after a tap without an update. */
const AWAIT_MS = 45_000;

/** Action the bot still has to handle on a live card (tapped after the last update, not too long ago). */
export function useAwaiting(part: UiPart): string | null {
  const last = part.live ? part.last : undefined;
  const open = Boolean(last && (!part.updatedAt || part.updatedAt < last.at));
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !last) return;
    const left = Date.parse(last.at) + AWAIT_MS - Date.now();
    const t = setTimeout(() => setExpired(last.at), Math.max(0, left));
    return () => clearTimeout(t);
  }, [open, last]);
  return open && last && expired !== last.at ? last.action : null;
}
