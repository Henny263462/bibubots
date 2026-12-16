import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import type { PushPayload } from '@bibubots/shared';
import { Platform } from 'react-native';

import { api, errorText, loadSession, useSession } from './session';
import { getItem, KEYS, setItem } from './storage';
import { showToast, upsertApproval, useApp } from './store';

type PushCategory = PushPayload['category'];
export const APPROVAL_CATEGORY: PushCategory = 'approval';
const ACTION_ALLOW = 'allow';
const ACTION_DENY = 'deny';

let configured = false;

/** Foreground presentation, Android channels and the approval category with actions. Idempotent. */
export async function configureNotifications(): Promise<void> {
  if (configured || Platform.OS === 'web') return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // Do not show a banner for the chat that is currently open.
      const convId = n.request.content.data?.conversationId;
      const focused = useApp.getState().focused;
      const hide = typeof convId === 'string' && convId === focused && n.request.content.categoryIdentifier !== APPROVAL_CATEGORY;
      return { shouldShowBanner: !hide, shouldShowList: true, shouldPlaySound: !hide, shouldSetBadge: true };
    },
  });
  if (Platform.OS === 'android') {
    // Core sends Expo push with channelId = PushPayload.category.
    const channels: [PushCategory, string, Notifications.AndroidImportance][] = [
      ['approval', 'Freigaben', Notifications.AndroidImportance.HIGH],
      ['message', 'Nachrichten', Notifications.AndroidImportance.DEFAULT],
      ['task', 'Aufträge', Notifications.AndroidImportance.DEFAULT],
      ['routine', 'Routinen', Notifications.AndroidImportance.DEFAULT],
    ];
    await Promise.all(channels.map(([id, name, importance]) => Notifications.setNotificationChannelAsync(id, { name, importance }).catch(() => null)));
  }
  await Notifications.setNotificationCategoryAsync(APPROVAL_CATEGORY, [
    // opensAppToForeground: true so the JS listener reliably runs even if the app was killed.
    { identifier: ACTION_ALLOW, buttonTitle: 'Erlauben', options: { opensAppToForeground: true } },
    { identifier: ACTION_DENY, buttonTitle: 'Ablehnen', options: { opensAppToForeground: true, isDestructive: true } },
  ]).catch(() => {});
}

export type PushStatus = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getPushStatus(): Promise<PushStatus> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';
  const p = await Notifications.getPermissionsAsync();
  return p.status === 'granted' ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/** Ask for permission, fetch the Expo push token and register it with the server. */
export async function registerPush(ask = true): Promise<PushStatus> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';
  await configureNotifications();
  let perm = await Notifications.getPermissionsAsync();
  if (perm.status !== 'granted' && ask && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (perm.status !== 'granted') return perm.canAskAgain ? 'undetermined' : 'denied';
  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    const server = useSession.getState().server;
    const saved = await getItem(KEYS.pushToken);
    if (saved !== `${server}|${token}`) {
      await api().call('POST /api/push/subscribe', { body: { kind: 'expo', token } });
      await setItem(KEYS.pushToken, `${server}|${token}`);
    }
  } catch (e) {
    if (__DEV__) console.warn('Push-Token nicht verfügbar:', errorText(e));
  }
  return 'granted';
}

async function answerFromNotification(approvalId: string, answer: 'allow_once' | 'deny') {
  await loadSession();
  try {
    const a = await api().call('POST /api/approvals/:id/answer', { params: { id: approvalId }, body: { answer } });
    upsertApproval(a);
    showToast('success', answer === 'deny' ? 'Abgelehnt' : 'Erlaubt');
  } catch (e) {
    showToast('error', `Freigabe fehlgeschlagen: ${errorText(e)}`);
  }
}

const handled = new Set<string>();

export async function handleNotificationResponse(r: Notifications.NotificationResponse) {
  const key = `${r.notification.request.identifier}:${r.actionIdentifier}`;
  if (handled.has(key)) return;
  handled.add(key);
  const data = (r.notification.request.content.data ?? {}) as Record<string, unknown>;
  const approvalId = typeof data.approvalId === 'string' ? data.approvalId : null;
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : null;
  if (approvalId && r.actionIdentifier === ACTION_ALLOW) return answerFromNotification(approvalId, 'allow_once');
  if (approvalId && r.actionIdentifier === ACTION_DENY) return answerFromNotification(approvalId, 'deny');
  await loadSession();
  if (useSession.getState().status !== 'signedIn') return;
  // On a cold start the navigator mounts right after the session loads.
  await new Promise((r) => setTimeout(r, 350));
  if (conversationId) router.push({ pathname: '/chat/[id]', params: { id: conversationId } });
  else if (approvalId) router.push('/approvals');
  else if (typeof data.taskId === 'string') router.push({ pathname: '/task/[id]', params: { id: data.taskId } });
}

/** Subscribe to taps/actions. Also handles the response that launched the app. */
export function listenToNotifications(): () => void {
  if (Platform.OS === 'web') return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((r) => void handleNotificationResponse(r));
  Notifications.getLastNotificationResponseAsync()
    .then((r) => {
      if (r) void handleNotificationResponse(r);
    })
    .catch(() => {});
  return () => sub.remove();
}

export function setAppBadge(count: number) {
  if (Platform.OS === 'web') return;
  Notifications.setBadgeCountAsync(count).catch(() => {});
}
