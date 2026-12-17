import { ALWAYS_ON_GROUPS, TOOLS, type ToolDef, type ToolGroup } from "@bibubots/shared";

/** Tools only the main session may use (tasks have depth 1, do not chat and do not decide about screens). */
const MAIN_ONLY = new Set(["send_message", "task_start", "task_options", "screen_assign", "screen_queue", "screen_open_extra"]);

export interface VisibilityOpts {
  mode: "native" | "meta";
  isTask: boolean;
}

/** All non-meta tools a bot may call: ALWAYS_ON_GROUPS + its own tool groups. */
export function callableTools(groups: readonly ToolGroup[], opts: { isTask: boolean }): ToolDef[] {
  const set = new Set<ToolGroup>([...ALWAYS_ON_GROUPS, ...groups]);
  return (TOOLS as readonly ToolDef[]).filter((t) => t.group !== "meta" && set.has(t.group as ToolGroup) && !(opts.isTask && MAIN_ONLY.has(t.name)));
}

/**
 * Tools announced in tools/list.
 * native: every callable tool (harness has its own tool search; alwaysLoad ones carry _meta).
 * meta: only alwaysLoad tools + tools_search + tools_call.
 */
export function visibleTools(groups: readonly ToolGroup[], opts: VisibilityOpts): ToolDef[] {
  const callable = callableTools(groups, opts);
  if (opts.mode === "native") return callable;
  const meta = (TOOLS as readonly ToolDef[]).filter((t) => t.group === "meta");
  return [...callable.filter((t) => t.alwaysLoad), ...meta];
}

const tokenize = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);

/** Keyword scoring over name (3), group (2) and description (1); prefix matches count half. */
export function searchTools<T extends { name: string; description: string; group: string }>(tools: T[], query: string, limit: number): T[] {
  const terms = tokenize(query);
  if (terms.length === 0) return tools.slice(0, limit);
  const scored = tools.map((t) => {
    const name = tokenize(t.name.replace(/_/g, " "));
    const desc = tokenize(t.description);
    let score = 0;
    for (const term of terms) {
      if (t.name === term) score += 5;
      if (name.includes(term)) score += 3;
      else if (name.some((n) => n.startsWith(term) || term.startsWith(n))) score += 1.5;
      if (t.group === term) score += 2;
      if (desc.includes(term)) score += 1;
      else if (desc.some((d) => d.startsWith(term))) score += 0.5;
    }
    return { t, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.t);
}
