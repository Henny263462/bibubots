import { HttpError } from "../../util.js";

/**
 * GitHub access for skills and plugins (public repos, unauthenticated, cached).
 * One tree call per repo+ref, file contents from raw.githubusercontent.com (no API rate limit).
 */

export interface RepoRef {
  owner: string;
  name: string;
  path: string;
  ref: string;
}

const MAX_FILE = 200_000;
const MAX_FILES = 60;
const TEXT_EXT = /\.(md|txt|json|ya?ml|toml|py|js|mjs|cjs|ts|sh|bash|html|css|csv|xml|sql|ini|cfg)$/i;

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** "owner/repo", "owner/repo/path", "https://github.com/owner/repo/tree/ref/path", optional "@ref". */
export function parseRepo(input: string): RepoRef {
  let s = input.trim().replace(/\.git$/, "");
  let ref = "HEAD";
  const at = s.lastIndexOf("@");
  if (at > 0 && !s.slice(at).includes("/")) {
    ref = s.slice(at + 1);
    s = s.slice(0, at);
  }
  const url = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?/.exec(s);
  if (url) return { owner: url[1]!, name: url[2]!, ref: url[3] ?? ref, path: (url[4] ?? "").replace(/\/?SKILL\.md$/i, "").replace(/\/$/, "") };
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2 || !/^[\w.-]+$/.test(parts[0]!) || !/^[\w.-]+$/.test(parts[1]!)) {
    throw new HttpError(400, "Bitte als „owner/repo“, „owner/repo/pfad“ oder GitHub-Link angeben.");
  }
  return { owner: parts[0]!, name: parts[1]!, path: parts.slice(2).join("/").replace(/\/?SKILL\.md$/i, ""), ref };
}

export const originOf = (r: RepoRef) => `github:${r.owner}/${r.name}${r.path ? `/${r.path}` : ""}@${r.ref}`;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "bibubots" }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) throw new HttpError(404, "Auf GitHub nicht gefunden.");
  if (res.status === 403 || res.status === 429) throw new HttpError(503, "GitHub-Limit erreicht, bitte später erneut versuchen.");
  if (!res.ok) throw new HttpError(502, `GitHub antwortet mit ${res.status}.`);
  return (await res.json()) as T;
}

/** All file paths of a repo at ref (recursive tree). */
export function repoTree(r: Pick<RepoRef, "owner" | "name" | "ref">): Promise<{ path: string; size: number }[]> {
  return cached(`tree:${r.owner}/${r.name}@${r.ref}`, 10 * 60_000, async () => {
    const t = await getJson<{ tree: { path: string; type: string; size?: number }[]; truncated?: boolean }>(
      `https://api.github.com/repos/${r.owner}/${r.name}/git/trees/${encodeURIComponent(r.ref)}?recursive=1`,
    );
    return t.tree.filter((e) => e.type === "blob").map((e) => ({ path: e.path, size: e.size ?? 0 }));
  });
}

export async function rawFile(r: Pick<RepoRef, "owner" | "name" | "ref">, path: string): Promise<string> {
  return cached(`raw:${r.owner}/${r.name}@${r.ref}:${path}`, 10 * 60_000, async () => {
    const res = await fetch(`https://raw.githubusercontent.com/${r.owner}/${r.name}/${encodeURIComponent(r.ref)}/${path.split("/").map(encodeURIComponent).join("/")}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new HttpError(502, `Datei ${path} konnte nicht geladen werden (${res.status}).`);
    return res.text();
  });
}

/** Split SKILL.md frontmatter (name, description) from the body. */
export function parseSkillMd(text: string): { name: string | null; description: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { name: null, description: "", body: text };
  const field = (k: string) => {
    const line = new RegExp(`^${k}:\\s*(.*)$`, "m").exec(m[1]!)?.[1]?.trim() ?? "";
    return line.replace(/^["']|["']$/g, "");
  };
  return { name: field("name") || null, description: field("description"), body: text.slice(m[0].length) };
}

export const skillName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "skill";

export interface FetchedSkill {
  name: string;
  description: string;
  body: string;
  files: Record<string, string>;
  source: string;
}

/** Load one skill directory (SKILL.md + small text files next to it). */
export async function fetchSkill(r: RepoRef, dir: string): Promise<FetchedSkill> {
  const tree = await repoTree(r);
  const prefix = dir ? `${dir}/` : "";
  const md = tree.find((f) => f.path === `${prefix}SKILL.md`);
  if (!md) throw new HttpError(404, `Kein SKILL.md in ${dir || "/"}.`);
  const parsed = parseSkillMd(await rawFile(r, md.path));
  const files: Record<string, string> = {};
  const extra = tree.filter((f) => f.path.startsWith(prefix) && f.path !== md.path && TEXT_EXT.test(f.path) && f.size <= MAX_FILE).slice(0, MAX_FILES);
  for (const f of extra) files[f.path.slice(prefix.length)] = await rawFile(r, f.path);
  const fallback = dir.split("/").pop() || r.name;
  return {
    name: skillName(parsed.name ?? fallback),
    description: (parsed.description || `Skill aus ${r.owner}/${r.name}`).slice(0, 1024),
    body: parsed.body,
    files,
    source: originOf({ ...r, path: dir }),
  };
}

/** Skill directories (containing SKILL.md) below `base`. */
export async function skillDirs(r: RepoRef, base: string): Promise<string[]> {
  const tree = await repoTree(r);
  const prefix = base ? `${base.replace(/\/$/, "")}/` : "";
  return tree
    .filter((f) => f.path.startsWith(prefix) && /(^|\/)SKILL\.md$/.test(f.path))
    .map((f) => f.path.replace(/\/?SKILL\.md$/, ""))
    .filter((d) => d.split("/").length - (prefix ? prefix.split("/").length - 1 : 0) <= 2);
}

/** Short descriptions for a skill listing (frontmatter only; cached for 6 h). */
export async function listSkills(r: RepoRef): Promise<{ dir: string; name: string; description: string }[]> {
  return cached(`list:${originOf(r)}`, 6 * 3600_000, async () => {
    const dirs = await skillDirs(r, r.path);
    const out = [];
    for (const dir of dirs.slice(0, 60)) {
      const p = parseSkillMd(await rawFile(r, `${dir}/SKILL.md`).catch(() => ""));
      out.push({ dir, name: skillName(p.name ?? dir.split("/").pop() ?? dir), description: p.description });
    }
    return out;
  });
}
