import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { BotAvatar } from '@/components/bot-avatar';
import { extKeys } from '@/components/extensions/ext-queries';
import { Button, Card, Field, Header, Rise, Spinner, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

/**
 * Interactive login of a server in the connector container (e.g. user, password, 2FA).
 * Each answer goes only to POST /api/extensions/login/:loginId/input; the field clears right after.
 */
export default function ExtensionLoginScreen() {
  const { loginId, name } = useLocalSearchParams<{ loginId: string; name?: string }>();
  const c = useColors();
  const qc = useQueryClient();
  const key = extKeys.login(loginId);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api().call('GET /api/extensions/login/:loginId', { params: { loginId } }),
    refetchInterval: (query) => (!query.state.data || query.state.data.state === 'running' ? 800 : false),
    gcTime: 0,
  });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const state = q.data;
  const finished = state?.state === 'done' || state?.state === 'error' || state?.state === 'cancelled';

  useEffect(() => {
    if (state?.state === 'done') {
      haptic.success();
      void qc.invalidateQueries({ queryKey: extKeys.installed });
    } else if (state?.state === 'error') haptic.warn();
    else if (state?.state === 'cancelled') router.back();
  }, [state?.state, qc]);

  async function send() {
    const answer = text;
    if (!answer.trim()) return;
    setText('');
    setSending(true);
    try {
      qc.setQueryData(key, await api().call('POST /api/extensions/login/:loginId/input', { params: { loginId }, body: { text: answer } }));
      haptic.select();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setSending(false);
    }
  }

  async function close() {
    setText('');
    if (!finished) await api().call('POST /api/extensions/login/:loginId/cancel', { params: { loginId } }).catch(() => {});
    router.back();
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={`${name ?? 'Konto'} verbinden`} back={false} right={<Button title={finished ? 'Fertig' : 'Abbrechen'} kind="ghost" small onPress={() => void close()} />} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Rise style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
          <BotAvatar appearance={{ color: '#17131F', accessory: 'headset' }} state={state?.state === 'done' ? 'done' : state?.state === 'error' ? 'error' : state?.state === 'input' ? 'waiting' : 'thinking'} size={88} />
          <Txt variant="title" style={{ textAlign: 'center' }}>
            {state?.state === 'done' ? 'Verbunden' : state?.state === 'error' ? 'Anmeldung fehlgeschlagen' : 'Anmelden'}
          </Txt>
          {state?.state === 'error' && state.error ? (
            <Txt muted style={{ textAlign: 'center' }}>
              {state.error}
            </Txt>
          ) : null}
        </Rise>

        {!state || state.state === 'running' ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Spinner />
            <Txt muted>{state ? 'Anmeldung läuft …' : 'Anmeldung wird gestartet …'}</Txt>
          </Card>
        ) : state.state === 'input' ? (
          <View style={{ gap: space.sm }}>
            <Field
              label={state.prompt ?? 'Eingabe'}
              value={text}
              onChangeText={setText}
              secureTextEntry={state.secret}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              textContentType={state.secret ? 'password' : 'none'}
              returnKeyType="send"
              onSubmitEditing={() => void send()}
            />
            <Button title="Weiter" onPress={() => void send()} loading={sending} disabled={!text.trim()} />
            <Txt variant="tiny" muted>
              Deine Angaben gehen nur an die Anmeldung im Verbindungs-Container und werden nicht gespeichert.
            </Txt>
          </View>
        ) : (
          <Button title={state.state === 'done' ? 'Fertig' : 'Schließen'} onPress={() => router.back()} />
        )}
        {q.isError ? (
          <Txt variant="small" color={c.danger}>
            {errorText(q.error)}
          </Txt>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
