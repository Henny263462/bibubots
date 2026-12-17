"use client";

import type { Extension } from "@bibubots/shared";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { putExtension } from "./ext-queries";
import { useExtUi } from "./ext-store";

/**
 * Account connection flow (POST /api/extensions/:id/accounts → ConnectStart):
 * - redirect: OAuth in a centered popup; the callback page posts {type:"bibubots:oauth"} back
 * - login:    interactive login form (LoginState) in the ConnectHost
 * - done:     nothing left to do
 * API-key servers ask for the key first. Secrets only go to the request body, never into state.
 */

const POPUP_NAME = "bibubots-oauth";

/**
 * Opens the OAuth popup. Call it synchronously inside the click handler (before any await),
 * otherwise browsers block it; the URL is set once the server answers.
 */
export function openOAuthPopup(): Window | null {
  const w = 520;
  const h = 680;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
  const popup = window.open("about:blank", POPUP_NAME, `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  if (popup) {
    try {
      popup.document.title = "Anmelden …";
      popup.document.body.style.cssText = "font:14px system-ui;display:grid;place-items:center;height:100vh;margin:0;color:#6b6b6b";
      popup.document.body.textContent = "Anmeldung wird geöffnet …";
    } catch {
      /* cross-origin already – ignore */
    }
  }
  return popup;
}

/** Whether connecting this server would open the OAuth popup (pre-open it in the click handler). */
export const usesPopup = (e: { config?: { auth: string }; auth?: string }) => (e.config?.auth ?? e.auth) === "oauth";

let watchTimer: ReturnType<typeof setInterval> | null = null;

/** Refetch once the popup closes (also when the person closes it without finishing). */
function watchPopup(popup: Window, qc: QueryClient) {
  if (watchTimer) clearInterval(watchTimer);
  watchTimer = setInterval(() => {
    if (!popup.closed) return;
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
    useExtUi.setState({ oauthPending: null });
    void qc.invalidateQueries({ queryKey: ["extensions"] });
  }, 600);
}

export async function startConnect(qc: QueryClient, ext: Extension, opts: { apiKey?: string; popup?: Window | null; accountId?: string } = {}): Promise<void> {
  if (ext.config.auth === "apiKey" && !opts.apiKey) {
    opts.popup?.close();
    useExtUi.setState({ apiKeyFor: ext });
    return;
  }
  let popup = opts.popup ?? null;
  if (!popup && ext.config.auth === "oauth") popup = openOAuthPopup();
  try {
    const res = await api.call("POST /api/extensions/:id/accounts", {
      params: { id: ext.id },
      body: { ...(opts.apiKey ? { apiKey: opts.apiKey } : {}), ...(opts.accountId ? { accountId: opts.accountId } : {}) },
    });
    if (res.kind === "redirect") {
      if (popup && !popup.closed) {
        popup.location.href = res.url;
        popup.focus();
        useExtUi.setState({ oauthPending: ext.id });
        watchPopup(popup, qc);
      } else {
        useExtUi.setState({ blockedRedirect: { url: res.url, extension: ext } });
      }
      return;
    }
    popup?.close();
    if (res.kind === "login") {
      useExtUi.setState({ login: { loginId: res.loginId, extension: ext } });
      return;
    }
    putExtension(qc, res.extension);
    void qc.invalidateQueries({ queryKey: ["extensions"] });
    toast.success(`${res.extension.name} ist verbunden.`);
  } catch (err) {
    popup?.close();
    toast.error(errorMessage(err));
  }
}

/** Message from the OAuth callback page. Only same-origin messages count. */
export function oauthMessage(ev: MessageEvent): { ok: boolean; error?: string } | null {
  if (ev.origin !== window.location.origin) return null;
  const d = ev.data as unknown;
  if (!d || typeof d !== "object" || (d as { type?: unknown }).type !== "bibubots:oauth") return null;
  const { ok, error } = d as { ok?: unknown; error?: unknown };
  return { ok: ok === true, error: typeof error === "string" ? error : undefined };
}
