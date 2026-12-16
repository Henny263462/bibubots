import type { BoxEvent, HarnessAuthState, HarnessDef, ModelInfo } from "@bibubots/shared";
import type { BoxRef } from "../box/manager.js";
import type { Core } from "../core.js";
import { newId } from "../ids.js";
import { HttpError, logger } from "../util.js";

const log = logger("harness");

interface LoginSession {
  loginId: string;
  userId: string;
  harness: string;
  boxId: string;
  startedAt: number;
}

/** Relays harness auth (status, models, PTY login) to the user's box. Login input is never logged or stored. */
export class HarnessService {
  private states = new Map<string, HarnessAuthState[]>();
  private logins = new Map<string, LoginSession>();
  private models = new Map<string, { at: number; models: ModelInfo[] }>();

  constructor(private core: Core) {}

  cached(userId: string): HarnessAuthState[] {
    return this.states.get(userId) ?? [];
  }

  private unknown(harnesses: HarnessDef[], detail: string): HarnessAuthState[] {
    return harnesses.map((h) => ({ harness: h.id, status: "unknown", detail }));
  }

  async status(userId: string): Promise<{ harnesses: HarnessDef[]; auth: HarnessAuthState[] }> {
    const harnesses = await this.core.settings.enabledHarnesses();
    const box = await this.core.boxes.boxRow(userId, null);
    if (!this.core.boxes.isOnline(box.id)) {
      void this.core.boxes.ensureOnline(box, 0).catch(() => {});
      return { harnesses, auth: this.states.get(userId) ?? this.unknown(harnesses, "Box ist offline.") };
    }
    try {
      const res = await this.core.boxes.call(box.id, "harness.status", { harnesses }, 20_000);
      this.states.set(userId, res.states);
      return { harnesses, auth: res.states };
    } catch (e) {
      log.warn(`harness.status failed for ${userId}`, e);
      return { harnesses, auth: this.states.get(userId) ?? this.unknown(harnesses, "Status nicht verfügbar.") };
    }
  }

  async refresh(userId: string) {
    const { auth } = await this.status(userId);
    this.core.hub.publish(userId, { type: "harness.auth", states: auth });
  }

  private async def(id: string): Promise<HarnessDef> {
    const def = await this.core.settings.harness(id);
    if (!def || !def.enabled) throw new HttpError(404, "Harness nicht gefunden oder nicht aktiviert.");
    return def;
  }

  async listModels(userId: string, id: string): Promise<ModelInfo[]> {
    const def = await this.def(id);
    const key = `${userId}:${id}`;
    const hit = this.models.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.models;
    const res = await this.core.boxes.callForUser(userId, "harness.models", { harness: def }, 30_000, 10_000);
    this.models.set(key, { at: Date.now(), models: res.models });
    return res.models;
  }

  cachedModels(userId: string, id: string): ModelInfo[] {
    return this.models.get(`${userId}:${id}`)?.models ?? [];
  }

  async login(userId: string, id: string): Promise<string> {
    const def = await this.def(id);
    const box = await this.core.boxes.boxRow(userId, null);
    await this.core.boxes.ensureOnline(box, 30_000);
    const loginId = newId("lgn");
    this.logins.set(loginId, { loginId, userId, harness: def.id, boxId: box.id, startedAt: Date.now() });
    const res = await this.core.boxes.call(box.id, "harness.login.start", { loginId, harness: def });
    if (!res.started) {
      this.logins.delete(loginId);
      throw new HttpError(502, "Die Anmeldung konnte nicht gestartet werden.");
    }
    return loginId;
  }

  private session(userId: string, loginId: string): LoginSession {
    const s = this.logins.get(loginId);
    if (!s || s.userId !== userId) throw new HttpError(404, "Anmeldung nicht gefunden.");
    return s;
  }

  /** Raw text to the PTY stdin. Never logged, never stored. */
  async input(userId: string, loginId: string, text: string) {
    const s = this.session(userId, loginId);
    await this.core.boxes.call(s.boxId, "harness.login.input", { loginId, text });
  }

  async cancel(userId: string, loginId: string) {
    const s = this.session(userId, loginId);
    this.logins.delete(loginId);
    await this.core.boxes.call(s.boxId, "harness.login.cancel", { loginId }).catch(() => {});
  }

  async logout(userId: string, id: string) {
    const def = await this.def(id);
    await this.core.boxes.callForUser(userId, "harness.logout", { harness: def }, 30_000, 10_000);
    void this.refresh(userId).catch(() => {});
  }

  onLoginEvent(box: BoxRef, evt: Extract<BoxEvent, { type: "login.prompt" | "login.done" }>) {
    const s = this.logins.get(evt.loginId);
    if (!s || s.boxId !== box.boxId) return;
    if (evt.type === "login.prompt") {
      this.core.hub.publish(s.userId, {
        type: "harness.login.prompt",
        loginId: s.loginId,
        harness: s.harness,
        ...(evt.url ? { url: evt.url } : {}),
        ...(evt.code ? { code: evt.code } : {}),
        text: evt.text,
        needsInput: evt.needsInput,
      });
      return;
    }
    this.logins.delete(evt.loginId);
    this.core.hub.publish(s.userId, {
      type: "harness.login.done",
      loginId: s.loginId,
      harness: s.harness,
      ok: evt.ok,
      ...(evt.detail ? { detail: evt.detail } : {}),
    });
    this.models.delete(`${s.userId}:${s.harness}`);
    void this.refresh(s.userId).catch(() => {});
  }
}
