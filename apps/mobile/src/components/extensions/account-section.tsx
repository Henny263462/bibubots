import type { Extension, ExtensionAccount } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Field, Row, Section, Spinner, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space } from '@/lib/theme';

import { connectAccount } from './connect';
import { putExtension } from './ext-queries';

const ACCOUNT_STATUS: Record<ExtensionAccount['status'], string> = { ok: 'Verbunden', expired: 'Anmeldung abgelaufen', error: 'Fehler' };

/** Accounts of a server: connect (OAuth / API key / login), re-login, default, disconnect. */
export function AccountSection({ ext, autoConnect }: { ext: Extension; autoConnect?: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [askKey, setAskKey] = useState(false);
  const [key, setKey] = useState('');
  const started = useRef(false);

  async function connect(busyKey: string) {
    if (ext.config.auth === 'apiKey') {
      setAskKey(true);
      return;
    }
    setBusy(busyKey);
    await connectAccount(qc, ext, undefined, busyKey.startsWith('re:') ? busyKey.slice(3) : undefined);
    setBusy(null);
  }

  async function sendKey() {
    const apiKey = key.trim();
    if (!apiKey) return;
    setKey('');
    setAskKey(false);
    setBusy('add');
    await connectAccount(qc, ext, apiKey);
    setBusy(null);
  }

  // Coming straight from "Installieren": continue into connecting once.
  useEffect(() => {
    if (!autoConnect || started.current || ext.config.auth === 'none' || ext.accounts.length) return;
    started.current = true;
    void connect('add');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnect, ext.id]);

  async function makeDefault(a: ExtensionAccount) {
    haptic.select();
    try {
      putExtension(qc, await api().call('POST /api/extensions/:id/accounts/:accountId/default', { params: { id: ext.id, accountId: a.id } }));
    } catch (e) {
      showToast('error', errorText(e));
    }
  }

  function manage(a: ExtensionAccount) {
    const multiple = ext.accounts.length > 1;
    Alert.alert(a.label, ACCOUNT_STATUS[a.status], [
      ...(a.status !== 'ok' ? [{ text: 'Neu anmelden', onPress: () => void connect(`re:${a.id}`) }] : []),
      ...(multiple && !a.isDefault ? [{ text: 'Als Standard', onPress: () => void makeDefault(a) }] : []),
      {
        text: 'Trennen',
        style: 'destructive' as const,
        onPress: async () => {
          haptic.warn();
          try {
            putExtension(qc, await api().call('DELETE /api/extensions/:id/accounts/:accountId', { params: { id: ext.id, accountId: a.id } }));
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
      { text: 'Abbrechen', style: 'cancel' as const },
    ]);
  }

  if (ext.config.auth === 'none') {
    return (
      <Section title="Konto">
        <Row first title="Keine Anmeldung nötig" />
      </Section>
    );
  }

  return (
    <View>
      <Section title={ext.accounts.length > 1 ? 'Konten' : 'Konto'} footer={ext.accounts.length > 1 ? 'Bots nutzen das Standard-Konto, wenn sie keins ausdrücklich wählen.' : undefined}>
        {ext.accounts.map((a, i) => (
          <Row
            key={a.id}
            first={i === 0}
            title={a.label}
            subtitle={[ACCOUNT_STATUS[a.status], a.isDefault && ext.accounts.length > 1 ? 'Standard' : null, a.error].filter(Boolean).join(' · ')}
            right={a.status !== 'ok' ? <Button title="Neu anmelden" small loading={busy === `re:${a.id}`} onPress={() => void connect(`re:${a.id}`)} /> : undefined}
            chevron
            onPress={() => manage(a)}
          />
        ))}
        <Row first={!ext.accounts.length} title={ext.accounts.length ? 'Konto hinzufügen' : 'Verbinden'} right={busy === 'add' ? <Spinner /> : undefined} onPress={() => void connect('add')} chevron />
      </Section>
      {askKey ? (
        <View style={{ gap: space.sm, marginTop: -space.md, marginBottom: space.xl }}>
          <Field label="API-Schlüssel" value={key} onChangeText={setKey} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={() => void sendKey()} />
          <Txt variant="tiny" muted>
            Wird verschlüsselt gespeichert und nie an Bots weitergegeben.
          </Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              title="Abbrechen"
              kind="ghost"
              small
              onPress={() => {
                setKey('');
                setAskKey(false);
              }}
              style={{ flex: 1 }}
            />
            <Button title="Verbinden" small disabled={!key.trim()} onPress={() => void sendKey()} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
