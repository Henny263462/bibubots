import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

export interface Database {
  db: Db;
  kind: "postgres" | "pglite";
  migrate(): Promise<void>;
  /** Run raw SQL and return rows (normalizes postgres.js and PGlite result shapes). */
  rows<T = Record<string, unknown>>(query: SQL): Promise<T[]>;
  close(): Promise<void>;
}

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../drizzle", import.meta.url));

/**
 * `postgres://…` / `postgresql://…` → postgres.js; `pglite://memory` or `pglite://<dir>` → PGlite.
 */
export async function openDatabase(url: string): Promise<Database> {
  if (url.startsWith("pglite://")) {
    const target = url.slice("pglite://".length);
    let client: PGlite;
    if (target === "memory" || target === "") {
      client = new PGlite();
    } else {
      const dir = path.resolve(target);
      fs.mkdirSync(dir, { recursive: true });
      client = new PGlite(dir);
    }
    await client.waitReady;
    const db = drizzlePglite({ client, schema });
    return {
      db: db as unknown as Db,
      kind: "pglite",
      migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_DIR }),
      async rows<T>(query: SQL) {
        const res = (await db.execute(query)) as unknown as { rows: T[] };
        return res.rows;
      },
      close: () => client.close(),
    };
  }
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const client = postgres(url, { max: 10, onnotice: () => {} });
    const db = drizzlePg({ client: client as never, schema });
    return {
      db: db as unknown as Db,
      kind: "postgres",
      migrate: () => migratePg(db, { migrationsFolder: MIGRATIONS_DIR }),
      async rows<T>(query: SQL) {
        const res = (await db.execute(query)) as unknown as T[];
        return Array.from(res);
      },
      close: () => client.end({ timeout: 5 }),
    };
  }
  throw new Error(`Unsupported DATABASE_URL: ${url} (expected postgres://… or pglite://…)`);
}

export { schema };
