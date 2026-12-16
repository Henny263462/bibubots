import { createSocket, type Socket } from '@bibubots/api-client';
import type { ClientEvent } from '@bibubots/shared';
import { AppState as RNAppState } from 'react-native';

import { queryClient } from './query';
import { isUnauthorized, signOut, api, useSession } from './session';
import { applyEvent, hydrate, setSocketState, useApp } from './store';
import { wsUrl } from './url';

let socket: Socket | null = null;
let appStateSub: { remove(): void } | null = null;

/** Fetch /api/bootstrap and hydrate the store. Signs out on 401. */
export async function refreshBootstrap(): Promise<void> {
  try {
    const b = await api().call('GET /api/bootstrap');
    hydrate(b);
  } catch (e) {
    if (isUnauthorized(e)) await signOut();
    throw e;
  }
}

export function startRealtime() {
  if (socket) return;
  socket = createSocket({
    url: () => {
      const { server, token } = useSession.getState();
      return wsUrl(server, token ?? '');
    },
    validate: __DEV__,
    onState: (state) => {
      const prev = useApp.getState().socket;
      setSocketState(state);
      // After a reconnect, catch up on everything we missed.
      if (state === 'open' && prev !== 'open' && useApp.getState().ready) refreshBootstrap().catch(() => {});
      if (state === 'open') {
        const focused = useApp.getState().focused;
        if (focused) send({ type: 'conversation.focus', conversationId: focused });
      }
    },
    onEvent: (ev) => {
      applyEvent(ev);
      switch (ev.type) {
        case 'task.updated':
          void queryClient.invalidateQueries({ queryKey: ['tasks'] });
          void queryClient.invalidateQueries({ queryKey: ['task', ev.task.id] });
          break;
        case 'routine.updated':
          void queryClient.invalidateQueries({ queryKey: ['routines'] });
          break;
        case 'approval.updated':
          void queryClient.invalidateQueries({ queryKey: ['approvals'] });
          break;
        case 'harness.auth':
        case 'harness.login.done':
          void queryClient.invalidateQueries({ queryKey: ['harness'] });
          break;
        default:
          break;
      }
    },
  });
  let last = RNAppState.currentState;
  appStateSub = RNAppState.addEventListener('change', (next) => {
    if (next === 'active' && last !== 'active') {
      socket?.reconnect();
      refreshBootstrap().catch(() => {});
    }
    last = next;
  });
}

export function stopRealtime() {
  socket?.close();
  socket = null;
  appStateSub?.remove();
  appStateSub = null;
  setSocketState('closed');
}

export function send(ev: ClientEvent) {
  socket?.send(ev);
}
