// Bundles proton-mcp (MCP SDK, zod) into dist/main.js with a node shebang. node-pty (native, only
// needed by `proton-mcp login`) stays external; dist/package.json pins it to the installed version,
// so `npm install` in dist/ (or a global install of dist/) reproduces it.
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const outDir = path.join(root, "dist");
const require = createRequire(path.join(root, "package.json"));

const EXTERNAL = ["node-pty"];

async function installedVersion(name) {
  for (const dir of require.resolve.paths(name) ?? []) {
    try {
      return JSON.parse(await readFile(path.join(dir, name, "package.json"), "utf8")).version;
    } catch {
      // try the next node_modules folder
    }
  }
  throw new Error(`package ${name} is not installed`);
}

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
  external: EXTERNAL,
  legalComments: "none",
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __bibuCreateRequire } from 'node:module'; const require = __bibuCreateRequire(import.meta.url);",
  },
  logLevel: "info",
});
await chmod(path.join(outDir, "main.js"), 0o755);

const own = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const dependencies = {};
for (const name of EXTERNAL) dependencies[name] = await installedVersion(name);
await writeFile(
  path.join(outDir, "package.json"),
  `${JSON.stringify(
    { name: "proton-mcp", version: own.version, license: "MIT", type: "module", main: "main.js", bin: { "proton-mcp": "main.js" }, dependencies },
    null,
    2,
  )}\n`,
);
console.log("proton-mcp bundle written to", outDir, dependencies);
