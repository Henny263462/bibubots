import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SkillFile } from "@bibubots/shared";

/** Marker file so `skills.sync` only removes skill folders BibuBots created. */
const MARKER = ".bibu-managed";

/** Skill folder names must be [a-z0-9-]{1,64}. */
export function skillDirName(name: string): string {
  const n = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return n || "skill";
}

/** YAML-safe scalar: JSON strings are valid YAML double-quoted scalars. */
function yamlString(s: string): string {
  return JSON.stringify(s.replace(/\r?\n/g, " ").trim());
}

/** Render a SKILL.md with frontmatter (name, description). */
export function renderSkill(skill: SkillFile): string {
  const name = skillDirName(skill.name);
  const body = skill.body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trimStart();
  return `---\nname: ${name}\ndescription: ${yamlString(skill.description)}\n---\n\n${body}${body.endsWith("\n") ? "" : "\n"}`;
}

const SKILL_ROOTS = [path.join(".claude", "skills"), path.join(".agents", "skills")];

/**
 * Write skills into `<cwd>/.claude/skills/<name>/SKILL.md` and `<cwd>/.agents/skills/<name>/SKILL.md`.
 * With `prune`, managed skill folders not in the list are removed (user-made folders stay).
 */
export async function writeSkills(cwd: string, skills: SkillFile[], opts: { prune?: boolean } = {}): Promise<void> {
  const wanted = new Set(skills.map((s) => skillDirName(s.name)));
  for (const root of SKILL_ROOTS) {
    const base = path.join(cwd, root);
    await mkdir(base, { recursive: true });
    for (const skill of skills) {
      const dir = path.join(base, skillDirName(skill.name));
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "SKILL.md"), renderSkill(skill), "utf8");
      for (const [rel, text] of Object.entries(skill.files ?? {})) {
        const target = path.resolve(dir, rel);
        // Only plain relative paths inside the skill folder.
        if (!target.startsWith(path.resolve(dir) + path.sep) || rel === "SKILL.md") continue;
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text, "utf8");
      }
      await writeFile(path.join(dir, MARKER), "", "utf8");
    }
    if (!opts.prune) continue;
    for (const entry of await readdir(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || wanted.has(entry.name)) continue;
      const managed = await stat(path.join(base, entry.name, MARKER)).then(
        () => true,
        () => false,
      );
      if (managed) await rm(path.join(base, entry.name), { recursive: true, force: true });
    }
  }
}

/** Marker line so we can tell our generated AGENTS.md from a user-written one. */
export const AGENTS_MD_MARKER = "<!-- bibubots:generated -->";

export function renderAgentsMd(systemPrompt: string, contextPack?: string): string {
  const parts = [AGENTS_MD_MARKER, systemPrompt.trim()];
  if (contextPack?.trim()) parts.push("## Kontext", contextPack.trim());
  return `${parts.join("\n\n")}\n`;
}

export function joinInstructions(systemPrompt: string, contextPack?: string): string {
  return contextPack?.trim() ? `${systemPrompt.trim()}\n\n# Kontext\n\n${contextPack.trim()}` : systemPrompt.trim();
}
