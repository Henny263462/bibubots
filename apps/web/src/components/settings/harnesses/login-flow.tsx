"use client";

import { Check, Copy, ExternalLink, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { openExternal } from "@/lib/desktop";
import { copyText, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

/** PTY login of a harness: shows URL / device code and forwards a pasted code to the login process only. */
export function LoginFlow({ loginId, onClose }: { loginId: string; onClose: () => void }) {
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
