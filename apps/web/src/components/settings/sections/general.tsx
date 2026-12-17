"use client";

import { LogOut, Monitor, Moon, Server, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Row, SettingsSection } from "@/components/layout/page";
import { signOut } from "@/components/layout/sidebar";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { getDesktop } from "@/lib/desktop";
import { applyTheme } from "@/lib/theme";
import { useApp } from "@/store/app";
import { usePatchSettings } from "./use-patch-settings";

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

/** Tab "Allgemein": account, appearance, chat. */
export function GeneralSettings() {
  const user = useApp((s) => s.user);
  const settings = useApp((s) => s.settings);
  const patch = usePatchSettings();
  if (!settings || !user) return null;
  return (
    <>
      <SettingsSection title="Konto">
        <Row title={user.name} description={`${user.email}${user.role === "admin" ? " · Admin" : ""}`}>
          <Button size="sm" variant="ghost" onClick={signOut}>
            <LogOut className="size-3.5" /> Abmelden
          </Button>
        </Row>
        <DesktopRows />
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
    </>
  );
}
