import readline from "node:readline";
import { accountArgs } from "./args.js";
import { accountEmail } from "./format.js";
import { detectPrompt, loginError, type LoginPrompt } from "./login-parse.js";
import { binArgsFromEnv, cliEnv, ProtonRunner, resolveBin } from "./runner.js";

type IPty = import("node-pty").IPty;

/**
 * `proton-mcp login`: signs the profile PROTON_PROFILE in with `proton account login`, driven
 * through a pseudo terminal (the CLI only asks for the password and second factor at a TTY).
 *
 * Speaks the JSON-lines login protocol on stdout and reads answers line by line from stdin:
 *   {"ask":"email","label":"E-Mail-Adresse","secret":false}
 *   {"ok":true,"label":"user@proton.me"} | {"error":"…"}
 * Answers go only into the pseudo terminal; nothing of them is printed or logged.
 */

const say = (msg: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(msg)}\n`);

const QUESTIONS: Record<Exclude<LoginPrompt["kind"], "verify" | "unsupported">, { ask: string; label: string; secret: boolean }> = {
  email: { ask: "email", label: "E-Mail-Adresse", secret: false },
  password: { ask: "password", label: "Passwort", secret: true },
  totp: { ask: "totp", label: "Zwei-Faktor-Code (aus der Authenticator-App)", secret: false },
  second_password: { ask: "mailbox_password", label: "Postfach-Passwort (zweites Passwort)", secret: true },
};

export async function runLogin(): Promise<number> {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const answer = async (q: { ask: string; label: string; secret: boolean }): Promise<string | null> => {
    say(q);
    const next = await lines.next();
    return next.done ? null : String(next.value).replace(/[\r\n]+/g, "");
  };
  const finish = (code: number, msg: Record<string, unknown>) => {
    say(msg);
    rl.close();
    return code;
  };

  let pty: typeof import("node-pty");
  try {
    pty = await import("node-pty");
  } catch {
    return finish(1, { error: "Die Anmeldung ist hier nicht möglich (node-pty fehlt)." });
  }

  const email = (await answer(QUESTIONS.email))?.trim();
  if (!email) return finish(1, { error: "Abgebrochen." });

  const profile = process.env.PROTON_PROFILE || "default";
  const bin = resolveBin(process.env.PROTON_BIN ?? "proton");
  const env = { ...cliEnv(), TERM: "dumb" } as Record<string, string>;
  delete env.PROTON_NO_INPUT; // this one run has to ask
  let term: IPty;
  try {
    term = pty.spawn(bin, [...binArgsFromEnv(), "account", "login", `--user=${email}`, `--profile=${profile}`, "--no-color"], {
      name: "dumb",
      cols: 400,
      rows: 40,
      cwd: process.env.HOME ?? process.cwd(),
      env,
    });
  } catch {
    return finish(1, { error: "Das Programm „proton“ konnte nicht gestartet werden." });
  }

  let raw = "";
  let consumed = 0;
  let busy = false;
  let settled = false;
  const timeout = setTimeout(() => term.kill(), 10 * 60_000);

  const exit = new Promise<number | null>((resolve) => term.onExit(({ exitCode }) => resolve(exitCode)));

  const handle = async () => {
    if (busy || settled) return;
    const prompt = detectPrompt(raw.slice(consumed));
    if (!prompt) return;
    busy = true;
    consumed = raw.length;
    try {
      let reply: string | null;
      if (prompt.kind === "unsupported") {
        settled = true;
        say({ error: prompt.message });
        term.kill();
        return;
      }
      if (prompt.kind === "verify") {
        reply = await answer({
          ask: "verify",
          label: `Proton möchte bestätigen, dass du ein Mensch bist. Öffne diese Seite, löse die Aufgabe und bestätige danach hier:${prompt.url ? ` ${prompt.url}` : ""}`,
          secret: false,
        });
        if (reply !== null) reply = "";
      } else if (prompt.kind === "email") {
        reply = email;
      } else {
        reply = await answer(QUESTIONS[prompt.kind]);
      }
      if (reply === null) {
        settled = true;
        say({ error: "Abgebrochen." });
        term.kill();
        return;
      }
      term.write(`${reply}\r`);
    } finally {
      busy = false;
    }
    // Output that arrived while we waited for the answer may already hold the next prompt.
    setTimeout(() => void handle(), 50);
  };

  term.onData((data) => {
    raw = (raw + data).slice(-64_000);
    if (consumed > raw.length) consumed = 0;
    setTimeout(() => void handle(), 80);
  });

  const code = await exit;
  clearTimeout(timeout);
  if (settled) {
    rl.close();
    return 1;
  }
  if (code !== 0) return finish(1, { error: loginError(code, raw) });

  // Signed in: show the account's address (falls back to what was typed).
  let label = email;
  try {
    const runner = new ProtonRunner({ profile, minGapMs: 0 });
    label = accountEmail(await runner.json(accountArgs())) ?? email;
  } catch {
    // keep the typed address
  }
  return finish(0, { ok: true, label });
}
