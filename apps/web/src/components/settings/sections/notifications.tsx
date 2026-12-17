"use client";

import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Row, SettingsSection } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getDesktop } from "@/lib/desktop";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/push";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { usePatchSettings } from "./use-patch-settings";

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

/** Tab "Benachrichtigungen". */
export function NotificationSettings() {
  const settings = useApp((s) => s.settings);
  const patch = usePatchSettings();
  if (!settings) return null;
  return (
    <SettingsSection title="Mitteilungen">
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
  );
}
