import type { BoxEvent, BoxRpc, BoxRpcResult, HarnessAuthState, HarnessDef, StorageBoxRpc } from "@bibubots/shared";
import type { z } from "zod";
import { InstallManager, installInfo } from "../harness/install.js";
import { storageClean, storageUsage } from "./storage.js";

type Method = keyof typeof StorageBoxRpc;
type Params<M extends Method> = z.infer<(typeof BoxRpc)[M]["params"]>;

/** RPC handlers for harness installs and storage management (spread into main.ts handlers). */
export function storageHandlers(emit: (e: BoxEvent) => void) {
  const installs = new InstallManager((p) => emit({ type: "install.progress", ...p }));
  const handlers: { [M in Method]: (p: Params<M>) => Promise<BoxRpcResult<M>> } = {
    "harness.install": async (p) => installs.start(p.installId, p.harness, "install"),
    "harness.uninstall": async (p) => installs.start(p.installId, p.harness, "uninstall"),
    "storage.usage": async () => storageUsage(),
    "storage.clean": async (p) => storageClean(p.categories, p.taskDirs),
  };
  return { handlers, installs };
}

/**
 * Adds install info to an auth state. ACP harnesses that are not installed are not probed at all
 * (`status: "error"`, `installed: false`).
 */
export async function withInstallInfo(
  def: HarnessDef,
  installs: InstallManager,
  probe: () => Promise<HarnessAuthState>,
): Promise<HarnessAuthState> {
  const info = await installInfo(def);
  const extra = {
    installed: info.installed,
    install: info.install,
    ...(info.version ? { version: info.version } : {}),
    ...(installs.busyWith(def.id) ? { installing: true } : {}),
  };
  if (!info.installed) return { harness: def.id, status: "error", detail: "Nicht installiert", ...extra };
  return { ...(await probe()), ...extra };
}
