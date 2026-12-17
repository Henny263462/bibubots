"use client";

import type { UserSettings } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, LogOut, Monitor, Moon, Power, Server, Sun, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageFrame, Row, SettingsSection } from "@/components/layout/page";
import { signOut } from "@/components/layout/sidebar";
import { HarnessLogins } from "@/components/settings/harness-logins";
import { PasskeySettings } from "@/components/settings/passkeys";
import { StorageSettings } from "@/components/settings/storage";
import { UsageSettings } from "@/components/settings/usage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { getDesktop } from "@/lib/desktop";
import { qk } from "@/lib/queries";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/push";
import { applyTheme } from "@/lib/theme";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

function usePatchSettings() {
  const setSettings = useApp((s) => s.setSettings);
  return async (patch: Partial<UserSettings>) => {
    const prev = useApp.getState().settings;
    if (prev) setSettings({ ...prev, ...patch });
    try {
      setSettings(await api.call("PATCH /api/me/settings", { body: patch }));
    } catch (err) {
      if (prev) setSettings(prev);
      toast.error(errorMessage(err));
    }
  };
}

function PushRow() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => setDesktop(!!getDesktop()), []);
  if (desktop === null) return null;
  return desktop ? <DesktopNotifyRow /> : <WebPushRow />;
}

/** Electron has no Web Push; the app shows local notifications from live events instead. */
function DesktopNotifyRow() {
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  useEffect(() => {
    setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);
  const test = async () => {
    if (typeof Notification === "undefined") return;
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPerm(p);
    if (p === "granted") new Notification("BibuBots", { body: "So sehen Mitteilungen aus.", icon: "/icon.svg" });
  };
  return (
    <Row
      title="Desktop-Mitteilungen"
      description={
        perm === "denied"
          ? "Mitteilungen sind im System blockiert. Erlaube sie in den Systemeinstellungen."
          : "Kommen direkt von der Desktop-App, solange sie läuft (auch minimiert)."
      }
    >
      {perm !== "unsupported" && perm !== "denied" ? (
        <Button size="sm" variant="ghost" onClick={() => void test()}>
          <BellRing className="size-3.5" /> Testen
        </Button>
      ) : null}
    </Row>
  );
}

function WebPushRow() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getPushState().then(setState);
  }, []);
  const label: Record<PushState, string> = {
    unsupported: "Dieser Browser unterstützt keine Push-Mitteilungen.",
    insecure: "Push braucht eine sichere Verbindung (HTTPS).",
    denied: "Mitteilungen sind im Browser blockiert. Erlaube sie in den Website-Einstellungen.",
    off: "Freigaben, fertige Aufträge und neue Nachrichten, auch wenn die App zu ist.",
    on: "Aktiv auf diesem Gerät.",
  };
  const toggle = async () => {
    setBusy(true);
    try {
      setState(state === "on" ? await disablePush() : await enablePush());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row title="Push-Mitteilungen" description={state ? label[state] : "…"}>
      {state === "on" || state === "off" ? (
        <Button size="sm" variant={state === "on" ? "ghost" : "primary"} loading={busy} onClick={toggle}>
          <BellRing className="size-3.5" /> {state === "on" ? "Deaktivieren" : "Aktivieren"}
        </Button>
      ) : null}
    </Row>
  );
}

function DesktopRows() {
  const [desk, setDesk] = useState<ReturnType<typeof getDesktop>>(null);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  useEffect(() => {
    const d = getDesktop();
    setDesk(d);
    void d?.getAutostart().then(setAutostart);
  }, []);
  if (!desk) return null;
  return (
    <>
      <Row title="Mit dem System starten" description={`BibuBots Desktop ${desk.appVersion}`}>
        <Switch
          checked={!!autostart}
          disabled={autostart === null}
          onCheckedChange={async (v) => {
            setAutostart(v);
            await desk.setAutostart(v);
          }}
        />
      </Row>
      <Row title="Server" description="Mit einem anderen BibuBots-Server verbinden.">
        <Button size="sm" variant="outline" onClick={() => desk.changeServer()}>
          <Server className="size-3.5" /> Server wechseln
        </Button>
      </Row>
    </>
  );
}

function PolicyRules() {
  const qc = useQueryClient();
  const bots = useApp((s) => s.bots);
  const q = useQuery({ queryKey: qk.policyRules, queryFn: () => api.call("GET /api/policy-rules") });
  const rules = (q.data ?? []).filter((r) => r.createdFrom !== "default");
  if (!rules.length) return <p className="text-[13px] text-muted">Noch keine eigenen Regeln. „Immer erlauben“ bei einer Freigabe legt hier eine an.</p>;
  return (
    <div className="divide-y divide-border rounded-2xl border border-border">
      {rules.map((r) => (
        <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
          <Badge tone={r.decision === "allow" ? "success" : r.decision === "deny" ? "danger" : "warning"}>
            {r.decision === "allow" ? "Erlauben" : r.decision === "deny" ? "Verbieten" : "Fragen"}
          </Badge>
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{r.toolPattern}</span>
          <span className="truncate text-[12px] text-muted">{r.botId ? (bots[r.botId]?.name ?? "Bot") : "Alle Bots"}</span>
          <IconButton
            label="Regel löschen"
            size="sm"
            onClick={async () => {
              try {
                await api.call("DELETE /api/policy-rules/:id", { params: { id: r.id } });
                void qc.invalidateQueries({ queryKey: qk.policyRules });
              } catch (err) {
                toast.error(errorMessage(err));
              }
            }}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

export default function SettingsPage() {
  const user = useApp((s) => s.user);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const patch = usePatchSettings();
  const [confirmKill, setConfirmKill] = useState(false);
  const [killBusy, setKillBusy] = useState(false);

  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);

  if (!settings || !user) return null;

  const setKill = async (on: boolean) => {
    setKillBusy(true);
    try {
      setSettings(await api.call("POST /api/me/kill-switch", { body: { on } }));
      toast.success(on ? "Not-Aus aktiviert. Alle Bots pausieren." : "Not-Aus aufgehoben.");
      setConfirmKill(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setKillBusy(false);
    }
  };

  return (
    <PageFrame title="Einstellungen">
      <SettingsSection title="Konto">
        <Row title={user.name} description={`${user.email}${user.role === "admin" ? " · Admin" : ""}`}>
          <Button size="sm" variant="ghost" onClick={signOut}>
            <LogOut className="size-3.5" /> Abmelden
          </Button>
        </Row>
        <DesktopRows />
      </SettingsSection>

      <SettingsSection id="passkeys" title="Passkeys" description="Anmelden ohne Passwort, mit Fingerabdruck, Gesicht oder Geräte-PIN.">
        <PasskeySettings />
      </SettingsSection>

      <SettingsSection title="Darstellung">
        <Row title="Design" description="Hell, dunkel oder wie das System.">
          <Segmented
            value={settings.theme}
            onChange={(theme) => {
              applyTheme(theme);
              void patch({ theme });
            }}
            options={[
              { value: "light", label: (<><Sun /> Hell</>) },
              { value: "dark", label: (<><Moon /> Dunkel</>) },
              { value: "system", label: (<><Monitor /> System</>) },
            ]}
          />
        </Row>
      </SettingsSection>

      <SettingsSection title="Chat">
        <Row title="Werkzeug-Schritte im Chat anzeigen" description="Sonst nur über Rechtsklick → Arbeitsverlauf">
          <Switch checked={settings.showToolSteps === true} onCheckedChange={(v) => patch({ showToolSteps: v })} />
        </Row>
      </SettingsSection>

      <SettingsSection title="Benachrichtigungen">
        <PushRow />
        <Row title="Freigaben" description="Wenn ein Bot dich etwas fragen muss.">
          <Switch checked={settings.notifications.approvals} onCheckedChange={(v) => patch({ notifications: { ...settings.notifications, approvals: v } })} />
        </Row>
        <Row title="Fertige Aufträge" description="Wenn ein längerer Auftrag abgeschlossen ist.">
          <Switch checked={settings.notifications.taskDone} onCheckedChange={(v) => patch({ notifications: { ...settings.notifications, taskDone: v } })} />
        </Row>
        <Row title="Neue Nachrichten" description="Wenn ein Bot schreibt, während die App im Hintergrund ist.">
          <Switch checked={settings.notifications.botMessages} onCheckedChange={(v) => patch({ notifications: { ...settings.notifications, botMessages: v } })} />
        </Row>
      </SettingsSection>

      <SettingsSection title="Harnesses" description="Jede Person meldet sich mit ihrem eigenen Abo an. Zugangsdaten verlassen deine Box nicht.">
        <HarnessLogins />
      </SettingsSection>

      <SettingsSection id="nutzung" title="Nutzung" description="Abo-Limits und Tokens deiner Bots.">
        <UsageSettings />
      </SettingsSection>

      <SettingsSection id="speicher" title="Speicher" description="Was in deiner Box Platz belegt, und was weg kann.">
        <StorageSettings />
      </SettingsSection>

      <SettingsSection title="Regeln" description="Was Bots ohne Rückfrage dürfen.">
        <PolicyRules />
      </SettingsSection>

      <SettingsSection id="not-aus" title="Not-Aus" description="Stoppt sofort alle laufenden Runden und Aufträge deiner Bots.">
        <div className={`flex items-center justify-between gap-4 rounded-2xl border px-4 py-3.5 ${settings.killSwitch ? "border-danger/40 bg-danger/6" : "border-border"}`}>
          <div className="flex items-center gap-3">
            <span className={`inline-flex size-9 items-center justify-center rounded-full ${settings.killSwitch ? "bg-danger text-white" : "bg-surface-2 text-muted"}`}>
              <Power className="size-4" />
            </span>
            <div>
              <div className="text-[13.5px] font-medium">{settings.killSwitch ? "Not-Aus ist aktiv" : "Not-Aus"}</div>
              <div className="text-[12.5px] text-muted">{settings.killSwitch ? "Kein Bot arbeitet, bis du ihn aufhebst." : "Alle Bots sofort anhalten."}</div>
            </div>
          </div>
          {settings.killSwitch ? (
            <Button size="sm" variant="outline" loading={killBusy} onClick={() => setKill(false)}>
              Aufheben
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirmKill(true)}>
              Alles stoppen
            </Button>
          )}
        </div>
      </SettingsSection>

      <Confirm
        open={confirmKill}
        onOpenChange={setConfirmKill}
        title="Not-Aus auslösen?"
        description="Alle laufenden Runden und Aufträge werden sofort gestoppt. Neue Nachrichten werden gespeichert, aber nicht bearbeitet."
        confirmLabel="Alles stoppen"
        danger
        loading={killBusy}
        onConfirm={() => setKill(true)}
      />
    </PageFrame>
  );
}
