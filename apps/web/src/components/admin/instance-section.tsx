"use client";

import type { InstanceSettings } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Power } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Row, SettingsSection } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";
import { BoxModeCard, FirecrawlCard, GoogleCard, HarnessesCard, LimitsCard } from "./instance-cards";

const isStored = (v: string | undefined) => !!v && v.length > 0;

/** Admin: instance-wide settings with one shared save bar. Secrets are write-only (core returns "set" or ""). */
export function InstanceSection() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.adminSettings, queryFn: () => api.call("GET /api/admin/settings") });
  const [draft, setDraft] = useState<InstanceSettings | null>(null);
  const [newKey, setNewKey] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);

  // Take over fresh server data (first load, after saving).
  const [synced, setSynced] = useState<InstanceSettings | undefined>(undefined);
  if (q.data && q.data !== synced) {
    setSynced(q.data);
    setDraft(q.data);
  }

  if (!draft || !q.data) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  const saved = q.data;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved) || newKey.length > 0 || newSecret.length > 0;

  const save = async (override?: Partial<InstanceSettings>) => {
    setBusy(true);
    try {
      const google = draft.google ?? { clientId: "", clientSecret: "" };
      const body: Partial<InstanceSettings> = override ?? {
        boxMode: draft.boxMode,
        limits: draft.limits,
        firecrawl: { ...draft.firecrawl, apiKey: newKey ? newKey : saved.firecrawl.apiKey },
        // The secret only goes out when a new one was typed; core keeps the stored one otherwise.
        google: (newSecret ? { clientId: google.clientId, clientSecret: newSecret } : { clientId: google.clientId }) as InstanceSettings["google"],
        harnesses: draft.harnesses,
        defaultHarness: draft.defaultHarness,
      };
      const res = await api.call("PATCH /api/admin/settings", { body });
      qc.setQueryData(qk.adminSettings, res);
      setDraft(res);
      setNewKey("");
      setNewSecret("");
      toast.success("Gespeichert");
      setConfirmKill(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    setDraft(saved);
    setNewKey("");
    setNewSecret("");
  };

  return (
    <div className="pb-20">
      <BoxModeCard draft={draft} setDraft={setDraft} />
      <LimitsCard draft={draft} setDraft={setDraft} />
      <FirecrawlCard draft={draft} setDraft={setDraft} apiKey={{ value: newKey, onChange: setNewKey, stored: isStored(saved.firecrawl.apiKey) }} />
      <GoogleCard draft={draft} setDraft={setDraft} clientSecret={{ value: newSecret, onChange: setNewSecret, stored: isStored(saved.google?.clientSecret) }} />
      <HarnessesCard draft={draft} setDraft={setDraft} />

      <SettingsSection title="Instanz-Not-Aus" description="Stoppt alle Runden und Aufträge aller Personen.">
        <Row title={draft.killSwitch ? "Not-Aus ist aktiv" : "Not-Aus"} description={draft.killSwitch ? "Kein Bot dieser Instanz arbeitet." : "Für Notfälle."}>
          {draft.killSwitch ? (
            <Button size="sm" variant="outline" loading={busy} onClick={() => save({ killSwitch: false })}>
              Aufheben
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirmKill(true)}>
              <Power className="size-3.5" /> Alles stoppen
            </Button>
          )}
        </Row>
      </SettingsSection>

      {changed ? (
        <div className="sticky bottom-4 flex justify-end">
          <div className="flex items-center gap-2 rounded-full border border-border bg-bg p-1.5 pl-4 shadow-pop">
            <span className="text-[12.5px] text-muted">Ungespeicherte Änderungen</span>
            <Button size="sm" variant="ghost" onClick={discard}>
              Verwerfen
            </Button>
            <Button size="sm" variant="primary" loading={busy} onClick={() => save()}>
              Speichern
            </Button>
          </div>
        </div>
      ) : null}

      <Confirm
        open={confirmKill}
        onOpenChange={setConfirmKill}
        title="Instanz-Not-Aus auslösen?"
        description="Alle Bots aller Personen werden sofort angehalten."
        confirmLabel="Alles stoppen"
        danger
        loading={busy}
        onConfirm={() => save({ killSwitch: true })}
      />
    </div>
  );
}
