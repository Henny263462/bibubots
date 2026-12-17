import type { UiResponse, UiValue } from '@bibubots/shared';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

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
  /** Sends an action (button / list item / form submit). Resolves true on success. */
  act: (action: string, values?: Record<string, UiValue>) => Promise<boolean>;
}

const Ctx = createContext<UiCardState | null>(null);

export function UiCardProvider({ messageId, response, children }: { messageId: string; response?: UiResponse; children: ReactNode }) {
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
  const value = useMemo(() => ({ messageId, response, pending, act }), [messageId, response, pending, act]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const NOOP: UiCardState = { messageId: '', pending: null, act: async () => false };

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
    busy: card.pending === id,
    answered: !!card.response,
    run: (values?: Record<string, UiValue>) => card.act(id, values),
  };
}
