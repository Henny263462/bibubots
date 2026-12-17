import type { CatalogEntry, ExtensionKind } from "@bibubots/shared";
import { logger } from "../../util.js";
import { CURATED, SKILL_SOURCES } from "./curated.js";
import { listSkills } from "./github.js";
import { searchRegistry } from "./registry.js";

const log = logger("catalog");

const norm = (s: string) => s.toLowerCase();
const matches = (e: CatalogEntry, q: string) => !q || norm(`${e.name} ${e.description} ${e.publisher} ${e.tags.join(" ")}`).includes(norm(q));

/** Skills from the listed GitHub sources (frontmatter only). */
async function githubSkills(): Promise<CatalogEntry[]> {
  const out: CatalogEntry[] = [];
  for (const src of SKILL_SOURCES) {
    try {
      const repo = { owner: src.owner, name: src.name, path: src.path, ref: "HEAD" };
      for (const s of await listSkills(repo)) {
        out.push({
          id: `github:${src.owner}/${src.name}/${s.dir}`,
          kind: "skill",
          source: "github",
          name: s.name,
          description: s.description,
          publisher: src.publisher,
          icon: null,
          homepage: `https://github.com/${src.owner}/${src.name}/tree/HEAD/${s.dir}`,
          verified: true,
          tags: [],
          repo: { owner: src.owner, name: src.name, path: s.dir, ref: "HEAD" },
          installed: false,
        });
      }
    } catch (e) {
      log.warn(`skill source ${src.owner}/${src.name} failed: ${String(e)}`);
    }
  }
  return out;
}

/**
 * Search: curated first, then GitHub skills, then the MCP Registry (only with a query).
 * `installed` is filled by the caller.
 */
export async function searchCatalog(o: { q?: string; kind?: ExtensionKind; source: "all" | "curated" | "registry" | "github" }): Promise<CatalogEntry[]> {
  const q = (o.q ?? "").trim();
  const want = (src: string) => o.source === "all" || o.source === src;
  const out: CatalogEntry[] = [];
  if (want("curated")) out.push(...CURATED.filter((e) => matches(e, q)));
  if (want("github") && (!o.kind || o.kind === "skill")) out.push(...(await githubSkills()).filter((e) => matches(e, q)));
  if (want("registry") && q.length >= 2 && (!o.kind || o.kind === "mcp")) out.push(...(await searchRegistry(q)));
  return o.kind ? out.filter((e) => e.kind === o.kind) : out;
}
