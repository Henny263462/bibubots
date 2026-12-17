import path from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { errMsg, log } from "./log.js";

/**
 * Connector agent: runs the stdio MCP servers of one person in a separate container and exposes
 * them to core over HTTP (core is their only MCP client; credentials never reach a box).
 */
const token = process.env.CONNECTOR_TOKEN ?? "";
if (!token) {
  log.error("CONNECTOR_TOKEN is not set");
  process.exit(1);
}
// Children get a minimal environment of their own; drop the token from ours as well.
delete process.env.CONNECTOR_TOKEN;

const port = Number(process.env.PORT || 7070);
const dataDir = path.resolve(process.env.DATA_DIR || "/data");
const { app, shutdown } = createApp({ token, dataDir });

const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST || "0.0.0.0" }, (info) => {
  log.info("connector-agent listening", { port: info.port, dataDir });
});

let stopping = false;
async function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info("stopping", { signal });
  try {
    await shutdown();
  } catch (e) {
    log.warn("shutdown failed", { error: errMsg(e) });
  }
  server.close();
  process.exit(0);
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
