import { ApiError, createApiClient, type ApiClient } from '@bibubots/api-client';
import { create } from 'zustand';

import { getItem, KEYS, removeItem, setItem } from './storage';
import { type ThemePref, useThemePref } from './theme';
import { normalizeServerUrl } from './url';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface SessionState {
  status: Status;
  server: string;
  token: string | null;
  email: string;
  api: ApiClient | null;
}

export const useSession = create<SessionState>(() => ({
  status: 'loading',
  server: '',
  token: null,
  email: '',
  api: null,
}));

function makeApi(server: string): ApiClient {
  return createApiClient({ baseUrl: server, getToken: () => useSession.getState().token });
}

let loaded: Promise<void> | null = null;

/** Load server + token from secure storage once. Safe to call repeatedly. */
export function loadSession(): Promise<void> {
  loaded ??= (async () => {
    const [server, token, email, theme] = await Promise.all([
      getItem(KEYS.server),
      getItem(KEYS.token),
      getItem(KEYS.email),
      getItem(KEYS.theme),
    ]);
    if (theme === 'light' || theme === 'dark' || theme === 'system') useThemePref.getState().setPref(theme);
    const s = server ?? '';
    useSession.setState({
      server: s,
      email: email ?? '',
      token,
      api: s ? makeApi(s) : null,
      status: s && token ? 'signedIn' : 'signedOut',
    });
  })();
  return loaded;
}

/** Current API client; throws if not configured. */
export function api(): ApiClient {
  const a = useSession.getState().api;
  if (!a) throw new Error('Kein Server konfiguriert');
  return a;
}

export class SignInError extends Error {}

/** Better Auth email sign-in. The bearer token comes back in the `set-auth-token` header. */
export async function signIn(serverInput: string, email: string, password: string): Promise<void> {
  const server = normalizeServerUrl(serverInput);
  if (!server) throw new SignInError('Bitte eine gültige Server-Adresse eingeben.');
  let res: Response;
  try {
    res = await fetch(`${server}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'expo-origin': 'bibubots://' },
      body: JSON.stringify({ email: email.trim(), password }),
    });
  } catch {
    throw new SignInError('Server nicht erreichbar. Adresse und Verbindung prüfen.');
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 400) throw new SignInError('E-Mail oder Passwort ist falsch.');
    if (res.status === 403) throw new SignInError('Anmeldung vom Server abgelehnt (403).');
    throw new SignInError(`Anmeldung fehlgeschlagen (HTTP ${res.status}).`);
  }
  let token = res.headers.get('set-auth-token');
  if (!token) {
    // Fallback: some setups return the session token in the body.
    const body = (await res.json().catch(() => null)) as { token?: string } | null;
    token = body?.token ?? null;
  }
  if (!token) throw new SignInError('Der Server hat kein Token geliefert (Bearer-Plugin aktiv?).');
  await Promise.all([setItem(KEYS.server, server), setItem(KEYS.token, token), setItem(KEYS.email, email.trim())]);
  useSession.setState({ server, token, email: email.trim(), api: makeApi(server), status: 'signedIn' });
}

export async function signOut(): Promise<void> {
  const { server, token } = useSession.getState();
  if (server && token) {
    fetch(`${server}/api/auth/sign-out`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'expo-origin': 'bibubots://' },
      body: '{}',
    }).catch(() => {});
  }
  await removeItem(KEYS.token);
  useSession.setState({ token: null, status: 'signedOut' });
}

export async function persistTheme(pref: ThemePref): Promise<void> {
  useThemePref.getState().setPref(pref);
  await setItem(KEYS.theme, pref);
}

export const isUnauthorized = (e: unknown) => e instanceof ApiError && e.status === 401;

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message || `Fehler ${e.status}`;
  if (e instanceof Error) return e.message;
  return 'Unbekannter Fehler';
}
