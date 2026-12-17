import { DEFAULT_HARNESSES, HarnessDef, InstanceSettings, UserSettings } from "@bibubots/shared";
import { eq } from "drizzle-orm";
import type { Core } from "../core.js";
import { instanceSettings, userSettings } from "../db/schema.js";

const INSTANCE_KEY = "instance";

export function defaultInstanceSettings(): InstanceSettings {
  return InstanceSettings.parse({ harnesses: DEFAULT_HARNESSES.map((h) => HarnessDef.parse(h)) });
}

/**
 * Parse harness definitions; fields missing in the raw value that have a built-in default
 * (e.g. `supportsSteer` added after the value was stored) come from DEFAULT_HARNESSES by id.
 */
export function normalizeHarnesses(raw: unknown): HarnessDef[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: HarnessDef[] = [];
  for (const item of list) {
    const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const builtin = DEFAULT_HARNESSES.find((h) => h.id === obj.id) as Record<string, unknown> | undefined;
    const merged: Record<string, unknown> = { ...obj };
    if (builtin) for (const [k, v] of Object.entries(builtin)) if (merged[k] === undefined) merged[k] = v;
    const parsed = HarnessDef.safeParse(merged);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Instance settings (key/value JSON) and per-user settings. */
export class SettingsService {
  private cache: InstanceSettings | null = null;

  constructor(private core: Core) {}

  async instance(): Promise<InstanceSettings> {
    if (this.cache) return this.cache;
    const [row] = await this.core.db.select().from(instanceSettings).where(eq(instanceSettings.key, INSTANCE_KEY));
    let value: InstanceSettings;
    let changed = false;
    if (!row) {
      value = defaultInstanceSettings();
      changed = true;
    } else {
      const raw = (row.value ?? {}) as Record<string, unknown>;
      const parsed = InstanceSettings.safeParse(raw);
      value = parsed.success ? { ...parsed.data, harnesses: normalizeHarnesses(raw.harnesses) } : defaultInstanceSettings();
      // Add built-in harnesses that are missing (e.g. after an upgrade).
      for (const h of DEFAULT_HARNESSES) {
        if (!value.harnesses.some((x) => x.id === h.id)) {
          value.harnesses.push(HarnessDef.parse(h));
          changed = true;
        }
      }
    }
    // Seed from env while the stored value is empty.
    const { firecrawlMode, firecrawlUrl, firecrawlApiKey } = this.core.config;
    const rawFirecrawl = ((row?.value ?? {}) as { firecrawl?: { mode?: string } }).firecrawl;
    const fc = { ...value.firecrawl };
    if (firecrawlMode && !rawFirecrawl?.mode) fc.mode = firecrawlMode;
    if (firecrawlUrl && !fc.url) fc.url = firecrawlUrl;
    if (firecrawlApiKey && !fc.apiKey) fc.apiKey = firecrawlApiKey;
    if (fc.mode !== value.firecrawl.mode || fc.url !== value.firecrawl.url || fc.apiKey !== value.firecrawl.apiKey) {
      value = { ...value, firecrawl: fc };
      changed = true;
    }
    if (changed) {
      await this.core.db
        .insert(instanceSettings)
        .values({ key: INSTANCE_KEY, value })
        .onConflictDoUpdate({ target: instanceSettings.key, set: { value, updatedAt: new Date() } });
    }
    this.cache = value;
    return value;
  }

  async updateInstance(patch: Partial<InstanceSettings>): Promise<InstanceSettings> {
    const current = await this.instance();
    const next = InstanceSettings.parse({ ...current, ...patch });
    await this.core.db
      .insert(instanceSettings)
      .values({ key: INSTANCE_KEY, value: next })
      .onConflictDoUpdate({ target: instanceSettings.key, set: { value: next, updatedAt: new Date() } });
    this.cache = next;
    return next;
  }

  /** Arbitrary internal key (e.g. VAPID keys). */
  async getKey<T>(key: string): Promise<T | null> {
    const [row] = await this.core.db.select().from(instanceSettings).where(eq(instanceSettings.key, key));
    return (row?.value as T | undefined) ?? null;
  }

  async setKey(key: string, value: unknown): Promise<void> {
    await this.core.db
      .insert(instanceSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: instanceSettings.key, set: { value, updatedAt: new Date() } });
  }

  async harness(id: string): Promise<HarnessDef | undefined> {
    return (await this.instance()).harnesses.find((h) => h.id === id);
  }

  async enabledHarnesses(): Promise<HarnessDef[]> {
    return (await this.instance()).harnesses.filter((h) => h.enabled);
  }

  /** Client view: the Firecrawl key and the Google client secret are never returned, only "set" or "". */
  redact(s: InstanceSettings): InstanceSettings {
    return {
      ...s,
      firecrawl: { ...s.firecrawl, apiKey: s.firecrawl.apiKey ? "set" : "" },
      google: { ...s.google, clientSecret: s.google.clientSecret ? "set" : "" },
    };
  }

  async user(userId: string): Promise<UserSettings> {
    const [row] = await this.core.db.select().from(userSettings).where(eq(userSettings.userId, userId));
    const parsed = UserSettings.safeParse(row?.value ?? {});
    return parsed.success ? parsed.data : UserSettings.parse({});
  }

  async updateUser(userId: string, patch: Partial<UserSettings>): Promise<UserSettings> {
    const current = await this.user(userId);
    const next = UserSettings.parse({
      ...current,
      ...patch,
      notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
    });
    await this.core.db
      .insert(userSettings)
      .values({ userId, value: next })
      .onConflictDoUpdate({ target: userSettings.userId, set: { value: next, updatedAt: new Date() } });
    return next;
  }

  /** True if the instance or the user kill switch is on. */
  async killed(userId: string): Promise<boolean> {
    if ((await this.instance()).killSwitch) return true;
    return (await this.user(userId)).killSwitch;
  }
}
