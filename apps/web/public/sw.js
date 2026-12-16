/* BibuBots service worker: Web Push with approval actions. */
/*
 * Payload = PushPayload from @bibubots/shared (api.ts):
 *   { title: string, body: string, category: "approval" | "message" | "task" | "routine",
 *     data: { botId?, conversationId?, approvalId?, taskId? } }
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function parsePayload(event) {
  try {
    const p = event.data ? event.data.json() : null;
    if (p && typeof p === "object") {
      return {
        title: typeof p.title === "string" && p.title ? p.title : "BibuBots",
        body: typeof p.body === "string" ? p.body : "",
        category: p.category,
        data: p.data && typeof p.data === "object" ? p.data : {},
      };
    }
  } catch {
    /* not JSON */
  }
  return { title: "BibuBots", body: event.data ? event.data.text() : "", category: "message", data: {} };
}

function targetUrl(payload) {
  const { conversationId } = payload.data;
  if (conversationId) return `/c/${encodeURIComponent(conversationId)}`;
  if (payload.category === "approval") return "/approvals";
  return "/";
}

self.addEventListener("push", (event) => {
  const payload = parsePayload(event);
  const { approvalId, conversationId } = payload.data;
  const isApproval = payload.category === "approval" && !!approvalId;
  const tag = approvalId ? `approval-${approvalId}` : conversationId ? `conv-${conversationId}` : undefined;

  const options = {
    body: payload.body,
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag,
    renotify: isApproval,
    requireInteraction: isApproval,
    data: { url: targetUrl(payload), approvalId: isApproval ? approvalId : null },
    actions: isApproval
      ? [
          { action: "allow", title: "Erlauben" },
          { action: "deny", title: "Ablehnen" },
        ]
      : [],
  };

  event.waitUntil(
    (async () => {
      // Skip non-approval notifications while a focused window already shows the app.
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (!isApproval && wins.some((w) => w.focused && w.visibilityState === "visible")) return;
      await self.registration.showNotification(payload.title, options);
    })(),
  );
});

async function answer(approvalId, ans) {
  const res = await fetch(`/api/approvals/${encodeURIComponent(approvalId)}/answer`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ answer: ans }),
  });
  return res.ok;
}

async function focusOrOpen(url) {
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
  if (win) {
    await win.focus();
    // The app routes client-side (keeps its live state); see providers.tsx.
    win.postMessage({ type: "bibu:navigate", url });
    return;
  }
  await self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const { url, approvalId } = n.data || {};
  n.close();
  if (approvalId && (event.action === "allow" || event.action === "deny")) {
    event.waitUntil(
      (async () => {
        const ok = await answer(approvalId, event.action === "allow" ? "allow_once" : "deny").catch(() => false);
        if (!ok) {
          await self.registration.showNotification("Antwort nicht gesendet", {
            body: "Öffne BibuBots, um die Freigabe zu beantworten.",
            icon: "/icon.svg",
            data: { url: url || "/approvals" },
          });
        }
      })(),
    );
    return;
  }
  event.waitUntil(focusOrOpen(url || "/"));
});
