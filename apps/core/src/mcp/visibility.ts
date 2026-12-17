import { TOOLS, type ToolDef } from "@bibubots/shared";

/** Tools only the main session may use (tasks have depth 1, do not chat and do not decide about screens). */
const MAIN_ONLY = new Set(["send_message", "send_ui", "update_ui", "task_start", "task_options", "screen_assign", "screen_queue", "screen_open_extra"]);

export interface VisibilityOpts {
  mode: "native" | "meta";
  isTask: boolean;
}

/** All non-meta tools a bot may call. Every bot has every tool group. */
export function callableTools(opts: { isTask: boolean }): ToolDef[] {
  return (TOOLS as readonly ToolDef[]).filter((t) => t.group !== "meta" && !(opts.isTask && MAIN_ONLY.has(t.name)));
}

/**
 * Tools announced in tools/list.
 * native: every callable tool plus tools_search/tools_call. Harnesses cache tools/list per session, so
 *   tools of extensions connected later are only reachable through the meta tools.
 * meta: only alwaysLoad tools + tools_search + tools_call.
 */
export function visibleTools(opts: VisibilityOpts): ToolDef[] {
  const callable = callableTools(opts);
  const meta = (TOOLS as readonly ToolDef[]).filter((t) => t.group === "meta");
  if (opts.mode === "native") return [...callable, ...meta];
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
