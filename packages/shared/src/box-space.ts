import { z } from "zod";

/**
 * "Box" page: the person's own desktop, terminals and file browser inside their box.
 * RPC (core → box-agent), box events and REST routes live here and are merged into
 * BoxRpc / BoxEvent (box.ts) and API (api.ts).
 */

// ------------------------------------------------------------------ files

export const BoxFileEntry = z.object({
  name: z.string(),
  /** Absolute box path (/home/bibu/...). */
  path: z.string(),
  dir: z.boolean(),
  size: z.number(),
  /** Modification time, ms since epoch. */
  mtime: z.number(),
  /** Entry is a symlink (dir/size describe the target if it stays inside the home). */
  link: z.boolean().default(false),
});
export type BoxFileEntry = z.infer<typeof BoxFileEntry>;

export const BoxFilesBrowse = z.object({ path: z.string(), entries: z.array(BoxFileEntry) });
export type BoxFilesBrowse = z.infer<typeof BoxFilesBrowse>;

export const BoxSearchMode = z.enum(["name", "content"]);
export type BoxSearchMode = z.infer<typeof BoxSearchMode>;

export const BoxSearchHit = z.object({
  path: z.string(),
  name: z.string(),
  dir: z.boolean(),
  /** Content search: 1-based line number and the (trimmed) matching line. */
  line: z.number().int().optional(),
  text: z.string().optional(),
});
export type BoxSearchHit = z.infer<typeof BoxSearchHit>;

export const BoxSearchResult = z.object({ hits: z.array(BoxSearchHit), truncated: z.boolean() });
export type BoxSearchResult = z.infer<typeof BoxSearchResult>;

/** Max bytes per readChunk/writeChunk RPC (base64 adds a third on the wire). */
export const BOX_FILE_CHUNK = 2 * 1024 * 1024;

// ------------------------------------------------------------------ desktop

/** websockify port of the desktop (display :0 → 6080 + 0) inside the box network. */
export const BOX_DESKTOP_VNC_PORT = 6080;

export const BoxDesktopInfo = z.object({
  display: z.number().int(),
  vncPort: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
});
export type BoxDesktopInfo = z.infer<typeof BoxDesktopInfo>;

// ------------------------------------------------------------------ terminals

export const MAX_BOX_TERMINALS = 4;
const Cols = z.number().int().min(10).max(500);
const Rows = z.number().int().min(4).max(200);

/** Browser → core over `GET /api/box/terminals/:id/ws` (JSON text frames). */
export const TerminalClientMsg = z.discriminatedUnion("t", [
  z.object({ t: z.literal("in"), d: z.string().max(64 * 1024) }),
  z.object({ t: z.literal("resize"), cols: Cols, rows: Rows }),
]);
export type TerminalClientMsg = z.infer<typeof TerminalClientMsg>;

/** Core → browser. `out` is replayed scrollback first after (re)attaching. */
export const TerminalServerMsg = z.discriminatedUnion("t", [
  z.object({ t: z.literal("out"), d: z.string() }),
  z.object({ t: z.literal("exit"), code: z.number().int().nullable() }),
  z.object({ t: z.literal("error"), message: z.string() }),
]);
export type TerminalServerMsg = z.infer<typeof TerminalServerMsg>;

export const BoxTerminal = z.object({ id: z.string(), title: z.string(), createdAt: z.string() });
export type BoxTerminal = z.infer<typeof BoxTerminal>;

// ------------------------------------------------------------------ RPC (core → box)

const Ok = z.object({ ok: z.boolean() });
const PathParam = z.object({ path: z.string().min(1).max(4096) });

export const BoxSpaceRpc = {
  "files.browse": { params: PathParam.extend({ hidden: z.boolean().default(false) }), result: BoxFilesBrowse },
  "files.stat": { params: PathParam, result: BoxFileEntry },
  "files.search": {
    params: PathParam.extend({
      query: z.string().min(1).max(200),
      mode: BoxSearchMode,
      limit: z.number().int().min(1).max(500).default(200),
      hidden: z.boolean().default(false),
    }),
    result: BoxSearchResult,
  },
  "files.mkdir": { params: PathParam, result: BoxFileEntry },
  "files.rename": { params: PathParam.extend({ name: z.string().min(1).max(255) }), result: BoxFileEntry },
  "files.move": { params: z.object({ paths: z.array(z.string().max(4096)).min(1).max(500), toDir: z.string().max(4096) }), result: Ok },
  "files.delete": { params: z.object({ paths: z.array(z.string().max(4096)).min(1).max(500) }), result: Ok },
  "files.readChunk": {
    params: PathParam.extend({ offset: z.number().int().min(0), length: z.number().int().min(1).max(BOX_FILE_CHUNK) }),
    result: z.object({ base64: z.string(), size: z.number(), eof: z.boolean() }),
  },
  /** append=false truncates/creates the file. Parent directories are created. */
  "files.writeChunk": {
    params: PathParam.extend({ base64: z.string(), append: z.boolean() }),
    result: z.object({ size: z.number() }),
  },
  "desktop.ensure": {
    params: z.object({ width: z.number().int().min(800).max(3840).optional(), height: z.number().int().min(600).max(2160).optional() }),
    result: BoxDesktopInfo,
  },
  /** Keeps the desktop alive while someone watches (core calls it periodically). */
  "desktop.touch": { params: z.object({}), result: z.object({ running: z.boolean() }) },
  "desktop.stop": { params: z.object({}), result: Ok },
  "terminal.open": { params: z.object({ terminalId: z.string().min(1).max(64), cols: Cols, rows: Rows }), result: Ok },
  /** Raw keystrokes for the PTY. Never logged. */
  "terminal.input": { params: z.object({ terminalId: z.string(), data: z.string().max(64 * 1024) }), result: Ok },
  "terminal.resize": { params: z.object({ terminalId: z.string(), cols: Cols, rows: Rows }), result: Ok },
  "terminal.close": { params: z.object({ terminalId: z.string() }), result: Ok },
  "terminal.list": { params: z.object({}), result: z.object({ terminalIds: z.array(z.string()) }) },
} as const;

/** Box → core push events of the box page (merged into BoxEvent). */
export const BoxSpaceEvents = [
  /** PTY output (utf8). Dropped by the box while core is disconnected. Never logged. */
  z.object({ type: z.literal("terminal.output"), terminalId: z.string(), data: z.string() }),
  z.object({ type: z.literal("terminal.exit"), terminalId: z.string(), code: z.number().int().nullable() }),
] as const;

// ------------------------------------------------------------------ REST (browser → core)

const OkTrue = z.object({ ok: z.literal(true) });
const Flag = z.enum(["0", "1"]).default("0");

export const BoxSpaceApi = {
  "GET /api/box/files": { query: z.object({ path: z.string().default("/home/bibu"), hidden: Flag }), output: BoxFilesBrowse },
  "GET /api/box/files/stat": { query: z.object({ path: z.string() }), output: BoxFileEntry },
  "GET /api/box/files/search": {
    query: z.object({ path: z.string().default("/home/bibu"), q: z.string().min(1).max(200), mode: BoxSearchMode.default("name"), hidden: Flag }),
    output: BoxSearchResult,
  },
  "POST /api/box/files/mkdir": { body: z.object({ path: z.string().min(1) }), output: BoxFileEntry },
  "POST /api/box/files/rename": { body: z.object({ path: z.string().min(1), name: z.string().min(1).max(255) }), output: BoxFileEntry },
  "POST /api/box/files/move": { body: z.object({ paths: z.array(z.string()).min(1).max(500), toDir: z.string().min(1) }), output: OkTrue },
  "POST /api/box/files/delete": { body: z.object({ paths: z.array(z.string()).min(1).max(500) }), output: OkTrue },
  /** Starts the desktop if needed. Connect noVNC to `vncPath` (WebSocket). */
  "POST /api/box/desktop": {
    body: z.object({ width: z.number().int().optional(), height: z.number().int().optional() }),
    output: z.object({ vncPath: z.string(), width: z.number().int(), height: z.number().int() }),
  },
  "DELETE /api/box/desktop": { output: OkTrue },
  "GET /api/box/terminals": { output: z.object({ terminals: z.array(BoxTerminal), max: z.number().int() }) },
  "POST /api/box/terminals": { body: z.object({ cols: Cols, rows: Rows }), output: BoxTerminal },
  "DELETE /api/box/terminals/:id": { output: OkTrue },
} as const;

/*
 * Non-JSON endpoints of the box page (owner only, the person's own box):
 * - GET  /api/box/files/download?path=&inline=1   streamed file (inline only for safe preview types)
 * - POST /api/box/files/upload?path=              raw request body → file at `path` (no overwrite unless &overwrite=1)
 * - GET  /api/box/desktop/vnc                     WebSocket proxy to the desktop websockify (noVNC)
 * - GET  /api/box/terminals/:id/ws                WebSocket, TerminalClientMsg / TerminalServerMsg JSON frames
 */
