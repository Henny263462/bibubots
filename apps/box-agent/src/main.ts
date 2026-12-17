import { mkdir } from "node:fs/promises";
import { BoxRpc, type BoxEvent, type BoxRpcMethod, type BoxRpcResult, type HarnessDef } from "@bibubots/shared";
import type { z } from "zod";
import { createBoxSpace } from "./boxspace/handlers.js";
import { AGENT_VERSION, boxPath, config, IS_LINUX, stateDir } from "./config.js";
import { CoreConnection } from "./connection.js";
import { listFiles, readBoxFile, writeBoxFile } from "./files.js";
import { AcpAdapter } from "./harness/acp.js";
import { ClaudeAdapter } from "./harness/claude.js";
import { CodexAdapter } from "./harness/codex/adapter.js";
import { detectHarnesses } from "./harness/detect.js";
import { RunManager } from "./harness/runs.js";
import { writeSkills } from "./harness/skills.js";
import type { HarnessAdapter } from "./harness/types.js";
import { errMsg, log } from "./log.js";
import { LoginManager } from "./login/login.js";
import { ScreenManager } from "./screens/screens.js";
import { withHarnessPath } from "./harness/install-recipes.js";
import { storageHandlers, withInstallInfo } from "./storage/handlers.js";
import { BoxTools } from "./tools/index.js";

const cfg = config();
// Harness CLIs installed by the user live in the home volume (~/.local/harness/bin, ~/.local/bin).
process.env.PATH = withHarnessPath(process.env.PATH, cfg.boxHome);
if (!cfg.boxToken) log.warn("BOX_TOKEN is empty; core will most likely reject the connection");

const claude = new ClaudeAdapter();
const codex = new CodexAdapter();
const acpAdapter = new AcpAdapter();
const adapterFor = (kind: HarnessDef["kind"]): HarnessAdapter => (kind === "claude" ? claude : kind === "codex" ? codex : acpAdapter);

let conn: CoreConnection;
const emit = (e: BoxEvent) => conn.emit(e);

const runs = new RunManager(emit, adapterFor);
const logins = new LoginManager(emit);
/** loginId → harness id, to report `logging_in`. */
const loginHarness = new Map<string, string>();

// Screen activity is throttled per display (at most one event per second).
const lastActivity = new Map<number, number>();
const screens = new ScreenManager((display) => {
  const now = Date.now();
  if ((lastActivity.get(display) ?? 0) > now - 1000) return;
  lastActivity.set(display, now);
  emit({ type: "screen.activity", display });
});
const tools = new BoxTools(screens);
// ---- box page: files browser, desktop session, terminals (boxspace/)
const boxSpace = createBoxSpace(emit, () => conn?.isReady ?? false);
const storage = storageHandlers((e) => emit(e));

type Params<M extends BoxRpcMethod> = z.infer<(typeof BoxRpc)[M]["params"]>;
type Handlers = { [M in BoxRpcMethod]: (p: Params<M>) => Promise<BoxRpcResult<M>> };

const handlers: Handlers = {
  "turn.start": async (p) => ({ accepted: runs.start(p) }),
  "turn.interrupt": async (p) => ({ ok: await runs.interrupt(p.runId) }),
  "turn.steer": async (p) => ({ accepted: await runs.steer(p.runId, p.text) }),
  "approval.answer": async (p) => ({
    ok: runs.answerApproval(p.runId, p.requestId, { decision: p.decision, ...(p.message ? { message: p.message } : {}) }),
  }),
  "harness.status": async (p) => ({
    states: await Promise.all(
      p.harnesses.map((h) =>
        withInstallInfo(h, storage.installs, async () => {
          if ([...loginHarness.values()].includes(h.id)) return { harness: h.id, status: "logging_in" as const };
          try {
            return await adapterFor(h.kind).authStatus(h);
          } catch (e) {
            return { harness: h.id, status: "error" as const, detail: errMsg(e) };
          }
        }),
      ),
    ),
  }),
  "harness.models": async (p) => ({ models: await adapterFor(p.harness.kind).listModels(p.harness) }),
  "harness.login.start": async (p) => {
    const cmd = await adapterFor(p.harness.kind).loginCommand(p.harness);
    if (!cmd) return { started: false };
    loginHarness.set(p.loginId, p.harness.id);
    const started = await logins.start(p.loginId, cmd, () => {
      loginHarness.delete(p.loginId);
      if (p.harness.kind === "codex") void codex.restartServerIfIdle();
    });
    if (!started) loginHarness.delete(p.loginId);
    return { started };
  },
  "harness.login.input": async (p) => ({ ok: logins.input(p.loginId, p.text) }),
  "harness.login.cancel": async (p) => ({ ok: logins.cancel(p.loginId) }),
  "harness.logout": async (p) => {
    const ok = await adapterFor(p.harness.kind).logout(p.harness);
    if (p.harness.kind === "codex") await codex.restartServerIfIdle();
    return { ok };
  },
  "screen.ensure": async (p) => screens.ensure(p),
  "screen.destroy": async (p) => {
    await tools.browser.closeDisplay(p.display);
    return { ok: await screens.destroy(p.display) };
  },
  "tool.exec": async (p) => tools.exec(p),
  "files.list": async (p) => listFiles(p.path),
  "files.read": async (p) => readBoxFile(p.path),
  "files.write": async (p) => writeBoxFile(p.path, p.base64),
  "skills.sync": async (p) => {
    await mkdir(boxPath(p.cwd), { recursive: true });
    await writeSkills(boxPath(p.cwd), p.skills, { prune: true });
    return { ok: true };
  },
  // ---- harness installs + storage management (storage/handlers.ts)
  ...storage.handlers,
  // ---- box page: files browser, desktop, terminals (boxspace/handlers.ts)
  ...boxSpace.handlers,
};

async function handleRequest(method: string, raw: unknown): Promise<unknown> {
  if (!(method in BoxRpc)) throw new Error(`unknown method ${method}`);
  const m = method as BoxRpcMethod;
  const parsed = BoxRpc[m].params.safeParse(raw);
  if (!parsed.success) throw new Error(`invalid params for ${method}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const handler = handlers[m] as (p: unknown) => Promise<unknown>;
  // Never log params: they can contain login codes, tokens or file contents.
  if (!boxSpace.quiet.has(method)) log.debug("rpc", { method });
  return handler(parsed.data);
}

async function main() {
  await mkdir(cfg.boxHome, { recursive: true }).catch(() => undefined);
  await mkdir(stateDir(), { recursive: true }).catch(() => undefined);
  log.info("box-agent starting", { version: AGENT_VERSION, boxId: cfg.boxId, boxHome: cfg.boxHome, linux: IS_LINUX });

  let harnessCache: Awaited<ReturnType<typeof detectHarnesses>> | null = null;
  conn = new CoreConnection({
    url: cfg.coreWsUrl,
    token: cfg.boxToken,
    handleRequest,
    onOpen: async (c) => {
      harnessCache ??= await detectHarnesses();
      const res = await c.call("hello", { boxId: cfg.boxId, version: AGENT_VERSION, harnesses: harnessCache });
      log.info("hello ok", { userId: res.userId, botId: res.botId });
      // Refresh versions in the background for the next reconnect.
      void detectHarnesses().then((h) => (harnessCache = h));
    },
  });
  conn.start();

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down", { signal });
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    await runs.shutdown().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 500));
    await screens.shutdown().catch(() => undefined);
    await boxSpace.shutdown().catch(() => undefined);
    await codex.shutdown().catch(() => undefined);
    conn.stop();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (e) => log.error("unhandled rejection", { error: errMsg(e) }));
  process.on("uncaughtException", (e) => log.error("uncaught exception", { error: errMsg(e), stack: e.stack }));
}

void main();
