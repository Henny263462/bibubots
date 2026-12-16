import { createAuthClient } from "better-auth/react";

/** Better Auth lives in core under /api/auth (same origin via gateway / dev rewrite). */
export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
  basePath: "/api/auth",
});
