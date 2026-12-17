import type { HarnessAuthState, UserSettings } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button, Header, NavRow, Row, Section, Segmented, ToggleRow, Txt } from '@/components/ui';
import { HarnessLogo } from '@/components/harness-logo';
import { Icon } from '@/components/icon';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { getPushStatus, registerPush, type PushStatus } from '@/lib/push';
import { api, errorText, persistTheme, signOut, useSession } from '@/lib/session';
import { setSettings, showToast, startLogin, useApp } from '@/lib/store';
import { space, useColors, useThemePref, type ThemePref } from '@/lib/theme';
import { hostOf } from '@/lib/url';

const AUTH_LABEL: Record<HarnessAuthState['status'], string> = {
  ready: 'Verbunden',
  logged_out: 'Nicht angemeldet',
  unknown: 'Unbekannt',
  error: 'Fehler',
  logging_in: 'Anmeldung läuft',
};

export default function SettingsScreen() {
  const c = useColors();
  const user = useApp((s) => s.user);
  const settings = useApp((s) => s.settings);
  const liveAuth = useApp((s) => s.harnessAuth);
  const instance = useApp((s) => s.instance);
  const server = useSession((s) => s.server);
  const pref = useThemePref((s) => s.pref);
  const [push, setPush] = useState<PushStatus>('undetermined');
  const [busy, setBusy] = useState<string | null>(null);

  const harness = useQuery({ queryKey: qk.harness, queryFn: () => api().call('GET /api/harness') });
  const harnesses = (harness.data?.harnesses ?? instance?.harnesses ?? []).filter((h) => h.enabled);
  const authOf = (id: string) => liveAuth.find((a) => a.harness === id) ?? harness.data?.auth.find((a) => a.harness === id);

  useEffect(() => {
    void getPushStatus().then(setPush);
  }, []);

  async function patch(body: Partial<UserSettings>) {
    if (settings) setSettings({ ...settings, ...body } as UserSettings);
    try {
      setSettings(await api().call('PATCH /api/me/settings', { body }));
    } catch (e) {
      showToast('error', errorText(e));
    }
  }

  async function setTheme(t: ThemePref) {
    haptic.select();
    await persistTheme(t);
    void patch({ theme: t });
  }

  async function connect(id: string) {
    setBusy(id);
    try {
      const { loginId } = await api().call('POST /api/harness/:id/login', { params: { id } });
      startLogin(loginId, id);
      router.push({ pathname: '/harness-login', params: { loginId, harness: id } });
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function logoutHarness(id: string, label: string) {
    Alert.alert(`${label} abmelden?`, 'Bots mit diesem Harness können dann nicht mehr arbeiten.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Abmelden',
        style: 'destructive',
        onPress: async () => {
          haptic.warn();
          try {
            await api().call('POST /api/harness/:id/logout', { params: { id } });
            void harness.refetch();
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  function toggleKill(on: boolean) {
    const run = async () => {
      try {
        setSettings(await api().call('POST /api/me/kill-switch', { body: { on } }));
        if (on) haptic.warn();
        showToast(on ? 'warning' : 'success', on ? 'Not-Aus aktiv: alle Bots gestoppt' : 'Bots arbeiten wieder');
      } catch (e) {
        showToast('error', errorText(e));
      }
    };
    if (!on) return void run();
    Alert.alert('Not-Aus einschalten?', 'Alle laufenden Runden und Aufträge deiner Bots werden sofort gestoppt. Bots nehmen keine neue Arbeit an, bis du den Not-Aus wieder ausschaltest.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Alle stoppen', style: 'destructive', onPress: () => {
          haptic.warn();
          void run();
        } },
    ]);
  }

  async function enablePush() {
    if (push === 'denied') return void Linking.openSettings();
    setPush(await registerPush(true));
  }

  const n = settings?.notifications ?? { approvals: true, taskDone: true, botMessages: true };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header large title="Einstellungen" />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingTop: space.sm, paddingBottom: space.xl }} contentInsetAdjustmentBehavior="automatic">
        <Section title="Konto">
          <Row first title={user?.name ?? '–'} subtitle={user ? `${user.email}${user.role === 'admin' ? ' · Admin' : ''}` : undefined} />
        </Section>

        <Section title="Darstellung">
          <View style={{ padding: space.md }}>
            <Segmented<ThemePref>
              value={pref}
              onChange={(t) => void setTheme(t)}
              options={[
                { value: 'light', label: 'Hell' },
                { value: 'dark', label: 'Dunkel' },
                { value: 'system', label: 'System' },
              ]}
            />
          </View>
        </Section>

        <Section title="Chat" footer="Sonst lange auf eine Nachricht drücken → Arbeitsverlauf">
          <ToggleRow first title="Werkzeug-Schritte im Chat anzeigen" value={settings?.showToolSteps ?? false} onChange={(v) => void patch({ showToolSteps: v })} />
        </Section>

        <Section title="Benachrichtigungen" footer="Freigaben kannst du direkt in der Benachrichtigung erlauben oder ablehnen.">
          <Row
            first
            title="Push auf diesem Gerät"
            subtitle={push === 'granted' ? 'Aktiv' : push === 'denied' ? 'In den Systemeinstellungen blockiert' : push === 'unsupported' ? 'Auf diesem Gerät nicht verfügbar' : 'Noch nicht erlaubt'}
            right={push === 'granted' || push === 'unsupported' ? <Icon name={push === 'granted' ? 'check' : 'ban'} size={18} color={push === 'granted' ? c.success : c.muted} /> : <Button title={push === 'denied' ? 'Öffnen' : 'Aktivieren'} small onPress={() => void enablePush()} />}
          />
          <ToggleRow title="Freigaben" subtitle="Bot braucht dich" value={n.approvals} onChange={(v) => void patch({ notifications: { ...n, approvals: v } })} />
          <ToggleRow title="Aufträge fertig" value={n.taskDone} onChange={(v) => void patch({ notifications: { ...n, taskDone: v } })} />
          <ToggleRow title="Neue Bot-Nachrichten" value={n.botMessages} onChange={(v) => void patch({ notifications: { ...n, botMessages: v } })} />
        </Section>

        <Section title="Bots">
          <NavRow first icon="plug" title="Erweiterungen" detail="MCP, Skills, Plugins" onPress={() => router.push('/extensions')} />
        </Section>

        <Section title="Harnesses" footer="Jede Person meldet sich mit ihrem eigenen Abo an. Codes werden nur an das Programm in deiner Box weitergereicht.">
          {harnesses.length === 0 ? <Row first title={harness.isLoading ? 'Wird geladen …' : 'Keine Harnesses aktiv'} /> : null}
          {harnesses.map((h, i) => {
            const a = authOf(h.id);
            const ready = a?.status === 'ready';
            const dot = ready ? c.success : a?.status === 'error' ? c.danger : a?.status === 'logging_in' ? c.warning : c.muted;
            return (
              <Row
                key={h.id}
                first={i === 0}
                title={h.label}
                subtitle={[a ? AUTH_LABEL[a.status] : 'Unbekannt', a?.account, a?.method === 'api_key' ? 'API-Key' : undefined].filter(Boolean).join(' · ')}
                left={
                  <View style={styles.logo}>
                    <HarnessLogo harnessId={h.id} size={22} keepSpace />
                    <View style={[styles.dot, styles.logoDot, { backgroundColor: dot, borderColor: c.bg }]} />
                  </View>
                }
                right={
                  ready ? (
                    <Button title="Abmelden" kind="ghost" small onPress={() => logoutHarness(h.id, h.label)} />
                  ) : (
                    <Button title="Verbinden" small loading={busy === h.id} onPress={() => void connect(h.id)} />
                  )
                }
              />
            );
          })}
        </Section>

        <Section title="Sicherheit">
          <Row
            first
            title="Not-Aus"
            subtitle={settings?.killSwitch ? 'Aktiv – alle Bots sind gestoppt' : 'Stoppt sofort alle Bots und Aufträge'}
            left={<Icon name="power" size={20} color={settings?.killSwitch ? c.danger : c.text} />}
            right={<Switch value={!!settings?.killSwitch} onValueChange={toggleKill} trackColor={{ true: c.danger, false: c.surface2 }} thumbColor="#FFFFFF" ios_backgroundColor={c.surface2} />}
          />
        </Section>

        <Section title="Server">
          <Row first title={hostOf(server)} subtitle={instance ? `Version ${instance.version}` : undefined} left={<Icon name="server" size={20} color={c.text} />} />
          <Row
            title="Server ändern"
            chevron
            onPress={() =>
              Alert.alert('Server ändern?', 'Du wirst abgemeldet und kannst dich mit einem anderen Server verbinden.', [
                { text: 'Abbrechen', style: 'cancel' },
                { text: 'Ändern', onPress: () => void signOut() },
              ])
            }
          />
          <Row
            title="Abmelden"
            danger
            onPress={() =>
              Alert.alert('Abmelden?', undefined, [
                { text: 'Abbrechen', style: 'cancel' },
                { text: 'Abmelden', style: 'destructive', onPress: () => {
                  haptic.warn();
                  void signOut();
                } },
              ])
            }
          />
        </Section>

        <Txt variant="tiny" muted style={{ textAlign: 'center', marginBottom: space.xl }}>
          BibuBots {Constants.expoConfig?.version ?? ''}
        </Txt>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5 },
  logo: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  logoDot: { position: 'absolute', right: -3, bottom: -3, borderWidth: 2, width: 12, height: 12, borderRadius: 6 },
});
