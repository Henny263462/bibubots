import type { BoxEvent, HarnessDef } from "@bibubots/shared";
import type { BoxRef } from "../box/manager.js";
import type { Core } from "../core.js";
import { newId } from "../ids.js";
import { HttpError, logger } from "../util.js";

const log = logger("harness-install");

/**
 * Installs ACP harness CLIs into the person's own box (user prefix in the home volume).
 *
 * Availability model: the instance-level `enabled` flag (admin page) stays the gate for which
 * harnesses exist on this instance at all (bot pickers, turns). Each person then installs an
 * enabled harness into their own box from the settings; until then it shows "Nicht installiert".
 */
export class HarnessInstallService {
  /** installId → owner, for progress routing and validation. */
  private running = new Map<string, { userId: string; harness: string; label: string; action: "install" | "uninstall" }>();

  constructor(private core: Core) {
    core.boxes.onEvent((box, evt) => {
      if (evt.type === "install.progress") this.onProgress(box, evt);
    });
  }

  private async def(id: string): Promise<HarnessDef> {
    const def = await this.core.settings.harness(id);
    if (!def || !def.enabled) throw new HttpError(404, "Harness nicht gefunden oder nicht aktiviert.");
    if (def.kind !== "acp") throw new HttpError(400, `${def.label} ist in der Box schon vorinstalliert.`);
    return def;
  }

  async start(userId: string, id: string, action: "install" | "uninstall"): Promise<string> {
    const def = await this.def(id);
    if ([...this.running.values()].some((r) => r.userId === userId)) {
      throw new HttpError(409, "Es läuft bereits eine Installation. Bitte warte, bis sie fertig ist.");
    }
    const installId = newId("ins");
    const method = action === "install" ? "harness.install" : "harness.uninstall";
    this.running.set(installId, { userId, harness: def.id, label: def.label, action });
    try {
      const res = await this.core.boxes.callForUser(userId, method, { installId, harness: def }, 20_000, 30_000);
      if (!res.started) throw new HttpError(409, res.error ?? "Die Installation konnte nicht gestartet werden.");
    } catch (e) {
      this.running.delete(installId);
      throw e;
    }
    return installId;
  }

  private onProgress(box: BoxRef, evt: Extract<BoxEvent, { type: "install.progress" }>) {
    const { type: _type, ...progress } = evt;
    const run = this.running.get(evt.installId);
    // After a core restart the map is empty; the box ref still tells whose box it is.
    const userId = run?.userId ?? box.userId;
    this.core.hub.publish(userId, { type: "harness.install", ...progress });
    if (evt.state === "installing") return;
    this.running.delete(evt.installId);
    const label = run?.label ?? evt.harness;
    if (evt.state === "installed") {
      this.core.hub.publish(userId, { type: "toast", level: "success", text: `${label} ist installiert${evt.version ? ` (v${evt.version})` : ""}.` });
    } else if (evt.state === "failed") {
      log.warn(`install of ${evt.harness} failed for ${userId}: ${evt.error ?? "?"}`);
      this.core.hub.publish(userId, { type: "toast", level: "error", text: `${label}: ${evt.error ?? "Installation fehlgeschlagen."}` });
    }
    void this.core.harness.refresh(userId).catch(() => {});
  }
}
