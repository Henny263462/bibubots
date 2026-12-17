import type { TerminalServerMsg } from "@bibubots/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BoxSpace, normBoxPath } from "../src/box/boxspace.js";
import { downloadHeaders } from "../src/routes/box-space.js";
import { api, FakeBox, makeEnv, signUp, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let token: string;
let userId: string;
let box: FakeBox;

beforeAll(async () => {
  env = await makeEnv();
  const s = await signUp(env.app, "box@example.de", "Bea");
  token = s.token!;
  userId = s.body.user.id;
  a = api(env.app, token);
  box = await new FakeBox(env.core, userId).connect();
});
afterAll(async () => env.close());

describe("box paths", () => {
  it("normalizes and keeps paths inside /home/bibu", () => {
    expect(normBoxPath(undefined)).toBe("/home/bibu");
    expect(normBoxPath("docs/a.txt")).toBe("/home/bibu/docs/a.txt");
    expect(normBoxPath("/home/bibu/docs/../x/")).toBe("/home/bibu/x");
    for (const bad of ["/etc/passwd", "/home/bibu/../root", "../../etc", "/home/bibuX", "/home/bibu/\0"]) {
      expect(() => normBoxPath(bad)).toThrow();
    }
  });

  it("never serves user files as active content", () => {
    const html = downloadHeaders("seite.html", true);
    expect(html["content-type"]).toBe("text/plain; charset=utf-8");
    expect(html["content-security-policy"]).toContain("sandbox");
    const svg = downloadHeaders("bild.svg", true);
    expect(svg["content-type"]).toBe("image/svg+xml");
    expect(svg["content-security-policy"]).toContain("sandbox");
    const pdf = downloadHeaders("brief.pdf", true);
    expect(pdf["content-type"]).toBe("application/pdf");
    expect(downloadHeaders("x.bin", false)["content-disposition"]).toMatch(/^attachment;/);
  });
});

describe("file routes", () => {
  it("rejects paths outside the home before calling the box", async () => {
    const before = box.callsOf("files.browse").length;
    expect((await a.get("/api/box/files?path=/etc")).status).toBe(400);
    expect((await a.post("/api/box/files/delete", { paths: ["/home/bibu"] })).status).toBe(400);
    expect(box.callsOf("files.browse").length).toBe(before);
  });

  it("browses and searches through the box", async () => {
    box.handlers["files.browse"] = (p) => ({ path: p.path, entries: [{ name: "a.txt", path: `${p.path}/a.txt`, dir: false, size: 3, mtime: 1, link: false }] });
    box.handlers["files.search"] = () => ({ hits: [{ path: "/home/bibu/a.txt", name: "a.txt", dir: false, line: 2, text: "Treffer" }], truncated: false });
    const res = await a.get("/api/box/files?path=/home/bibu/docs&hidden=1");
    expect(res.status).toBe(200);
    expect(res.body.entries[0].name).toBe("a.txt");
    expect(box.lastCall("files.browse")!.params).toEqual({ path: "/home/bibu/docs", hidden: true });
    const s = await a.get("/api/box/files/search?q=Treffer&mode=content");
    expect(s.body.hits[0].text).toBe("Treffer");
    expect(box.lastCall("files.search")!.params).toMatchObject({ path: "/home/bibu", query: "Treffer", mode: "content", hidden: false });
  });

  it("streams downloads in chunks", async () => {
    const content = Buffer.from("hallo welt");
    box.handlers["files.stat"] = (p) => ({ name: "a.txt", path: p.path, dir: false, size: content.length, mtime: 0, link: false });
    box.handlers["files.readChunk"] = (p) => {
      // Tiny chunks to exercise the loop.
      const part = content.subarray(p.offset, p.offset + 4);
      return { base64: part.toString("base64"), size: content.length, eof: p.offset + part.length >= content.length };
    };
    const res = await env.app.request("/api/box/files/download?path=/home/bibu/a.txt&inline=1", { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("hallo welt");
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(box.callsOf("files.readChunk").length).toBeGreaterThanOrEqual(3);
  });

  it("uploads via a temp file and renames it", async () => {
    box.handlers["files.stat"] = () => {
      throw new Error("Nicht gefunden");
    };
    const written: string[] = [];
    box.handlers["files.writeChunk"] = (p) => {
      written.push(p.path);
      return { size: 5 };
    };
    box.handlers["files.rename"] = (p) => ({ name: p.name, path: `/home/bibu/up/${p.name}`, dir: false, size: 5, mtime: 0, link: false });
    const res = await env.app.request("/api/box/files/upload?path=/home/bibu/up/neu.txt", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "hallo",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { name: string }).name).toBe("neu.txt");
    expect(written[0]).toMatch(/^\/home\/bibu\/up\/\.neu\.txt\.upload-/);
    expect(Buffer.from(box.lastCall("files.writeChunk")!.params.base64, "base64").toString()).toBe("hallo");
    expect(box.lastCall("files.rename")!.params).toEqual({ path: written[0], name: "neu.txt" });
  });
});

describe("terminals", () => {
  it("limits terminals per person", async () => {
    box.handlers["terminal.open"] = () => ({ ok: true });
    box.handlers["terminal.close"] = () => ({ ok: true });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await a.post("/api/box/terminals", { cols: 80, rows: 24 });
      expect(r.status).toBe(200);
      ids.push(r.body.id);
    }
    expect((await a.post("/api/box/terminals", { cols: 80, rows: 24 })).status).toBe(409);
    const list = await a.get("/api/box/terminals");
    expect(list.body.terminals.map((t: { title: string }) => t.title)).toEqual(["Terminal 1", "Terminal 2", "Terminal 3", "Terminal 4"]);
    for (const id of ids) expect((await a.del(`/api/box/terminals/${id}`)).status).toBe(200);
    expect((await a.get("/api/box/terminals")).body.terminals).toEqual([]);
  });

  it("routes output to viewers, replays scrollback and ends on exit", async () => {
    const space = new BoxSpace(env.core);
    box.handlers["terminal.open"] = () => ({ ok: true });
    box.handlers["terminal.input"] = () => ({ ok: true });
    const t = await space.open(userId, 100, 30);
    const got: TerminalServerMsg[] = [];
    let closed = false;
    const detach = space.attach(userId, t.id, { send: (m) => got.push(m), close: () => (closed = true) });
    const evt = (event: object) => box.conn.receive(JSON.stringify({ kind: "evt", event }));
    await evt({ type: "terminal.output", terminalId: t.id, data: "$ " });
    expect(got).toEqual([{ t: "out", d: "$ " }]);
    space.input(userId, t.id, "ls\r");
    await waitFor(() => box.lastCall("terminal.input"), 1000, "input");
    expect(box.lastCall("terminal.input")!.params).toEqual({ terminalId: t.id, data: "ls\r" });
    detach();
    // Re-attach: scrollback first.
    const again: TerminalServerMsg[] = [];
    space.attach(userId, t.id, { send: (m) => again.push(m), close: () => (closed = true) });
    expect(again[0]).toEqual({ t: "out", d: "$ " });
    // Someone else cannot attach.
    expect(() => space.attach("usr_other", t.id, { send: () => {}, close: () => {} })).toThrow();
    await evt({ type: "terminal.exit", terminalId: t.id, code: 0 });
    expect(again.at(-1)).toEqual({ t: "exit", code: 0 });
    expect(closed).toBe(true);
    expect(space.list(userId)).toEqual([]);
  });
});
