import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ProtonError, SESSION_EXPIRED } from "../src/errors.js";
import { ProtonRunner } from "../src/runner.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, "fixtures/fake-proton.mjs");
const root = path.resolve(here, "..");

describe("ProtonRunner against a fake CLI", () => {
  const runner = new ProtonRunner({ bin: process.execPath, binArgs: [fake], profile: "p1", minGapMs: 50 });

  it("adds global flags and parses JSON", async () => {
    const res = await runner.json<{ conversations: Array<{ subject: string }> }>(["mail", "conversations", "list", "--folder=inbox"]);
    expect(res?.conversations[0]?.subject).toBe("mail conversations list --folder=inbox --output json --no-input --no-color --profile p1");
  });

  it("sends bodies through stdin and serializes calls", async () => {
    const started = Date.now();
    const [a, b] = await Promise.all([
      runner.json<{ ids: string[] }>(["mail", "drafts", "create", "--body=-"], { stdin: "hello", mutation: true }),
      runner.json<{ ids: string[] }>(["mail", "drafts", "create", "--body=-"], { stdin: "hello world", mutation: true }),
    ]);
    expect(a?.ids[0]).toBe("D-5");
    expect(b?.ids[0]).toBe("D-11");
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });

  it("maps a session error", async () => {
    const err = await runner.json(["mail", "conversations", "get", "--", "X"]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProtonError);
    expect((err as ProtonError).message).toBe(SESSION_EXPIRED);
    expect((err as ProtonError).code).toBe(2);
  });

  it("reports a missing binary", async () => {
    const missing = new ProtonRunner({ bin: path.join(here, "does-not-exist-proton"), minGapMs: 0 });
    await expect(missing.run(["account", "get"])).rejects.toThrow(/nicht installiert/);
  });
});

/** Runs `proton-mcp login` with the fake CLI and answers each question from `answers`. */
async function login(answers: Record<string, string>): Promise<{ asked: Array<Record<string, unknown>>; result: Record<string, unknown> }> {
  const child = spawn(process.execPath, ["--import", "tsx", path.join(root, "src/main.ts"), "login"], {
    cwd: root,
    env: { ...process.env, PROTON_BIN: process.execPath, PROTON_BIN_ARGS: JSON.stringify([fake]), PROTON_PROFILE: "t" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const asked: Array<Record<string, unknown>> = [];
  let buf = "";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`login timed out; asked ${JSON.stringify(asked)}`));
    }, 15_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      buf += d;
      let i = buf.indexOf("\n");
      while (i >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        i = buf.indexOf("\n");
        if (!line) continue;
        const msg = JSON.parse(line) as Record<string, unknown>;
        if (typeof msg.ask === "string") {
          asked.push(msg);
          child.stdin.write(`${answers[msg.ask] ?? ""}\n`);
        } else {
          clearTimeout(timer);
          child.stdin.end();
          resolve({ asked, result: msg });
        }
      }
    });
  });
}

describe("proton-mcp login (pty)", () => {
  it("asks email and password, then reports the account", async () => {
    const { asked, result } = await login({ email: "a@x.de", password: "pw" });
    expect(asked.map((a) => a.ask)).toEqual(["email", "password"]);
    expect(asked[1]).toMatchObject({ label: "Passwort", secret: true });
    expect(result).toEqual({ ok: true, label: "real@proton.me" });
  });

  it("asks for the second factor only when the CLI does", async () => {
    const { asked, result } = await login({ email: "2fa@x.de", password: "pw", totp: "123456" });
    expect(asked.map((a) => a.ask)).toEqual(["email", "password", "totp"]);
    expect(result).toMatchObject({ ok: true });
  });

  it("passes the verification page on", async () => {
    const { asked, result } = await login({ email: "captcha@x.de", password: "pw", verify: "ok" });
    expect(asked.map((a) => a.ask)).toEqual(["email", "password", "verify"]);
    expect(String(asked[2]?.label)).toContain("https://verify.proton.me/?token=t1");
    expect(result).toMatchObject({ ok: true });
  });

  it("reports a wrong password in German", async () => {
    const { result } = await login({ email: "a@x.de", password: "nope" });
    expect(result).toEqual({ error: "E-Mail-Adresse oder Passwort stimmt nicht." });
  });
});
