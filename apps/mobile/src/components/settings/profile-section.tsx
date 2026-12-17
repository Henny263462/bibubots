import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { setSettings, setUser, showToast, useApp } from '@/lib/store';
import { motion, space } from '@/lib/theme';

import { Button, InputRow, Row, RowIcon, Section } from '../ui';
import { PasswordForm } from './password-form';

const ABOUT_MAX = 2000;

/** "Profil": name (PATCH /api/me), "Über mich" (settings.about, read by every bot) and the password. */
export function ProfileSection() {
  const user = useApp((s) => s.user);
  const settings = useApp((s) => s.settings);
  const reduced = useReducedMotion();
  const [name, setName] = useState(user?.name ?? '');
  const [about, setAbout] = useState(settings?.about ?? '');
  const [saving, setSaving] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  // Adopt server changes (other device, realtime "user.updated") while nothing is edited here.
  const savedName = user?.name ?? '';
  const savedAbout = settings?.about ?? '';
  useEffect(() => setName(savedName), [savedName]);
  useEffect(() => setAbout(savedAbout), [savedAbout]);

  const dirty = name.trim() !== savedName || about !== savedAbout;

  async function save() {
    if (!name.trim()) {
      haptic.warn();
      showToast('warning', 'Der Name darf nicht leer sein.');
      return;
    }
    setSaving(true);
    try {
      if (name.trim() !== savedName) setUser(await api().call('PATCH /api/me', { body: { name: name.trim() } }));
      if (about !== savedAbout) setSettings(await api().call('PATCH /api/me/settings', { body: { about } }));
      haptic.success();
      showToast('success', 'Profil gespeichert');
    } catch (e) {
      haptic.warn();
      showToast('error', errorText(e));
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    haptic.select();
    setName(savedName);
    setAbout(savedAbout);
  }

  const fade = reduced ? undefined : FadeIn.duration(motion.base).easing(motion.ease);
  const fadeOut = reduced ? undefined : FadeOut.duration(motion.fast);

  return (
    <>
      <Section title="Profil" footer="Über mich: Das lesen deine Bots bei jeder Aufgabe mit, z. B. Rolle, Firma, wie du arbeitest.">
        <Row first title={user?.email ?? '–'} subtitle={user?.role === 'admin' ? 'Admin' : 'Konto'} left={<RowIcon name="at" />} />
        <InputRow label="Name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" textContentType="name" />
        <InputRow
          label="Über mich"
          value={about}
          onChangeText={setAbout}
          multiline
          maxLength={ABOUT_MAX}
          placeholder="z. B. Inhaber einer Schreinerei, mag kurze Antworten, Termine lieber vormittags."
          style={{ minHeight: 88 }}
        />
        {dirty ? (
          <Animated.View entering={fade} exiting={fadeOut} style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, padding: space.md }}>
            <Button title="Verwerfen" kind="ghost" small onPress={reset} disabled={saving} />
            <Button title="Speichern" small loading={saving} onPress={() => void save()} />
          </Animated.View>
        ) : null}
      </Section>

      <Section title="Passwort">
        <Row
          first
          title="Passwort ändern"
          left={<RowIcon name="key" />}
          chevron={!pwOpen}
          onPress={() => {
            haptic.select();
            setPwOpen((o) => !o);
          }}
        />
        {pwOpen ? (
          <Animated.View entering={fade} exiting={fadeOut}>
            <View>
              <PasswordForm onDone={() => setPwOpen(false)} />
            </View>
          </Animated.View>
        ) : null}
      </Section>
    </>
  );
}
