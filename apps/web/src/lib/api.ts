import { ApiError, createApiClient } from "@bibubots/api-client";

/** Same-origin REST client (cookies). In dev, next.config rewrites /api/* to core. */
export const api = createApiClient({ baseUrl: "" });
export { ApiError };

/** Base ws(s) origin for core: NEXT_PUBLIC_WS_URL in dev, same origin in prod. */
function wsOrigin(): string {
  const env = process.env.NEXT_PUBLIC_WS_URL;
  if (env) {
    const u = new URL(env);
    return `${u.protocol}//${u.host}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}`;
}

export function wsUrl(): string {
  const env = process.env.NEXT_PUBLIC_WS_URL;
  if (env) return env;
  return `${wsOrigin()}/api/ws`;
}

/** WebSocket URL for a screen's noVNC proxy (Screen.vncPath, e.g. /api/screens/:id/vnc). */
export function vncUrl(vncPath: string): string {
  // In dev the WebSocket goes straight to core (Next rewrites don't proxy upgrades),
  // so reuse the origin of NEXT_PUBLIC_WS_URL when it is set.
  const env = process.env.NEXT_PUBLIC_WS_URL;
  const origin = env ? new URL(env).origin : wsOrigin();
  return `${origin}${vncPath.startsWith("/") ? vncPath : `/${vncPath}`}`;
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;
