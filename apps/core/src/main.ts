import { serve } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { Core } from "./core.js";
import { logger } from "./util.js";

const log = logger("main");

async function main() {
  const config = loadConfig();
  const core = await Core.create(config);
  await core.start();
  const app = createApp(core);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
  const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0", websocket: { server: wss } }, (info) => {
    log.info(`BibuBots core ${config.version} listening on :${info.port}`);
  });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal} received, shutting down`);
    server.close();
    await core.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  log.error("startup failed", e);
  process.exit(1);
});
