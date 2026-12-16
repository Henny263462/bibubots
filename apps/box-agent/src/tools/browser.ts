import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright-core";
import type { ToolResult } from "@bibubots/shared";
import { errMsg, log } from "../log.js";
import { portsFor } from "../screens/screens.js";

const SNAPSHOT_MAX = 40_000;
const ACTION_TIMEOUT = 15_000;

interface DisplayBrowser {
  browser: Browser;
  /** tabKey → page. Each task gets its own tab so parallel work does not collide. */
  pages: Map<string, Page>;
}

const text = (t: string): ToolResult => ({ isError: false, content: [{ type: "text", text: t }] });
const fail = (t: string): ToolResult => ({ isError: true, content: [{ type: "text", text: t }] });

/** Browser tools over CDP against the Chromium of a display. */
export class BrowserTools {
  private browsers = new Map<number, Promise<DisplayBrowser>>();

  private async connect(display: number): Promise<DisplayBrowser> {
    let entry = this.browsers.get(display);
    if (entry) {
      const db = await entry.catch(() => null);
      if (db?.browser.isConnected()) return db;
      this.browsers.delete(display);
    }
    entry = (async () => {
      const { cdpPort } = portsFor(display);
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`, { timeout: 15_000 });
      browser.on("disconnected", () => this.browsers.delete(display));
      return { browser, pages: new Map<string, Page>() };
    })();
    this.browsers.set(display, entry);
    return entry;
  }

  private context(db: DisplayBrowser): BrowserContext {
    const ctx = db.browser.contexts()[0];
    if (!ctx) throw new Error("Kein Browser-Kontext");
    return ctx;
  }

  private async page(db: DisplayBrowser, tabKey: string, create: boolean): Promise<Page | null> {
    const existing = db.pages.get(tabKey);
    if (existing && !existing.isClosed()) return existing;
    db.pages.delete(tabKey);
    if (!create) return null;
    const ctx = this.context(db);
    // Reuse the initial blank tab once, so the screen does not fill with empty tabs.
    const claimed = new Set(db.pages.values());
    const blank = ctx.pages().find((p) => !claimed.has(p) && (p.url() === "about:blank" || p.url() === "chrome://newtab/"));
    const page = blank ?? (await ctx.newPage());
    page.setDefaultTimeout(ACTION_TIMEOUT);
    db.pages.set(tabKey, page);
    return page;
  }

  private locate(page: Page, args: Record<string, unknown>): Locator {
    if (typeof args.ref === "string" && args.ref) return page.getByRef(args.ref);
    if (typeof args.selector === "string" && args.selector) return page.locator(args.selector).first();
    throw new Error("ref oder selector angeben");
  }

  async exec(tool: string, args: Record<string, unknown>, display: number, tabKey: string): Promise<ToolResult> {
    try {
      const db = await this.connect(display);
      switch (tool) {
        case "browser_open": {
          const url = String(args.url ?? "");
          if (!/^(https?|about|file):/i.test(url)) return fail("Nur http(s)-Adressen sind erlaubt.");
          const page = (await this.page(db, tabKey, true))!;
          await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
          await page.bringToFront().catch(() => undefined);
          return text(`Geöffnet: ${await page.title()} (${page.url()})`);
        }
        case "browser_snapshot": {
          const page = await this.page(db, tabKey, false);
          if (!page) return fail("Kein Tab offen. Zuerst browser_open aufrufen.");
          const snap = await page.ariaSnapshot({ mode: "ai", timeout: ACTION_TIMEOUT });
          const head = `Seite: ${await page.title()}\nURL: ${page.url()}\n\n`;
          return text(head + (snap.length > SNAPSHOT_MAX ? `${snap.slice(0, SNAPSHOT_MAX)}\n… (gekürzt)` : snap));
        }
        case "browser_click": {
          const page = await this.page(db, tabKey, false);
          if (!page) return fail("Kein Tab offen.");
          await this.locate(page, args).click({ timeout: ACTION_TIMEOUT });
          await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => undefined);
          return text(`Geklickt. Seite: ${await page.title()} (${page.url()})`);
        }
        case "browser_type": {
          const page = await this.page(db, tabKey, false);
          if (!page) return fail("Kein Tab offen.");
          const loc = this.locate(page, args);
          const value = String(args.text ?? "");
          try {
            await loc.fill(value, { timeout: ACTION_TIMEOUT });
          } catch {
            await loc.click({ timeout: ACTION_TIMEOUT });
            await loc.pressSequentially(value, { delay: 15 });
          }
          if (args.submit) await loc.press("Enter");
          return text(args.submit ? "Eingegeben und abgeschickt." : "Eingegeben.");
        }
        case "browser_press": {
          const page = await this.page(db, tabKey, false);
          if (!page) return fail("Kein Tab offen.");
          await page.keyboard.press(String(args.key ?? "Enter"));
          return text(`Taste ${String(args.key)} gedrückt.`);
        }
        case "browser_screenshot": {
          const page = await this.page(db, tabKey, false);
          if (!page) return fail("Kein Tab offen.");
          const buf = await page.screenshot({ type: "png", fullPage: !!args.fullPage, timeout: 30_000 });
          return { isError: false, content: [{ type: "image", data: buf.toString("base64"), mimeType: "image/png" }] };
        }
        case "browser_tabs": {
          const ctx = this.context(db);
          const pages = ctx.pages();
          if (typeof args.switch === "number") {
            const target = pages[args.switch];
            if (!target) return fail(`Kein Tab mit Index ${args.switch}.`);
            db.pages.set(tabKey, target);
            await target.bringToFront().catch(() => undefined);
          }
          const mine = db.pages.get(tabKey);
          const lines = await Promise.all(
            pages.map(async (p, i) => `${i}${p === mine ? " (dein Tab)" : ""}: ${await p.title().catch(() => "")} – ${p.url()}`),
          );
          return text(lines.join("\n") || "Keine Tabs.");
        }
        default:
          return fail(`Unbekanntes Browser-Werkzeug ${tool}`);
      }
    } catch (e) {
      log.info("browser tool failed", { tool, display, error: errMsg(e) });
      return fail(`Fehler: ${errMsg(e)}`);
    }
  }

  async closeDisplay(display: number): Promise<void> {
    const entry = this.browsers.get(display);
    this.browsers.delete(display);
    const db = await entry?.catch(() => null);
    // Disconnect only; the Chromium process belongs to the screen.
    await db?.browser.close().catch(() => undefined);
  }
}
