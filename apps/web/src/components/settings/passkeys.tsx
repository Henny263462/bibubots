"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input } from "@/components/ui/input";
import { authClient, passkeyError, passkeysSupported } from "@/lib/auth-client";

const PASSKEYS_KEY = ["passkeys"] as const;

interface PasskeyRow {
  id: string;
  name?: string | null;
  createdAt?: string | Date | null;
  backedUp?: boolean;
}

function defaultName(): string {
  if (typeof navigator === "undefined") return "Passkey";
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Passkey";
}

const formatDate = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : null);

/** Settings → Passkeys: list, add (with a name) and delete the person's passkeys. */
export function PasskeySettings() {
  const qc = useQueryClient();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<PasskeyRow | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => setSupported(passkeysSupported()), []);

  const q = useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: async (): Promise<PasskeyRow[]> => {
      const res = await authClient.passkey.listUserPasskeys();
      if (res.error) throw new Error("Passkeys konnten nicht geladen werden.");
      return (res.data ?? []) as PasskeyRow[];
    },
  });
  const list = q.data ?? [];

  const openAdd = () => {
    setName(defaultName());
    setAdding(true);
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await authClient.passkey.addPasskey({ name: name.trim() || defaultName() });
    setBusy(false);
    if (res?.error) {
      const text = passkeyError(res.error);
      if (text) toast.error(text);
      return;
    }
    setAdding(false);
    toast.success("Passkey gespeichert. Du kannst dich jetzt damit anmelden.");
    void qc.invalidateQueries({ queryKey: PASSKEYS_KEY });
  };

  const confirmRemove = async () => {
    if (!remove) return;
    setRemoving(true);
    const res = await authClient.passkey.deletePasskey({ id: remove.id });
    setRemoving(false);
    if (res.error) {
      toast.error("Der Passkey konnte nicht gelöscht werden.");
      return;
    }
    setRemove(null);
    void qc.invalidateQueries({ queryKey: PASSKEYS_KEY });
  };

  return (
    <>
      {list.length ? (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {list.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted">
                <KeyRound className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium">{p.name || "Passkey"}</div>
                {formatDate(p.createdAt) ? <div className="text-[12px] text-muted">Hinzugefügt am {formatDate(p.createdAt)}</div> : null}
              </div>
              {p.backedUp ? <Badge>Synchronisiert</Badge> : null}
              <IconButton label="Passkey löschen" size="sm" onClick={() => setRemove(p)}>
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </div>
      ) : q.isSuccess ? (
        <p className="text-[13px] text-muted">Noch keine Passkeys. Mit einem Passkey meldest du dich per Fingerabdruck, Gesicht oder Geräte-PIN an – ohne Passwort.</p>
      ) : null}
      {supported === false ? (
        <p className="text-[13px] text-muted">Dieser Browser kann hier keine Passkeys anlegen (nötig: HTTPS und ein aktueller Browser).</p>
      ) : supported ? (
        <Button size="sm" variant="outline" onClick={openAdd}>
          <Plus className="size-3.5" /> Passkey hinzufügen
        </Button>
      ) : null}

      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title="Passkey hinzufügen"
        description="Dein Gerät fragt gleich nach Fingerabdruck, Gesicht oder PIN."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Abbrechen
            </Button>
            <Button variant="primary" type="submit" form="passkey-add" loading={busy}>
              Weiter
            </Button>
          </>
        }
      >
        <form id="passkey-add" onSubmit={add}>
          <Field label="Name" htmlFor="passkey-name" hint="Damit du ihn später wiedererkennst, z. B. „Laptop“ oder „Handy“.">
            <Input id="passkey-name" autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </Field>
        </form>
      </Dialog>

      <Confirm
        open={remove !== null}
        onOpenChange={(v) => !v && setRemove(null)}
        title="Passkey löschen?"
        description={`„${remove?.name || "Passkey"}“ kann dich danach nicht mehr anmelden. Entferne ihn auch im Passwort-Manager deines Geräts.`}
        confirmLabel="Löschen"
        danger
        loading={removing}
        onConfirm={() => void confirmRemove()}
      />
    </>
  );
}
