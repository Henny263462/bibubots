import { describe, expect, it } from "vitest";
import { cliReason, errorFor, SESSION_EXPIRED } from "../src/errors.js";
import { accountEmail, formatContacts, formatEvents, formatLabels, formatThread, formatThreads, mutationId, truncate } from "../src/format.js";
import { detectPrompt, loginError, terminalText } from "../src/login-parse.js";

process.env.TZ = "Europe/Berlin";

describe("errors", () => {
  it("maps exit codes to German messages", () => {
    expect(errorFor(2, "Error: session expired")).toBe(SESSION_EXPIRED);
    expect(errorFor(2, "Error: Proton wants a human verification (CAPTCHA)")).toMatch(/Mensch/);
    expect(errorFor(3, "Error: no conversation matches \"x\"\nTry: proton mail conversations list")).toBe('Nicht gefunden (no conversation matches "x").');
    expect(errorFor(5, "Error: 429 too many requests", true)).toMatch(/unklar/);
    expect(errorFor(5, "")).toMatch(/später/);
    expect(errorFor(42, "")).toBe("Proton-Fehler (Code 42).");
  });

  it("extracts the CLI reason", () => {
    expect(cliReason("\u001b[31mError:\u001b[0m --render accepts: text, html, raw.\nTry: x")).toBe("--render accepts: text, html, raw.");
    expect(cliReason("")).toBeNull();
  });
});

describe("formatting", () => {
  it("truncates with a note", () => {
    expect(truncate("abcdef", 10)).toBe("abcdef");
    expect(truncate("abcdefghij", 4)).toBe("abcd\n[… truncated, 6 more characters]");
  });

  it("formats thread listings", () => {
    const out = formatThreads(
      {
        conversations: [
          { id: "C1", subject: "Rechnung", num_messages: 3, num_unread: 1, num_attachments: 1, time: 1765965900, senders: [{ Name: "Jane", Address: "j@x.de" }] },
          { id: "C2", subject: "", num_messages: 1, num_unread: 0, num_attachments: 0, time: 1765965900, senders: [] },
        ],
        count: 2,
        total: 10,
        page: 0,
        has_more: true,
      },
      "folder inbox",
    );
    expect(out).toContain("2 of 10 thread(s) (folder inbox)");
    expect(out).toContain("Jane <j@x.de> | Rechnung [3 messages, 1 unread, 1 attachment(s)]");
    expect(out).toContain("thread_id: C1");
    expect(out).toContain("(no subject)");
    expect(out).toContain("more on page 1");
    expect(formatThreads({ conversations: [], count: 0 }, "search")).toBe("No threads found (search).");
  });

  it("formats a thread oldest first with warnings and budgets", () => {
    const out = formatThread(
      {
        conversation: { id: "C1", subject: "Hallo" },
        messages: [
          { id: "M2", time: 200, from: { Name: "B", Address: "b@x.de" }, to: [{ Address: "a@x.de" }], cc: [], body: "x".repeat(5000), attachments: [], phishing: true },
          { id: "M1", time: 100, from: { Address: "a@x.de" }, to: [{ Address: "b@x.de" }], cc: [], body: "first", attachments: [{ name: "a.pdf", disposition: "attachment" }, { name: "logo.png", disposition: "inline" }] },
        ],
      },
      2000,
    );
    expect(out.indexOf("message_id: M1")).toBeLessThan(out.indexOf("message_id: M2"));
    expect(out).toContain("Attachments: a.pdf");
    expect(out).not.toContain("logo.png");
    expect(out).toContain("PHISHING");
    expect(out).toContain("[… truncated, 4000 more characters]");
  });

  it("reads mutation ids, labels, events, contacts and the account email", () => {
    expect(mutationId({ action: "created", count: 1, ids: ["D1"], kind: "draft" })).toBe("D1");
    expect(mutationId(null)).toBeNull();
    expect(formatLabels({ folders: [{ name: "Work", path: "Work" }], count: 1 }, { labels: [], count: 0 })).toContain("Custom folders: Work");
    const ev = formatEvents(
      {
        events: [
          { id: "E1", title: "Zahnarzt", start: "2026-04-16T14:00:00+02:00", end: "2026-04-16T15:00:00+02:00", all_day: false, attendees: [], location: "Praxis" },
          { id: "E2", title: "Urlaub", start: "2026-07-01T00:00:00+02:00", end: "2026-07-02T00:00:00+02:00", all_day: true, attendees: [] },
        ],
        count: 2,
      },
      "from a to b",
    );
    expect(ev).toContain("16.04.2026, 14:00 – 15:00 | Zahnarzt (at Praxis)");
    expect(ev).toContain("(all day) | Urlaub");
    expect(formatContacts({ contacts: [{ id: "1", name: "Jane", email: "j@x.de" }], count: 1 }, "Ja")).toBe("1 contact(s):\n- Jane | j@x.de");
    expect(accountEmail({ account: { username: "u", email: "u@proton.me" } })).toBe("u@proton.me");
    expect(accountEmail({ nothing: true })).toBeNull();
  });
});

describe("login prompts", () => {
  it("detects the CLI's prompts at the end of the output", () => {
    expect(detectPrompt("Password: ")).toEqual({ kind: "password" });
    expect(detectPrompt("\u001b[2mPassword:\u001b[0m ")).toEqual({ kind: "password" });
    expect(detectPrompt("Signing in…\r\nTwo-factor code: ")).toEqual({ kind: "totp" });
    expect(detectPrompt("Second password: ")).toEqual({ kind: "second_password" });
    expect(detectPrompt("Email: ")).toEqual({ kind: "email" });
    expect(detectPrompt("This account also has a security key. Press Enter to use it instead of a code.\nTwo-factor code: ")).toEqual({ kind: "totp" });
    expect(detectPrompt("Security key PIN: ")).toMatchObject({ kind: "unsupported" });
    expect(detectPrompt("Signing in")).toBeNull();
    expect(detectPrompt("Password: \r\n")).toBeNull();
  });

  it("finds the verification page", () => {
    const out =
      "\nProton wants to confirm you are human. Solve the CAPTCHA on this page -\nyou can open it on any device:\n\n  https://verify.proton.me/?methods=captcha&token=abc\n\nPress Enter once it says you are verified. ";
    expect(detectPrompt(out)).toEqual({ kind: "verify", url: "https://verify.proton.me/?methods=captcha&token=abc" });
  });

  it("resolves carriage-return overwrites", () => {
    expect(terminalText("⠋ working\r⠙ working\rdone\r\nnext")).toBe("done\nnext");
  });

  it("maps login errors", () => {
    expect(loginError(2, "Password: \r\nError: Incorrect login credentials. Please try again.\r\n")).toBe("E-Mail-Adresse oder Passwort stimmt nicht.");
    expect(loginError(2, "Error: incorrect two-factor code")).toMatch(/Zwei-Faktor/);
    expect(loginError(5, "")).toMatch(/nicht erreichbar/);
    expect(loginError(1, "Error: something else")).toBe("Die Proton-Anmeldung ist fehlgeschlagen (something else).");
  });
});
