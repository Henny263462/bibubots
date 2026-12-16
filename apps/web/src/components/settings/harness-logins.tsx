"use client";

import type { HarnessDef } from "@bibubots/shared";
import { Check, Copy, ExternalLink, LogOut, Plug, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { openExternal } from "@/lib/desktop";
import { copyText, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

const NO_HARNESSES: HarnessDef[] = [];

function LoginFlow({ loginId, onClose }: { loginId: string; onClose: () => void }) {
  const login = useApp((s) => s.logins[loginId]);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  const submit = async () => {
    if (!code.trim()) return;
    setSending(true);
    try {
      await api.call("POST /api/harness/login/:loginId/input", { params: { loginId }, body: { text: code.trim() } });
      setCode("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };
  const cancel = async () => {
    try {
      await api.call("POST /api/harness/login/:loginId/cancel", { params: { loginId } });
    } catch {}
    useApp.getState().clearLogin(loginId);
    onClose();
  };

  if (login?.done) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5 text-[13px]">
        {login.done.ok ? <Check className="size-4 text-success" /> : <TriangleAlert className="size-4 text-danger" />}
        <span className="flex-1">{login.done.ok ? "Verbunden." : `Anmeldung fehlgeschlagen${login.done.detail ? `: ${login.done.detail}` : "."}`}</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            useApp.getState().clearLogin(loginId);
            onClose();
          }}
        >
          Schließen
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-surface p-3.5">
      {!login ? (
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Spinner className="size-3.5" /> Anmeldung wird gestartet …
        </div>
      ) : (
        <>
          {login.text ? <p className="selectable text-[13px] whitespace-pre-wrap">{login.text}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {login.url ? (
              <Button size="sm" variant="primary" onClick={() => openExternal(login.url!)}>
                <ExternalLink className="size-3.5" /> Im Browser öffnen
              </Button>
            ) : null}
            {login.code ? (
              <button
                onClick={async () => {
                  if (await copyText(login.code!)) {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  }
                }}
                className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-bg px-3 font-mono text-[13px] tracking-wider hover:bg-hover"
              >
                {login.code}
                {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5 text-muted" />}
              </button>
            ) : null}
          </div>
          {login.needsInput ? (
            <div className="flex gap-2">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="Code hier einfügen"
                autoComplete="off"
                spellCheck={false}
                className="h-9 font-mono text-[13px]"
              />
              <Button size="md" variant="primary" loading={sending} disabled={!code.trim()} onClick={submit}>
                Senden
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[12.5px] text-muted">
              <Spinner className="size-3.5" /> Warte auf Bestätigung …
            </div>
          )}
        </>
      )}
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={cancel}>
          <X className="size-3.5" /> Abbrechen
        </Button>
      </div>
    </div>
  );
}

function HarnessRow({ harness }: { harness: HarnessDef }) {
  const auth = useApp((s) => s.harnessAuth[harness.id]);
  const [loginId, setLoginId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const status = auth?.status ?? "unknown";

  const connect = async () => {
    setBusy(true);
    try {
      const res = await api.call("POST /api/harness/:id/login", { params: { id: harness.id } });
      setLoginId(res.loginId);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    setBusy(true);
    try {
      await api.call("POST /api/harness/:id/logout", { params: { id: harness.id } });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const badge =
    status === "ready" ? (
      <Badge tone="success">Verbunden</Badge>
    ) : status === "logging_in" ? (
      <Badge tone="warning">Anmeldung läuft</Badge>
    ) : status === "error" ? (
      <Badge tone="danger">Fehler</Badge>
    ) : status === "logged_out" ? (
      <Badge>Nicht verbunden</Badge>
    ) : (
      <Badge>Unbekannt</Badge>
    );

  return (
    <div className="rounded-2xl border border-border px-4 py-3.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-medium">{harness.label}</span>
            {badge}
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted">
            {status === "ready"
              ? [auth?.method === "api_key" ? "API-Key" : auth?.method === "subscription" ? "Abo" : null, auth?.account].filter(Boolean).join(" · ") || "Bereit"
              : (auth?.detail ?? (harness.kind === "acp" ? "ACP-Agent" : "Mit deinem eigenen Abo anmelden"))}
          </div>
        </div>
        {status === "ready" ? (
          <Button size="sm" variant="ghost" loading={busy} onClick={logout}>
            <LogOut className="size-3.5" /> Abmelden
          </Button>
        ) : !loginId ? (
          <Button size="sm" variant="outline" loading={busy} onClick={connect}>
            <Plug className="size-3.5" /> Verbinden
          </Button>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {loginId ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <LoginFlow loginId={loginId} onClose={() => setLoginId(null)} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function HarnessLogins() {
  const harnesses = useApp((s) => s.instance?.harnesses) ?? NO_HARNESSES;
  const enabled = harnesses.filter((h) => h.enabled);
  if (!enabled.length) return <p className="text-[13px] text-muted">Keine Harnesses freigeschaltet. Ein Admin kann sie in der Verwaltung aktivieren.</p>;
  return (
    <>
      {enabled.map((h) => (
        <HarnessRow key={h.id} harness={h} />
      ))}
    </>
  );
}
