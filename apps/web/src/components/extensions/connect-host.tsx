"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { oauthMessage, startConnect } from "./connect";
import { useExtUi } from "./ext-store";
import { LoginSteps } from "./login-steps";

const closeLogin = () => useExtUi.setState({ login: null });

/** Dialogs of the account connection flow, mounted once inside the Extensions dialog. */
export function ConnectHost() {
  const qc = useQueryClient();
  const login = useExtUi((s) => s.login);
  const blocked = useExtUi((s) => s.blockedRedirect);

  // OAuth callback page → window.opener.postMessage({type:"bibubots:oauth", ok}).
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const msg = oauthMessage(ev);
      if (!msg) return;
      useExtUi.setState({ oauthPending: null, blockedRedirect: null });
      void qc.invalidateQueries({ queryKey: ["extensions"] });
      if (msg.ok) toast.success("Konto verbunden.");
      else toast.error(msg.error || "Anmeldung fehlgeschlagen.");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [qc]);

  return (
    <>
      <ApiKeyDialog />
      <Dialog
        open={!!login}
        onOpenChange={(v) => {
          if (!v) useExtUi.setState({ login: null });
        }}
        title={login ? `${login.extension.name} verbinden` : "Verbinden"}
        description="Deine Angaben gehen nur an die Anmeldung im Verbindungs-Container und werden nicht gespeichert."
      >
        {login ? <LoginSteps key={login.loginId} loginId={login.loginId} extension={login.extension} onClose={closeLogin} /> : null}
      </Dialog>
      <Dialog
        open={!!blocked}
        onOpenChange={(v) => {
          if (!v) useExtUi.setState({ blockedRedirect: null });
        }}
        title={blocked ? `${blocked.extension.name} verbinden` : "Verbinden"}
        description="Dein Browser hat das Anmeldefenster blockiert. Öffne die Anmeldung hier."
        footer={
          blocked ? (
            <Button asChild variant="primary">
              <a href={blocked.url} target="_blank" rel="opener" onClick={() => useExtUi.setState({ oauthPending: blocked.extension.id })}>
                <ExternalLink className="size-4" /> Anmeldung öffnen
              </a>
            </Button>
          ) : null
        }
      >
        <p className="text-[13px] text-muted">Nach der Anmeldung schließt sich das Fenster von selbst, und die Verbindung erscheint hier.</p>
      </Dialog>
    </>
  );
}

function ApiKeyDialog() {
  const qc = useQueryClient();
  const ext = useExtUi((s) => s.apiKeyFor);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    setKey("");
    useExtUi.setState({ apiKeyFor: null });
  };

  const submit = async () => {
    if (!ext || !key.trim()) return;
    const apiKey = key.trim();
    setKey("");
    setBusy(true);
    try {
      useExtUi.setState({ apiKeyFor: null });
      await startConnect(qc, ext, { apiKey });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!ext}
      onOpenChange={(v) => {
        if (!v) close();
      }}
      title={ext ? `${ext.name} verbinden` : "API-Schlüssel"}
      description="Der Schlüssel wird verschlüsselt gespeichert und nie an Bots weitergegeben."
      footer={
        <Button variant="primary" loading={busy} disabled={!key.trim()} onClick={() => void submit()}>
          Verbinden
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="API-Schlüssel" hint={ext?.config.apiKeyName ? `Wird als ${ext.config.apiKeyName} übergeben.` : undefined}>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input
              type="password"
              autoComplete="off"
              autoFocus
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="pl-9 font-mono text-[13px]"
              maxLength={8192}
            />
          </div>
        </Field>
      </form>
    </Dialog>
  );
}
