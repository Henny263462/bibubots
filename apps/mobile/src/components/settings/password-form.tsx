import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { Button, InputRow, Spinner, Txt } from '../ui';

const MIN = 10;

/** Change password: asks for the current one only when the account already has one. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const c = useColors();
  const status = useQuery({ queryKey: ['me', 'password'], queryFn: () => api().call('GET /api/me/password') });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saving, setSaving] = useState(false);
  const hasPassword = status.data?.set ?? true;

  const problem =
    next.length > 0 && next.length < MIN
      ? `Mindestens ${MIN} Zeichen.`
      : repeat.length > 0 && repeat !== next
        ? 'Die Passwörter stimmen nicht überein.'
        : null;
  const ready = next.length >= MIN && repeat === next && (!hasPassword || current.length > 0);

  async function save() {
    if (!ready) return;
    setSaving(true);
    try {
      await api().call('POST /api/me/password', { body: { next, ...(hasPassword ? { current } : {}) } });
      haptic.success();
      showToast('success', 'Passwort geändert');
      void status.refetch();
      onDone();
    } catch (e) {
      haptic.warn();
      showToast('error', errorText(e));
    } finally {
      setSaving(false);
    }
  }

  if (status.isLoading) {
    return (
      <View style={{ padding: space.lg }}>
        <Spinner />
      </View>
    );
  }

  return (
    <View>
      {hasPassword ? (
        <InputRow label="Aktuelles Passwort" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" autoCapitalize="none" />
      ) : null}
      <InputRow label="Neues Passwort" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" textContentType="newPassword" autoCapitalize="none" placeholder={`Mindestens ${MIN} Zeichen`} />
      <InputRow label="Neues Passwort wiederholen" value={repeat} onChangeText={setRepeat} secureTextEntry autoComplete="new-password" textContentType="newPassword" autoCapitalize="none" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md }}>
        <Txt variant="tiny" color={problem ? c.danger : c.muted} style={{ flex: 1 }}>
          {problem ?? (hasPassword ? '' : 'Für dein Konto ist noch kein Passwort gesetzt.')}
        </Txt>
        <Button title="Ändern" small loading={saving} disabled={!ready} onPress={() => void save()} />
      </View>
    </View>
  );
}
