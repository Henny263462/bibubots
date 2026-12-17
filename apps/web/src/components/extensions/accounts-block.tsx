"use client";

import type { Extension, ExtensionAccount } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { CircleUser, RotateCw, Star, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { openOAuthPopup, startConnect } from "./connect";
import { putExtension } from "./ext-queries";
import { useExtUi } from "./ext-store";
import { SectionHead } from "./section-ui";

/** Connected accounts of a server: add, re-login, make default, disconnect. */
export function AccountsBlock({ ext }: { ext: Extension }) {
  const qc = useQueryClient();
  const pending = useExtUi((s) => s.oauthPending === ext.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<ExtensionAccount | null>(null);

  if (ext.config.auth === "none") {
    return (
      <section>
        <SectionHead title="Konto" />
        <p className="rounded-2xl bg-surface px-4 py-3 text-[13px] text-muted">Dieser Server braucht keine Anmeldung.</p>
      </section>
    );
  }

  // Popup first (inside the click), then the request.
  const connect = async (key: string) => {
    const popup = ext.config.auth === "oauth" ? openOAuthPopup() : null;
    setBusy(key);
    try {
      await startConnect(qc, ext, { popup, ...(key.startsWith("re:") ? { accountId: key.slice(3) } : {}) });
    } finally {
      setBusy(null);
    }
  };

  const makeDefault = async (a: ExtensionAccount) => {
    setBusy(`default:${a.id}`);
    try {
      putExtension(qc, await api.call("POST /api/extensions/:id/accounts/:accountId/default", { params: { id: ext.id, accountId: a.id } }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    const a = disconnecting;
    if (!a) return;
    setBusy(`del:${a.id}`);
    try {
      putExtension(qc, await api.call("DELETE /api/extensions/:id/accounts/:accountId", { params: { id: ext.id, accountId: a.id } }));
      setDisconnecting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const multiple = ext.accounts.length > 1;
  return (
    <section>
      <SectionHead
        title={multiple ? "Konten" : "Konto"}
        hint={multiple ? "Bots nutzen das Standard-Konto, wenn sie keins ausdrücklich wählen." : undefined}
        action={
          ext.accounts.length ? (
            <Button size="sm" variant="outline" loading={busy === "add"} onClick={() => void connect("add")}>
              {busy === "add" ? null : <UserPlus className="size-3.5" />} Konto hinzufügen
            </Button>
          ) : null
        }
      />
      {pending ? (
        <div className="mb-2 flex items-center gap-2.5 rounded-2xl bg-surface px-4 py-3 text-[13px] text-muted">
          <Spinner className="size-4" /> Anmeldung im Fenster läuft …
        </div>
      ) : null}
      {ext.accounts.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border px-4 py-4 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-[13px] text-muted">Noch kein Konto verbunden. Ohne Konto sehen deine Bots die Werkzeuge nicht.</p>
          <Button size="sm" variant="primary" loading={busy === "add"} onClick={() => void connect("add")}>
            Verbinden
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
          {ext.accounts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <CircleUser className="size-5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{a.label}</span>
                  {a.isDefault && multiple ? (
                    <Badge>
                      <Star /> Standard
                    </Badge>
                  ) : null}
                  {a.status === "expired" ? <Badge tone="warning">Abgelaufen</Badge> : a.status === "error" ? <Badge tone="danger">Fehler</Badge> : null}
                </div>
                {a.error ? <p className="mt-0.5 line-clamp-2 text-[12px] text-danger">{a.error}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {a.status !== "ok" ? (
                  <Button size="sm" variant="primary" loading={busy === `re:${a.id}`} onClick={() => void connect(`re:${a.id}`)}>
                    {busy === `re:${a.id}` ? null : <RotateCw className="size-3.5" />} Neu anmelden
                  </Button>
                ) : null}
                {multiple && !a.isDefault ? (
                  <Button size="sm" variant="ghost" loading={busy === `default:${a.id}`} onClick={() => void makeDefault(a)}>
                    Als Standard
                  </Button>
                ) : null}
                <Button size="sm" variant="danger-ghost" onClick={() => setDisconnecting(a)}>
                  Trennen
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Confirm
        open={!!disconnecting}
        onOpenChange={(v) => !v && setDisconnecting(null)}
        title={`${disconnecting?.label ?? "Konto"} trennen?`}
        description="Die gespeicherte Anmeldung wird gelöscht. Du kannst das Konto später wieder verbinden."
        confirmLabel="Trennen"
        danger
        loading={!!disconnecting && busy === `del:${disconnecting.id}`}
        onConfirm={() => void disconnect()}
      />
    </section>
  );
}
