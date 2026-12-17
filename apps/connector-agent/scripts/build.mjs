// Bundles the connector-agent (hono, MCP SDK, zod) into one self-contained dist/main.js.
// It has no native dependencies, so dist/ needs no node_modules.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const outDir = path.join(root, "dist");

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, "src/main.ts")],
  outfile: path.join(outDir, "main.js"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: "linked",
  legalComments: "none",
  // Bundled CJS dependencies may call require(); give ESM output a real one.
  banner: { js: "import { createRequire as __bibuCreateRequire } from 'node:module'; const require = __bibuCreateRequire(import.meta.url);" },
  logLevel: "info",
});

const own = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
await writeFile(
  path.join(outDir, "package.json"),
  `${JSON.stringify({ name: "bibubots-connector-agent", version: own.version, private: true, type: "module", main: "main.js" }, null, 2)}\n`,
);
console.log("connector-agent bundle written to", outDir);
