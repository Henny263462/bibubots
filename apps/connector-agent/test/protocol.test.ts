import { describe, expect, it } from "vitest";
import { childEnv, isSafeId, redact } from "../src/env.js";
import { LineSplitter, parseLoginLine } from "../src/protocol.js";

describe("parseLoginLine", () => {
  it("parses questions", () => {
    expect(parseLoginLine('{"ask":"email","label":"E-Mail-Adresse","secret":false}')).toEqual({
      kind: "ask",
      field: "email",
      label: "E-Mail-Adresse",
      secret: false,
    });
    expect(parseLoginLine('{"ask":"password","label":"Passwort","secret":true}')).toMatchObject({ kind: "ask", secret: true });
    expect(parseLoginLine('{"ask":"code"}')).toEqual({ kind: "ask", field: "code", label: "code", secret: false });
  });

  it("parses results and errors", () => {
    expect(parseLoginLine('{"ok":true,"label":"user@proton.me"}')).toEqual({ kind: "ok", label: "user@proton.me" });
    expect(parseLoginLine('{"ok":true}')).toEqual({ kind: "ok", label: null });
    expect(parseLoginLine('  {"error":"Falsches Passwort."}\r')).toEqual({ kind: "error", message: "Falsches Passwort." });
    expect(parseLoginLine('{"error":""}')).toEqual({ kind: "error", message: "Die Anmeldung ist fehlgeschlagen." });
  });

  it("ignores everything else", () => {
    for (const line of ["", "Password:", "{not json}", "[1,2]", '{"ok":false}', '{"ask":""}', '{"foo":1}', "null"]) {
      expect(parseLoginLine(line)).toBeNull();
    }
  });
});

describe("LineSplitter", () => {
  it("joins chunks into lines and flushes the tail", () => {
    const lines: string[] = [];
    const s = new LineSplitter((l) => lines.push(l));
    s.push('{"ask":"em');
    s.push('ail"}\r\nsecond\nthi');
    expect(lines).toEqual(['{"ask":"email"}', "second"]);
    s.end();
    expect(lines).toEqual(['{"ask":"email"}', "second", "thi"]);
  });

  it("drops runaway lines", () => {
    const lines: string[] = [];
    const s = new LineSplitter((l) => lines.push(l), 10);
    s.push("x".repeat(50));
    s.push("ok\n");
    expect(lines).toEqual(["ok"]);
  });
});

describe("env helpers", () => {
  it("validates ids", () => {
    expect(isSafeId("proton-1")).toBe(true);
    expect(isSafeId("ext_01ABC.x")).toBe(true);
    expect(isSafeId("../etc")).toBe(false);
    expect(isSafeId("a/b")).toBe(false);
    expect(isSafeId("")).toBe(false);
  });

  it("builds a minimal env without the agent's own variables", () => {
    process.env.CONNECTOR_TOKEN_TEST_LEAK = "leak";
    const env = childEnv({ command: "x", args: [], env: { A: "1" }, secretEnv: { B: "2" } }, "/data/servers/x", "/data");
    expect(env.HOME).toBe("/data/servers/x");
    expect(env.A).toBe("1");
    expect(env.B).toBe("2");
    expect(env.CONNECTOR_TOKEN_TEST_LEAK).toBeUndefined();
    expect(env.npm_config_cache).toMatch(/npm-cache$/);
  });

  it("redacts secret values", () => {
    expect(redact("token=abcd1234 ok", { T: "abcd1234" })).toBe("token=*** ok");
    expect(redact("short ab", { T: "ab" })).toBe("short ab");
  });
});
