// Bundles the box-agent (incl. @bibubots/shared, zod, ulid, ACP SDK) into dist/main.js.
// Packages with native code, platform binaries or runtime assets stay external; dist/package.json
// pins them to the versions installed in the workspace so `npm install` in dist/ reproduces them.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const outDir = path.join(root, "dist");
const require = createRequire(path.join(root, "package.json"));

const EXTERNAL = ["node-pty", "playwright-core", "@anthropic-ai/claude-agent-sdk", "ws"];

/** Version of an installed package (walks node_modules upwards; ignores "exports" restrictions). */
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
  // Bundled CJS dependencies may call require(); give ESM output a real one.
  banner: { js: "import { createRequire as __bibuCreateRequire } from 'node:module'; const require = __bibuCreateRequire(import.meta.url);" },
  logLevel: "info",
});

const own = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const dependencies = {};
for (const name of EXTERNAL) dependencies[name] = await installedVersion(name);

await writeFile(
  path.join(outDir, "package.json"),
  `${JSON.stringify({ name: "bibubots-box-agent", version: own.version, private: true, type: "module", main: "main.js", dependencies }, null, 2)}\n`,
);
console.log("box-agent bundle written to", outDir, dependencies);
