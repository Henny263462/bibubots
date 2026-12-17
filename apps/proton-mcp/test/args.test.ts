import { describe, expect, it } from "vitest";
import {
  contactsArgs,
  createEventArgs,
  draftArgs,
  eventsArgs,
  listThreadsArgs,
  markArgs,
  moveArgs,
  readThreadArgs,
  searchThreadsArgs,
  sendArgs,
} from "../src/args.js";
import { globalArgs, withGlobals } from "../src/runner.js";

describe("mail args", () => {
  it("lists the inbox by default and clamps the limit", () => {
    expect(listThreadsArgs({})).toEqual(["mail", "conversations", "list", "--folder=inbox", "--limit=20"]);
    expect(listThreadsArgs({ folder: "archive", unread_only: true, limit: 500, page: 2 })).toEqual([
      "mail",
      "conversations",
      "list",
      "--folder=archive",
      "--limit=100",
      "--unread",
      "--page=2",
    ]);
  });

  it("searches all folders with the given filters only", () => {
    expect(searchThreadsArgs({ query: "Rechnung", from: "a@b.de", after: "2026-01-01", has_attachments: true, to: " " })).toEqual([
      "mail",
      "conversations",
      "list",
      "--folder=all",
      "--limit=20",
      "--keyword=Rechnung",
      "--from=a@b.de",
      "--after=2026-01-01",
      "--has-attachments",
    ]);
  });

  it("keeps values that start with a dash as values and ids after --", () => {
    expect(searchThreadsArgs({ query: "-weird" })).toContain("--keyword=-weird");
    expect(readThreadArgs("-abc==")).toEqual(["mail", "conversations", "get", "--strip-quotes", "--", "-abc=="]);
    expect(readThreadArgs("X", false)).toEqual(["mail", "conversations", "get", "--", "X"]);
  });

  it("drafts a new mail or a reply, body always via stdin", () => {
    expect(draftArgs({ to: ["Jane <j@x.de>", "k@x.de"], cc: ["c@x.de"], subject: "Hallo", body: "secret text" })).toEqual([
      "mail",
      "drafts",
      "create",
      "--to=Jane <j@x.de>",
      "--to=k@x.de",
      "--cc=c@x.de",
      "--subject=Hallo",
      "--body=-",
    ]);
    const reply = draftArgs({ reply_to_thread_id: "T1", reply_all: true, subject: "ignored", body: "x" });
    expect(reply).toEqual(["mail", "conversations", "reply", "--draft", "--everyone", "--body=-", "--", "T1"]);
    expect(reply.join(" ")).not.toContain("x ");
  });

  it("sends drafts, replies and new mail", () => {
    expect(sendArgs({ draft_id: "D1", body: "ignored" })).toEqual(["mail", "drafts", "send", "--", "D1"]);
    expect(sendArgs({ reply_to_thread_id: "T1", body: "x" })).toEqual(["mail", "conversations", "reply", "--body=-", "--", "T1"]);
    expect(sendArgs({ to: ["a@b.de"], subject: "S", body: "x" })).toEqual(["mail", "messages", "send", "--to=a@b.de", "--subject=S", "--body=-"]);
  });

  it("moves and marks threads", () => {
    expect(moveArgs(["A", "B"], " archive ")).toEqual(["mail", "conversations", "move", "--into=archive", "--", "A", "B"]);
    expect(markArgs(["A"], true)).toEqual(["mail", "conversations", "mark", "read", "--", "A"]);
    expect(markArgs(["A"], false)).toEqual(["mail", "conversations", "mark", "unread", "--", "A"]);
  });
});

describe("calendar and contacts args", () => {
  it("defaults the event range to a week from today", () => {
    process.env.TZ = "Europe/Berlin";
    const args = eventsArgs({}, new Date("2026-12-17T10:00:00Z"));
    expect(args).toEqual(["calendar", "events", "list", "--after=2026-12-17", "--before=2026-12-24", "--limit=50"]);
    expect(eventsArgs({ after: "2026-01-01", before: "2026-01-31", keyword: "Arzt", calendar: "Privat" })).toEqual([
      "calendar",
      "events",
      "list",
      "--after=2026-01-01",
      "--before=2026-01-31",
      "--limit=50",
      "--calendar=Privat",
      "--keyword=Arzt",
    ]);
  });

  it("creates events; end wins over duration", () => {
    expect(createEventArgs({ title: "Zahnarzt", start: "2026-04-16T14:00", duration: "1h", reminders: ["1d:email"], location: "Praxis" })).toEqual([
      "calendar",
      "events",
      "create",
      "--title=Zahnarzt",
      "--start=2026-04-16T14:00",
      "--duration=1h",
      "--location=Praxis",
      "--remind=1d:email",
    ]);
    const withEnd = createEventArgs({ title: "Urlaub", start: "2026-07-01", end: "2026-07-14", duration: "2d", all_day: true });
    expect(withEnd).toContain("--end=2026-07-14");
    expect(withEnd).toContain("--all-day");
    expect(withEnd.some((a) => a.startsWith("--duration"))).toBe(false);
  });

  it("searches contacts", () => {
    expect(contactsArgs("Jane", undefined)).toEqual(["contacts", "list", "--limit=20", "--keyword=Jane"]);
    expect(contactsArgs(undefined, 5)).toEqual(["contacts", "list", "--limit=5"]);
  });
});

describe("global flags", () => {
  it("go before the -- separator", () => {
    expect(globalArgs("work")).toEqual(["--output", "json", "--no-input", "--no-color", "--profile", "work"]);
    expect(withGlobals(["mail", "drafts", "send", "--", "-D1"], undefined)).toEqual([
      "mail",
      "drafts",
      "send",
      "--output",
      "json",
      "--no-input",
      "--no-color",
      "--",
      "-D1",
    ]);
    expect(withGlobals(["contacts", "list"], undefined).slice(-4)).toEqual(["--output", "json", "--no-input", "--no-color"]);
  });
});
