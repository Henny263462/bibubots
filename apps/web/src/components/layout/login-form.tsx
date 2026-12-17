"use client";

import { ArrowRight, KeyRound } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";
import { AvatarSvg } from "@/components/bots/bot-avatar";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { authClient, passkeyError, passkeysSupported } from "@/lib/auth-client";
import { api } from "@/lib/api";
import { getDesktop } from "@/lib/desktop";

type Mode = "checking" | "login" | "setup";

function germanAuthError(code: string | undefined, message: string | undefined) {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
    case "USER_NOT_FOUND":
      return "E-Mail oder Passwort stimmt nicht.";
    case "PASSWORD_TOO_SHORT":
      return "Das Passwort ist zu kurz (mindestens 10 Zeichen).";
    case "USER_ALREADY_EXISTS":
      return "Es gibt schon ein Konto mit dieser E-Mail.";
    case "INVALID_EMAIL":
      return "Bitte gib eine gültige E-Mail-Adresse ein.";
    default:
      return message || "Anmeldung fehlgeschlagen.";
  }
}

export function LoginForm() {
  const [mode, setMode] = useState<Mode>("checking");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"idle" | "thinking" | "done" | "error">("idle");
  const [desktop, setDesktop] = useState(false);
  const [passkeys, setPasskeys] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  useEffect(() => {
    setDesktop(!!getDesktop());
    let cancelled = false;
    (async () => {
      try {
        const [boot, health] = await Promise.all([
          fetch("/api/bootstrap", { credentials: "include" }),
          api.call("GET /api/health").catch(() => null),
        ]);
        if (cancelled) return;
        if (boot.ok) {
          window.location.replace("/");
          return;
        }
        setMode(health?.needsSetup ? "setup" : "login");
      } catch {
        if (!cancelled) setMode("login");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Conditional UI: saved passkeys show up in the e-mail field's autofill.
  useEffect(() => {
    if (mode !== "login" || !passkeysSupported()) return;
    setPasskeys(true);
    let active = true;
    void (async () => {
      if (!(await PublicKeyCredential.isConditionalMediationAvailable?.())) return;
      const res = await authClient.signIn.passkey({ autoFill: true });
      if (active && !res.error) finish();
    })();
    return () => {
      active = false;
    };
  }, [mode]);

  const finish = () => {
    setState("done");
    setTimeout(() => window.location.replace("/"), 260);
  };

  const signInWithPasskey = async () => {
    setError(null);
    setPasskeyBusy(true);
    setState("thinking");
    const res = await authClient.signIn.passkey();
    setPasskeyBusy(false);
    if (res.error) {
      const text = passkeyError(res.error);
      setError(text);
      setState(text ? "error" : "idle");
      return;
    }
    finish();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setState("thinking");
    const res =
      mode === "setup"
        ? await authClient.signUp.email({ email: email.trim(), password, name: name.trim() })
        : await authClient.signIn.email({ email: email.trim(), password });
    if (res.error) {
      setError(germanAuthError(res.error.code, res.error.message));
      setState("error");
      setBusy(false);
      return;
    }
    finish();
  };

  const valid = email.includes("@") && password.length >= (mode === "setup" ? 10 : 1) && (mode !== "setup" || name.trim().length > 0);

  return (
    <div className="fixed inset-x-0 bottom-0 top-[var(--titlebar-h)] flex items-center justify-center overflow-y-auto px-5 py-10">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="dark:invert">
            <AvatarSvg key={state} appearance={{ color: "#17131F" }} state={state} size={72} seed="login" />
          </span>
          <h1 className="mt-5 text-[22px] font-semibold tracking-tight">{mode === "setup" ? "Willkommen bei BibuBots" : "Anmelden"}</h1>
          <p className="mt-1.5 text-[13.5px] text-muted">
            {mode === "setup" ? "Lege das erste Konto an. Es wird automatisch Admin." : "Dein Team aus KI-Bots wartet schon."}
          </p>
        </div>

        {mode === "checking" ? null : (
          <form onSubmit={submit} className="space-y-3.5">
            {mode === "setup" ? (
              <Field label="Name" htmlFor="name">
                <Input id="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="h-11" />
              </Field>
            ) : null}
            <Field label="E-Mail" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoFocus={mode === "login"}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete={mode === "login" ? "username webauthn" : "email"}
                className="h-11"
              />
            </Field>
            <Field label="Passwort" htmlFor="password" hint={mode === "setup" ? "Mindestens 10 Zeichen." : undefined}>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "setup" ? "new-password" : "current-password"}
                className="h-11"
              />
            </Field>
            {error ? <p className="rounded-xl bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" className="mt-2 w-full" loading={busy} disabled={!valid}>
              {mode === "setup" ? "Konto anlegen" : "Anmelden"}
              {!busy ? <ArrowRight className="size-4" /> : null}
            </Button>
            {mode === "login" && passkeys ? (
              <Button type="button" variant="outline" size="lg" className="w-full" loading={passkeyBusy} disabled={busy} onClick={() => void signInWithPasskey()}>
                {!passkeyBusy ? <KeyRound className="size-4" /> : null}
                Mit Passkey anmelden
              </Button>
            ) : null}
          </form>
        )}

        {desktop ? (
          <button onClick={() => getDesktop()?.changeServer()} className="mx-auto mt-6 block text-[12.5px] text-muted hover:text-fg">
            Anderen Server wählen
          </button>
        ) : null}
      </motion.div>
    </div>
  );
}
