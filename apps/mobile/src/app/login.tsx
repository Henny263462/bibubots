import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotAvatar } from '@/components/bot-avatar';
import { Button, Field, Rise, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { signIn, SignInError, useSession } from '@/lib/session';
import { space, useColors } from '@/lib/theme';
import { normalizeServerUrl } from '@/lib/url';

/** Optional preset for the server field, e.g. EXPO_PUBLIC_DEFAULT_SERVER=https://bibu.example.de npx expo start */
const DEFAULT_SERVER = process.env.EXPO_PUBLIC_DEFAULT_SERVER ?? '';

export default function LoginScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const saved = useSession((s) => s.server);
  const savedEmail = useSession((s) => s.email);
  const [server, setServer] = useState(saved || DEFAULT_SERVER);
  const [email, setEmail] = useState(savedEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'server' | 'login'>(saved ? 'login' : 'server');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setServer(saved || DEFAULT_SERVER);
  }, [saved]);

  async function checkServer() {
    const url = normalizeServerUrl(server);
    if (!url) {
      setError('Bitte eine gültige Adresse eingeben, z. B. bibu.example.com');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const res = await fetch(`${url}/api/health`);
      if (!res.ok) throw new Error(String(res.status));
      setServer(url);
      setStep('login');
    } catch {
      setError('Unter dieser Adresse antwortet kein BibuBots-Server.');
    } finally {
      setChecking(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await signIn(server, email, password);
      haptic.success();
    } catch (e) {
      haptic.warn();
      setError(e instanceof SignInError ? e.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior="padding">
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: insets.top + 64, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Rise style={{ alignItems: 'center', gap: space.md }}>
          <BotAvatar appearance={{ color: c.text === '#FAFAFA' ? '#FAFAFA' : '#17131F' }} size={96} state={busy || checking ? 'thinking' : 'idle'} />
          <Txt variant="large">BibuBots</Txt>
          <Txt muted style={{ textAlign: 'center' }}>
            {step === 'server' ? 'Dein Team aus Bots. Verbinde dich mit deinem Server.' : 'Melde dich mit deinem Konto an.'}
          </Txt>
        </Rise>

        <Rise delay={60} style={{ gap: space.lg, marginTop: space.xxl }}>
          {step === 'server' ? (
            <>
              <Field
                label="Server-Adresse"
                value={server}
                onChangeText={setServer}
                placeholder="bibu.example.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="next"
                onSubmitEditing={checkServer}
                autoFocus={!saved}
              />
              {error ? <Txt color={c.danger} variant="small">{error}</Txt> : null}
              <Button title="Weiter" onPress={checkServer} loading={checking} disabled={!server.trim()} />
            </>
          ) : (
            <>
              <View style={[styles.serverPill, { backgroundColor: c.surface, borderColor: c.line }]}>
                <Txt variant="small" muted numberOfLines={1} style={{ flex: 1 }}>
                  {server}
                </Txt>
                <Button
                  title="Ändern"
                  kind="ghost"
                  small
                  onPress={() => {
                    setError(null);
                    setStep('server');
                  }}
                />
              </View>
              <Field label="E-Mail" value={email} onChangeText={setEmail} placeholder="du@example.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="username" returnKeyType="next" />
              <Field label="Passwort" value={password} onChangeText={setPassword} placeholder="••••••••••" secureTextEntry autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
              {error ? <Txt color={c.danger} variant="small">{error}</Txt> : null}
              <Button title="Anmelden" onPress={submit} loading={busy} disabled={!email.trim() || !password} />
              <Txt variant="tiny" muted style={{ textAlign: 'center' }}>
                Konten legt die Person an, die den Server verwaltet.
              </Txt>
            </>
          )}
        </Rise>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 24, flexGrow: 1, maxWidth: 480, width: '100%', alignSelf: 'center' },
  serverPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingLeft: 16, paddingRight: 4, height: 44 },
});
