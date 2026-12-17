"use client";

import { Power } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsSection } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

/** Tab "Not-Aus": stop every running turn and task at once. */
export function KillSwitchSettings() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const [confirmKill, setConfirmKill] = useState(false);
  const [killBusy, setKillBusy] = useState(false);
  if (!settings) return null;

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
    <>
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
    </>
  );
}
