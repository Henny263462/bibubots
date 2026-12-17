import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** Better Auth lives in core under /api/auth (same origin via gateway / dev rewrite). */
export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
  basePath: "/api/auth",
  plugins: [passkeyClient()],
});

/** Passkeys need WebAuthn in a secure context (HTTPS or localhost). */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential === "function";
}

// NotAllowedError (dialog closed, timeout) arrives as the generic passthrough code.
const CANCELLED = new Set(["AUTH_CANCELLED", "REGISTRATION_CANCELLED", "ERROR_CEREMONY_ABORTED", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"]);

/** German text for a passkey error; null when the person just cancelled the browser dialog. */
export function passkeyError(error: { code?: string; message?: string; status?: number }): string | null {
  const code = error.code ?? "";
  if (CANCELLED.has(code)) return null;
  switch (code) {
    case "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED":
    case "PREVIOUSLY_REGISTERED":
      return "Dieser Passkey ist schon gespeichert.";
    case "SESSION_NOT_FRESH":
      return "Bitte melde dich kurz neu an und füge den Passkey dann hinzu.";
    case "PASSKEY_NOT_FOUND":
    case "AUTHENTICATION_FAILED":
      return "Dieser Passkey ist hier nicht (mehr) bekannt.";
    case "ORIGIN_NOT_CONFIGURED":
      return "Passkeys sind auf diesem Server nicht eingerichtet (Adresse prüfen).";
    default:
      return error.status === 429 ? "Zu viele Versuche. Bitte kurz warten." : "Das hat mit dem Passkey nicht geklappt.";
  }
}
