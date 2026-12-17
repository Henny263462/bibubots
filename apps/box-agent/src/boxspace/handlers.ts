import type { BoxEvent, BoxSpaceRpc } from "@bibubots/shared";
import type { z } from "zod";
import { DesktopManager } from "./desktop.js";
import { browse, deleteEntries, makeDir, moveEntries, readChunk, renameEntry, statEntry, writeChunk } from "./files-ops.js";
import { searchFiles } from "./files-search.js";
import { TerminalManager } from "./terminals.js";

type Rpc = typeof BoxSpaceRpc;
export type BoxSpaceHandlers = {
  [M in keyof Rpc]: (p: z.infer<Rpc[M]["params"]>) => Promise<z.infer<Rpc[M]["result"]>>;
};

/** RPC handlers of the box page (files browser, desktop, terminals), merged into main.ts handlers. */
export function createBoxSpace(emit: (e: BoxEvent) => void, connected: () => boolean) {
  const desktop = new DesktopManager();
  const terminals = new TerminalManager(emit, connected, () => desktop.sessionEnv());

  const handlers: BoxSpaceHandlers = {
    "files.browse": async (p) => browse(p.path, p.hidden),
    "files.stat": async (p) => statEntry(p.path),
    "files.search": async (p) => searchFiles(p),
    "files.mkdir": async (p) => makeDir(p.path),
    "files.rename": async (p) => renameEntry(p.path, p.name),
    "files.move": async (p) => {
      await moveEntries(p.paths, p.toDir);
      return { ok: true };
    },
    "files.delete": async (p) => {
      await deleteEntries(p.paths);
      return { ok: true };
    },
    "files.readChunk": async (p) => readChunk(p.path, p.offset, p.length),
    "files.writeChunk": async (p) => writeChunk(p.path, p.base64, p.append),
    "desktop.ensure": async (p) => desktop.ensure(p),
    "desktop.touch": async () => ({ running: desktop.touch() }),
    "desktop.stop": async () => ({ ok: await desktop.stop() }),
    "terminal.open": async (p) => ({ ok: await terminals.open(p.terminalId, p.cols, p.rows) }),
    "terminal.input": async (p) => ({ ok: terminals.input(p.terminalId, p.data) }),
    "terminal.resize": async (p) => ({ ok: terminals.resize(p.terminalId, p.cols, p.rows) }),
    "terminal.close": async (p) => ({ ok: terminals.close(p.terminalId) }),
    "terminal.list": async () => ({ terminalIds: terminals.list() }),
  };

  return {
    handlers,
    /** Methods whose params must not even be named in debug logs (keystrokes). */
    quiet: new Set<string>(["terminal.input", "terminal.resize", "desktop.touch", "files.readChunk", "files.writeChunk"]),
    async shutdown() {
      terminals.shutdown();
      await desktop.shutdown();
    },
  };
}
