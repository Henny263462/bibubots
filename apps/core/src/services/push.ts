import type { PushPayload } from "@bibubots/shared";
import { eq } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import type { Core } from "../core.js";
import { pushSubscriptions } from "../db/schema.js";
import { newId } from "../ids.js";
import { errorMessage, logger, truncate } from "../util.js";
import type { ApprovalRow, TaskRow } from "./serialize.js";

const log = logger("push");

export interface PushOptions {
  /** High priority delivery (approvals, urgent bot notifications). */
  urgent?: boolean;
  /** Ignore the user's per-category notification switches (explicit notify_user by a bot). */
  force?: boolean;
}

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

const EXPO_URL = "https://exp.host/--/api/v2/push/send";

/** Web Push (VAPID) and Expo push. Respects the user's notification settings. */
export class PushService {
  private vapid: VapidKeys | null = null;
  /** Test hook: sent payloads. */
  sent: { userId: string; payload: PushPayload; opts: PushOptions }[] = [];

  constructor(private core: Core) {}

  async vapidKeys(): Promise<VapidKeys> {
    if (this.vapid) return this.vapid;
    let keys = await this.core.settings.getKey<VapidKeys>("vapid");
    if (!keys?.publicKey || !keys.privateKey) {
      const { vapidPublicKey, vapidPrivateKey } = this.core.config;
      if (vapidPublicKey && vapidPrivateKey) {
        keys = { publicKey: vapidPublicKey, privateKey: vapidPrivateKey };
        log.info("using VAPID keys from env");
      } else {
        keys = generateVAPIDKeys();
        log.info("generated VAPID keys");
      }
      await this.core.settings.setKey("vapid", keys);
    }
    this.vapid = keys;
    return keys;
  }

  async subscribe(
    userId: string,
    sub: { kind: "expo"; token: string } | { kind: "web"; endpoint: string; keys: { p256dh: string; auth: string } },
  ) {
    const existing = await this.core.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    if (sub.kind === "expo") {
      if (existing.some((e) => e.kind === "expo" && e.token === sub.token)) return;
      await this.core.db.insert(pushSubscriptions).values({ id: newId("psh"), userId, kind: "expo", token: sub.token });
    } else {
      const dup = existing.find((e) => e.kind === "web" && e.endpoint === sub.endpoint);
      if (dup) {
        await this.core.db.update(pushSubscriptions).set({ keys: sub.keys }).where(eq(pushSubscriptions.id, dup.id));
        return;
      }
      await this.core.db.insert(pushSubscriptions).values({ id: newId("psh"), userId, kind: "web", endpoint: sub.endpoint, keys: sub.keys });
    }
  }

  private vapidSubject(): string {
    const { vapidSubject, appUrl } = this.core.config;
    if (vapidSubject) return vapidSubject;
    return appUrl.startsWith("https") ? appUrl : "mailto:admin@bibubots.local";
  }

  async send(userId: string, payload: PushPayload, opts: PushOptions = {}) {
    if (!opts.force) {
      const n = (await this.core.settings.user(userId)).notifications;
      if (payload.category === "approval" && !n.approvals) return;
      if ((payload.category === "task" || payload.category === "routine") && !n.taskDone) return;
      if (payload.category === "message" && !n.botMessages) return;
    }
    const urgent = opts.urgent || payload.category === "approval";
    this.sent.push({ userId, payload, opts });
    const subs = await this.core.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    if (subs.length === 0) return;
    const expo = subs.filter((s) => s.kind === "expo" && s.token);
    const web = subs.filter((s) => s.kind === "web" && s.endpoint);
    if (web.length) {
      const vapid = await this.vapidKeys();
      const body = JSON.stringify(payload satisfies PushPayload);
      await Promise.all(
        web.map(async (s) => {
          try {
            await sendNotification({ endpoint: s.endpoint!, keys: s.keys as { p256dh: string; auth: string } }, body, {
              vapidDetails: { subject: this.vapidSubject(), ...vapid },
              TTL: 24 * 3600,
              urgency: urgent ? "high" : "normal",
            });
          } catch (e) {
            const status = (e as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) await this.core.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
            else log.warn(`web push failed: ${errorMessage(e)}`);
          }
        }),
      );
    }
    if (expo.length) {
      try {
        const res = await fetch(EXPO_URL, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(
            expo.map((s) => ({
              to: s.token,
              title: payload.title,
              body: payload.body,
              data: { ...payload.data, category: payload.category },
              categoryId: payload.category,
              channelId: payload.category,
              sound: "default",
              priority: urgent ? "high" : "default",
            })),
          ),
        });
        const json = (await res.json().catch(() => null)) as { data?: { status: string; details?: { error?: string } }[] } | null;
        const results = json?.data ?? [];
        for (let i = 0; i < results.length; i++) {
          if (results[i]?.details?.error === "DeviceNotRegistered") {
            await this.core.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, expo[i]!.id));
          }
        }
      } catch (e) {
        log.warn(`expo push failed: ${errorMessage(e)}`);
      }
    }
  }

  async approval(a: ApprovalRow) {
    const bot = await this.core.bots.byId(a.botId);
    await this.send(a.userId, {
      title: `${bot?.name ?? "Bot"} braucht eine Freigabe`,
      body: truncate(a.summary, 180),
      category: "approval",
      data: { approvalId: a.id, botId: a.botId, ...(a.conversationId ? { conversationId: a.conversationId } : {}) },
    });
  }

  async taskDone(t: TaskRow) {
    const bot = await this.core.bots.byId(t.botId);
    await this.send(t.userId, {
      title: `${bot?.name ?? "Bot"}: Auftrag fertig`,
      body: truncate(t.title, 180),
      category: "task",
      data: { taskId: t.id, conversationId: t.conversationId, botId: t.botId },
    });
  }

  async botMessage(userId: string, botName: string, text: string, conversationId: string) {
    await this.send(userId, { title: botName, body: truncate(text, 180), category: "message", data: { conversationId } });
  }
}
