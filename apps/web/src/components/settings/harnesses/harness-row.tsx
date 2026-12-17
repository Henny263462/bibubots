"use client";

import type { HarnessAuthState, HarnessDef } from "@bibubots/shared";
import { Download, LogOut, MoreHorizontal, Plug, RotateCw, Trash2, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { useInstalls } from "./install-store";
import { LoginFlow } from "./login-flow";

/** ACP harnesses whose box-agent login runs in a PTY with URL/device code (others: box terminal). */
const PTY_LOGIN = new Set(["grok", "cursor"]);

const reveal = { initial: { height: 0, opacity: 0 }, animate: { height: "auto", opacity: 1 }, exit: { height: 0, opacity: 0 }, transition: { duration: 0.16, ease: "easeOut" } } as const;

function statusBadge(auth: HarnessAuthState | undefined, installing: boolean) {
  if (installing) return <Badge tone="warning">Wird installiert</Badge>;
  if (auth?.installed === false) return <Badge>Nicht installiert</Badge>;
  switch (auth?.status) {
    case "ready":
      return <Badge tone="success">Angemeldet</Badge>;
    case "logging_in":
      return <Badge tone="warning">Anmeldung läuft</Badge>;
    case "logged_out":
      return <Badge>Nicht angemeldet</Badge>;
    case "error":
      return <Badge tone="danger">Fehler</Badge>;
    default:
      return <Badge>Unbekannt</Badge>;
  }
}

function subline(harness: HarnessDef, auth: HarnessAuthState | undefined): string {
  if (auth?.installed === false) {
    return auth.install === "auto" ? "Lässt sich mit einem Klick in deine Box installieren." : "Nur von Hand im Terminal der Box installierbar.";
  }
  const version = auth?.version ? `Installiert v${auth.version}` : null;
  if (auth?.status === "ready") {
    const method = auth.method === "api_key" ? "API-Key" : auth.method === "subscription" ? "Abo" : null;
    return [version, method, auth.account].filter(Boolean).join(" · ") || "Bereit";
  }
  return [version, auth?.detail ?? (harness.kind === "acp" ? "ACP-Agent" : "Mit deinem eigenen Abo anmelden")].filter(Boolean).join(" · ");
}

export function HarnessRow({ harness }: { harness: HarnessDef }) {
  const auth = useApp((s) => s.harnessAuth[harness.id]);
  const progress = useInstalls((s) => s.byHarness[harness.id]);
  const [loginId, setLoginId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const status = auth?.status ?? "unknown";
  const installing = progress?.state === "installing" || (auth?.installing === true && progress?.state !== "failed");
  const installed = auth?.installed !== false;
  const canInstall = auth?.install === "auto";
  const canLogin = harness.kind !== "acp" || PTY_LOGIN.has(harness.id);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      const res = await api.call("POST /api/harness/:id/login", { params: { id: harness.id } });
      setLoginId(res.loginId);
    });
  const logout = () => run(async () => void (await api.call("POST /api/harness/:id/logout", { params: { id: harness.id } })));
  const install = () =>
    run(async () => {
      const res = await api.call("POST /api/harness/:id/install", { params: { id: harness.id } });
      useInstalls.getState().started(harness.id, res.installId, "Installation startet …");
    });
  const uninstall = () =>
    run(async () => {
      const res = await api.call("DELETE /api/harness/:id/install", { params: { id: harness.id } });
      useInstalls.getState().started(harness.id, res.installId, "Wird entfernt …");
      setConfirmRemove(false);
    });

  let action = null;
  if (installing) action = null;
  else if (!installed) {
    action = canInstall ? (
      <Button size="sm" variant="primary" loading={busy} onClick={install}>
        <Download className="size-3.5" /> Installieren
      </Button>
    ) : null;
  } else if (status === "ready") {
    action = (
      <Button size="sm" variant="ghost" loading={busy} onClick={logout}>
        <LogOut className="size-3.5" /> Abmelden
      </Button>
    );
  } else if (!loginId && canLogin) {
    action = (
      <Button size="sm" variant="outline" loading={busy} onClick={connect}>
        <Plug className="size-3.5" /> Verbinden
      </Button>
    );
  }

  return (
    <div className="rounded-2xl border border-border px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface">
          <HarnessLogo harnessId={harness.id} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-medium">{harness.label}</span>
            {statusBadge(auth, installing)}
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted">{subline(harness, auth)}</div>
        </div>
        {action}
        {installed && canInstall && !installing ? (
          <Dropdown>
            <DropdownTrigger asChild>
              <IconButton label="Mehr" size="sm" tooltip={false}>
                <MoreHorizontal />
              </IconButton>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownItem onSelect={install}>
                <RotateCw /> Aktualisieren
              </DropdownItem>
              <DropdownItem destructive onSelect={() => setConfirmRemove(true)}>
                <Trash2 /> Deinstallieren
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {installing ? (
          <motion.div key="progress" {...reveal} className="overflow-hidden">
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5">
              <Spinner className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">{progress?.line ?? "Wird installiert …"}</span>
            </div>
          </motion.div>
        ) : progress?.state === "failed" ? (
          <motion.div key="failed" {...reveal} className="overflow-hidden">
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5 text-[13px]">
              <TriangleAlert className="size-4 shrink-0 text-danger" />
              <span className="min-w-0 flex-1">{progress.error ?? "Installation fehlgeschlagen."}</span>
              <IconButton label="Schließen" size="sm" onClick={() => useInstalls.getState().clear(harness.id)}>
                <X />
              </IconButton>
            </div>
          </motion.div>
        ) : loginId ? (
          <motion.div key="login" {...reveal} className="overflow-hidden">
            <LoginFlow loginId={loginId} onClose={() => setLoginId(null)} />
          </motion.div>
        ) : null}
      </AnimatePresence>
      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`${harness.label} deinstallieren?`}
        description="Das Programm wird aus deiner Box entfernt. Anmeldedaten und Einstellungen bleiben erhalten, du kannst es jederzeit neu installieren."
        confirmLabel="Deinstallieren"
        danger
        loading={busy}
        onConfirm={uninstall}
      />
    </div>
  );
}
