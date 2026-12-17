import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, bearer } from "better-auth/plugins";
import { count } from "drizzle-orm";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { authSchema, users } from "./db/schema.js";
import { newId, type IdPrefix } from "./ids.js";

const MODEL_PREFIX: Record<string, IdPrefix> = {
  user: "usr",
  users: "usr",
  session: "ses",
  sessions: "ses",
  account: "acc",
  accounts: "acc",
  verification: "ver",
  verifications: "ver",
  passkey: "pky",
  passkeys: "pky",
};

/** WebAuthn relying party: the public app host; every http(s) origin the app is served from may use passkeys. */
export function passkeyConfig(config: Pick<Config, "appUrl" | "authBaseUrl" | "trustedOrigins">) {
  const origins = new Set<string>();
  for (const u of [config.appUrl, config.authBaseUrl, ...config.trustedOrigins]) {
    try {
      const url = new URL(u);
      if (url.protocol === "https:" || url.protocol === "http:") origins.add(url.origin);
    } catch {
      // not a URL (e.g. app schemes)
    }
  }
  return { rpID: new URL(config.appUrl).hostname, rpName: "BibuBots", origin: [...origins] };
}

/**
 * Better Auth: email + password, passkeys (WebAuthn), admin plugin (roles admin|user), bearer plugin
 * (mobile/desktop read `set-auth-token`). Sign-up is only open while there are no users; the first user becomes admin.
 */
export function createAuth(config: Config, db: Db, hooks: { onUserCreated?: (userId: string) => Promise<void> } = {}) {
  const userCount = async () => {
    const [row] = await db.select({ n: count() }).from(users);
    return Number(row?.n ?? 0);
  };
  return betterAuth({
    appName: "BibuBots",
    baseURL: config.authBaseUrl,
    basePath: "/api/auth",
    secret: config.authSecret,
    trustedOrigins: [...config.trustedOrigins, "bibubots://", "exp://"],
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema, usePlural: true }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, autoSignIn: true },
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    telemetry: { enabled: false },
    advanced: {
      database: {
        generateId: ({ model }) => newId(MODEL_PREFIX[model] ?? "usr"),
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const n = await userCount();
            const path = (ctx as { path?: string } | null)?.path ?? "";
            if (n > 0 && path.startsWith("/sign-up")) {
              throw new APIError("FORBIDDEN", { message: "Die Registrierung ist geschlossen. Bitte den Admin um einen Zugang." });
            }
            return { data: { ...user, role: n === 0 ? "admin" : ((user as { role?: string }).role ?? "user") } };
          },
          after: async (user) => {
            await hooks.onUserCreated?.(user.id);
          },
        },
      },
    },
    plugins: [admin({ defaultRole: "user", adminRoles: ["admin"] }), bearer(), passkey(passkeyConfig(config))],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
}
