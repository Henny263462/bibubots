import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Secure key-value storage (Keychain/Keystore). Falls back to localStorage on web. */
const web = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(key) ?? null;
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  if (web) {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function removeItem(key: string): Promise<void> {
  if (web) {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const KEYS = {
  server: 'bibu.server',
  token: 'bibu.token',
  email: 'bibu.email',
  theme: 'bibu.theme',
  pushToken: 'bibu.pushToken',
} as const;
