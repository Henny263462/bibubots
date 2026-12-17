import type { Extension } from '@bibubots/shared';
import type { QueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';

import { extKeys, putExtension } from './ext-queries';

/**
 * Connect an account of an installed server (POST /api/extensions/:id/accounts):
 * - redirect: OAuth in the in-app auth session; afterwards the list is refetched
 * - login:    interactive login screen (prompts → stdin of the login in the connector container)
 * - done:     nothing left to do
 * API keys go only into this request body; callers clear their input right after.
 */
export async function connectAccount(qc: QueryClient, ext: Extension, apiKey?: string, accountId?: string): Promise<void> {
  try {
    const returnTo = Linking.createURL('extensions');
    const res = await api().call('POST /api/extensions/:id/accounts', {
      params: { id: ext.id },
      body: {
        ...(apiKey ? { apiKey } : {}),
        ...(accountId ? { accountId } : {}),
        ...(/^(bibubots|exp):\/\//.test(returnTo) ? { returnTo } : {}),
      },
    });
    if (res.kind === 'login') {
      router.push({ pathname: '/extensions/login', params: { loginId: res.loginId, name: ext.name } });
      return;
    }
    if (res.kind === 'done') {
      putExtension(qc, res.extension);
      haptic.success();
      showToast('success', `${res.extension.name} ist verbunden`);
      return;
    }
    // Core redirects the callback to returnTo, which ends the auth session.
    const okBefore = ext.accounts.filter((a) => a.status === 'ok').length;
    await WebBrowser.openAuthSessionAsync(res.url, returnTo);
    await qc.invalidateQueries({ queryKey: extKeys.installed });
    const data = qc.getQueryData<{ extensions: Extension[] }>(extKeys.installed);
    const now = data?.extensions.find((e) => e.id === ext.id);
    if (now && now.accounts.filter((a) => a.status === 'ok').length > okBefore) {
      haptic.success();
      showToast('success', `${ext.name} ist verbunden`);
    }
  } catch (e) {
    haptic.warn();
    showToast('error', errorText(e));
  }
}
