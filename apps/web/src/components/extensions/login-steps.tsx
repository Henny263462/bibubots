"use client";

import type { Extension, LoginState } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { startConnect } from "./connect";
import { extKeys } from "./ext-queries";

/**
 * Interactive login (connector container): shows the next prompt, sends each answer to
 * POST /api/extensions/login/:loginId/input and polls while the login runs.
 * Answers live only in the input until sent, then the field is cleared.
 */
export function LoginSteps({ loginId, extension, onClose }: { loginId: string; extension: Extension; onClose: () => void }) {
  const qc = useQueryClient();
  const key = extKeys.login(loginId);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.call("GET /api/extensions/login/:loginId", { params: { loginId } }),
    refetchInterval: (query) => (query.state.data?.state === "running" || !query.state.data ? 800 : false),
    gcTime: 0,
  });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const state: LoginState | undefined = q.data;
  const finished = state?.state === "done" || state?.state === "error" || state?.state === "cancelled";

  // Done: refresh the server list, tell the person, close.
  useEffect(() => {
    if (state?.state !== "done") return;
    void qc.invalidateQueries({ queryKey: extKeys.installed });
    toast.success(`${extension.name} ist verbunden.`);
    onClose();
  }, [state?.state, qc, extension.name, onClose]);

  useEffect(() => {
    if (state?.state === "cancelled") onClose();
  }, [state?.state, onClose]);

  useEffect(() => {
    if (state?.state === "input") inputRef.current?.focus();
  }, [state?.state, state?.prompt]);

  const send = async () => {
    const answer = text;
    if (!answer.trim()) return;
    setText("");
    setSending(true);
    try {
      const next = await api.call("POST /api/extensions/login/:loginId/input", { params: { loginId }, body: { text: answer } });
      qc.setQueryData(key, next);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const cancel = async () => {
    setText("");
    if (finished) return onClose();
    setCancelling(true);
    try {
      await api.call("POST /api/extensions/login/:loginId/cancel", { params: { loginId } });
    } catch {
      /* already gone */
    }
    setCancelling(false);
    onClose();
  };

  const retry = () => {
    onClose();
    void startConnect(qc, extension);
  };

  return (
    <div className="space-y-4">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${state?.state ?? "load"}:${state?.prompt ?? ""}`}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.08 } }}
          transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {!state || state.state === "running" ? (
            <div className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-[13.5px] text-muted">
              <Spinner className="size-4" /> {state ? "Anmeldung läuft …" : "Anmeldung wird gestartet …"}
            </div>
          ) : state.state === "input" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <Field label={state.prompt ?? "Eingabe"}>
                <Input
                  ref={inputRef}
                  type={state.secret ? "password" : "text"}
                  autoComplete={state.secret ? "off" : undefined}
                  spellCheck={false}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={4096}
                />
              </Field>
            </form>
          ) : state.state === "error" ? (
            <div className="flex items-start gap-2.5 rounded-2xl bg-danger/10 px-4 py-3.5 text-[13.5px] text-danger">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{state.error || "Die Anmeldung ist fehlgeschlagen."}</span>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-2xl bg-surface px-4 py-3.5 text-[13.5px]">
              <Check className="size-4 text-success" /> Verbunden
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      {q.isError ? <p className="text-[12.5px] text-danger">{errorMessage(q.error)}</p> : null}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" loading={cancelling} onClick={() => void cancel()}>
          {finished ? "Schließen" : "Abbrechen"}
        </Button>
        {state?.state === "input" ? (
          <Button variant="primary" loading={sending} disabled={!text.trim()} onClick={() => void send()}>
            Weiter
          </Button>
        ) : state?.state === "error" ? (
          <Button variant="primary" onClick={retry}>
            Erneut versuchen
          </Button>
        ) : null}
      </div>
    </div>
  );
}
