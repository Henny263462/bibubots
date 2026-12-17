import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { Appearance, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ActionSheetHost } from '@/components/action-sheet';
import { ModelSheetHost } from '@/components/model-sheet';
import { ToastHost } from '@/components/toast-host';
import { configureNotifications, listenToNotifications, registerPush, setAppBadge } from '@/lib/push';
import { queryClient } from '@/lib/query';
import { refreshBootstrap, startRealtime, stopRealtime } from '@/lib/realtime';
import { loadSession, persistTheme, useSession } from '@/lib/session';
import { resetApp, selectPendingCount, selectUnreadTotal, useApp } from '@/lib/store';
import { useColors, useScheme, useThemePref } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const status = useSession((s) => s.status);
  const scheme = useScheme();
  const c = useColors();
  const pref = useThemePref((s) => s.pref);

  useEffect(() => {
    void configureNotifications();
    const unlisten = listenToNotifications();
    loadSession().finally(() => void SplashScreen.hideAsync().catch(() => {}));
    return unlisten;
  }, []);

  // Apply the theme natively too (keyboard, alerts, system bars) – no flash on switch.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(pref === 'system' ? 'unspecified' : pref);
  }, [pref]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.bg).catch(() => {});
  }, [c.bg]);

  const navTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.line, primary: c.text, notification: c.text } };
  }, [scheme, c]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={navTheme}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          {status === 'loading' ? (
            <View style={{ flex: 1, backgroundColor: c.bg }} />
          ) : (
            <>
              {status === 'signedIn' ? <SignedInEffects /> : null}
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
                <Stack.Protected guard={status === 'signedIn'}>
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="chat/[id]" />
                  <Stack.Screen name="bot/[id]" />
                  <Stack.Screen name="bot/new" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="group/new" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="group/[id]" />
                  <Stack.Screen name="task/[id]" />
                  <Stack.Screen name="archived" />
                  <Stack.Screen name="bot/area" />
                  <Stack.Screen name="bot/instructions" options={{ presentation: 'fullScreenModal' }} />
                  <Stack.Screen name="worklog" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="harness-login" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="extensions/index" />
                  <Stack.Screen name="extensions/[id]" />
                  <Stack.Screen name="extensions/login" options={{ presentation: 'modal' }} />
                </Stack.Protected>
                <Stack.Protected guard={status !== 'signedIn'}>
                  <Stack.Screen name="login" />
                </Stack.Protected>
              </Stack>
            </>
          )}
          <ActionSheetHost />
          <ModelSheetHost />
          <ToastHost />
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

/** Lifecycle while signed in: bootstrap, realtime socket, push registration, app badge. */
function SignedInEffects() {
  const badge = useApp((s) => selectPendingCount(s) + selectUnreadTotal(s));
  const serverTheme = useApp((s) => s.settings?.theme);

  // The server's theme preference wins once it arrives (keeps devices in sync).
  useEffect(() => {
    if (serverTheme) void persistTheme(serverTheme);
  }, [serverTheme]);

  useEffect(() => {
    let cancelled = false;
    refreshBootstrap()
      .then(() => {
        if (!cancelled) void registerPush(true);
      })
      .catch(() => {});
    startRealtime();
    return () => {
      cancelled = true;
      stopRealtime();
      resetApp();
      queryClient.clear();
    };
  }, []);

  useEffect(() => {
    setAppBadge(badge);
  }, [badge]);

  return null;
}
