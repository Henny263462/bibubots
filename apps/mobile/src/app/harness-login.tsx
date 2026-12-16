import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';

import { BotAvatar } from '@/components/bot-avatar';
import { Icon } from '@/components/icon';
import { Button, Card, Field, Header, Press, Rise, Spinner, Txt } from '@/components/ui';
import { harnessLabel } from '@/lib/bots';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

/** Harness login (spec 5.5): show URL + device code, forward a pasted code to stdin only. */
export default function HarnessLoginScreen() {
  const { loginId, harness } = useLocalSearchParams<{ loginId: string; harness: string }>();
  const c = useColors();
  const login = useApp((s) => s.logins[loginId]);
  const instance = useApp((s) => s.instance);
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const label = harnessLabel(instance, harness ?? login?.harness ?? '');

  useEffect(() => {
    if (login?.done && login.ok) haptic.success();
  }, [login?.done, login?.ok]);

  async function submit() {
    if (!code.trim()) return;
    setSending(true);
    try {
      await api().call('POST /api/harness/login/:loginId/input', { params: { loginId }, body: { text: code.trim() } });
      setCode('');
      haptic.select();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setSending(false);
    }
  }

  async function cancel() {
    if (!login?.done) await api().call('POST /api/harness/login/:loginId/cancel', { params: { loginId } }).catch(() => {});
    router.back();
  }

  const done = login?.done;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={`${label} verbinden`} back={false} right={<Button title={done ? 'Fertig' : 'Abbrechen'} kind="ghost" small onPress={() => void cancel()} />} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Rise style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
          <BotAvatar appearance={{ color: '#17131F', accessory: 'headset' }} state={done ? (login?.ok ? 'done' : 'error') : login?.needsInput ? 'waiting' : 'thinking'} size={88} />
          <Txt variant="title" style={{ textAlign: 'center' }}>
            {done ? (login?.ok ? 'Verbunden' : 'Anmeldung fehlgeschlagen') : 'Mit deinem Abo anmelden'}
          </Txt>
          {done && login?.detail ? (
            <Txt muted style={{ textAlign: 'center' }}>
              {login.detail}
            </Txt>
          ) : null}
        </Rise>

        {!done ? (
          <>
            {!login || (!login.url && !login.code && !login.text) ? (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Spinner />
                <Txt muted>Anmeldung wird in deiner Box gestartet …</Txt>
              </Card>
            ) : null}
            {login?.text ? (
              <Card>
                <Txt variant="small" muted>
                  {login.text}
                </Txt>
              </Card>
            ) : null}
            {login?.url ? (
              <View style={{ gap: space.sm }}>
                <Txt variant="label" muted>
                  1. Im Browser anmelden
                </Txt>
                <Button title="Im Browser öffnen" icon="external" onPress={() => void WebBrowser.openBrowserAsync(login.url!)} />
                <Txt variant="tiny" muted numberOfLines={2}>
                  {login.url}
                </Txt>
              </View>
            ) : null}
            {login?.code ? (
              <View style={{ gap: space.sm }}>
                <Txt variant="label" muted>
                  Gerätecode
                </Txt>
                <Press
                  onPress={() => {
                    void Clipboard.setStringAsync(login.code!);
                    haptic.select();
                    showToast('success', 'Code kopiert');
                  }}
                  style={[styles.code, { backgroundColor: c.surface, borderColor: c.line }]}
                  accessibilityLabel="Code kopieren">
                  <Txt style={styles.codeText}>{login.code}</Txt>
                  <Icon name="copy" size={20} color={c.muted} />
                </Press>
              </View>
            ) : null}
            {login?.needsInput ? (
              <View style={{ gap: space.sm }}>
                <Field label="2. Code aus dem Browser einfügen" value={code} onChangeText={setCode} placeholder="Code einfügen" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={() => void submit()} />
                <Button title="Senden" onPress={() => void submit()} loading={sending} disabled={!code.trim()} />
                <Txt variant="tiny" muted>
                  Der Code geht nur an das Anmeldeprogramm in deiner Box und wird nicht gespeichert.
                </Txt>
              </View>
            ) : null}
          </>
        ) : (
          <Button title={login?.ok ? 'Fertig' : 'Schließen'} onPress={() => router.back()} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  code: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 18, height: 64 },
  codeText: { fontSize: 24, fontWeight: '700', letterSpacing: 3, fontVariant: ['tabular-nums'] },
});
