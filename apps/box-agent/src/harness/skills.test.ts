import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { joinInstructions, renderAgentsMd, renderSkill, skillDirName, writeSkills, AGENTS_MD_MARKER } from "./skills.js";

describe("skills", () => {
  let dir = "";
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("normalizes names", () => {
    expect(skillDirName("Mail Triage!")).toBe("mail-triage");
    expect(skillDirName("--")).toBe("skill");
  });

  it("renders frontmatter and strips existing frontmatter", () => {
    const md = renderSkill({ name: "mail-triage", description: 'Sort "mails"\nfast', body: "---\nname: old\n---\n# Steps\n1. a" });
    expect(md).toBe('---\nname: mail-triage\ndescription: "Sort \\"mails\\" fast"\n---\n\n# Steps\n1. a\n');
  });

  it("writes both skill roots and prunes only managed folders", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "bibu-skills-"));
    await writeSkills(dir, [
      { name: "a", description: "A", body: "x", files: {} },
      { name: "b", description: "B", body: "y", files: {} },
    ]);
    await mkdir(path.join(dir, ".claude", "skills", "user-made"), { recursive: true });
    await writeFile(path.join(dir, ".claude", "skills", "user-made", "SKILL.md"), "mine");
    await writeSkills(dir, [{ name: "a", description: "A2", body: "x2", files: {} }], { prune: true });
    expect((await readdir(path.join(dir, ".claude", "skills"))).sort()).toEqual(["a", "user-made"]);
    expect((await readdir(path.join(dir, ".agents", "skills"))).sort()).toEqual(["a"]);
    expect(await readFile(path.join(dir, ".agents", "skills", "a", "SKILL.md"), "utf8")).toContain("description: \"A2\"");
  });

  it("renders AGENTS.md and joined instructions", () => {
    expect(renderAgentsMd("Du bist Bibu.", "Letzte Nachrichten")).toBe(`${AGENTS_MD_MARKER}\n\nDu bist Bibu.\n\n## Kontext\n\nLetzte Nachrichten\n`);
    expect(joinInstructions("A")).toBe("A");
    expect(joinInstructions("A", "B")).toContain("# Kontext");
  });
});
