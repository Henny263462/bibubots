/** One small edit of a card, addressed by a dot path into the blocks array ("0.children.1.items.2.done"). */
export interface UiOp {
  path: string;
  value?: unknown;
  remove?: boolean;
  insert?: boolean;
}

const BLOCKED = new Set(["__proto__", "prototype", "constructor"]);

/**
 * Apply edits to a copy of the blocks (validation of the result is the caller's job).
 * Returns the new blocks or an error in German for the bot.
 */
export function applyUiOps(blocks: unknown[], ops: UiOp[]): { ok: true; blocks: unknown[] } | { ok: false; error: string } {
  const root: unknown[] = structuredClone(blocks);
  for (const [n, op] of ops.entries()) {
    const keys = op.path.split(".").filter(Boolean);
    if (!keys.length || keys.some((k) => BLOCKED.has(k))) return { ok: false, error: `ops[${n}]: ungültiger Pfad „${op.path}“.` };
    let parent: unknown = root;
    for (const k of keys.slice(0, -1)) {
      const next = Array.isArray(parent) ? parent[Number(k)] : isObj(parent) ? parent[k] : undefined;
      if (next === undefined || next === null || typeof next !== "object") return { ok: false, error: `ops[${n}]: „${op.path}“ gibt es nicht (bei „${k}“).` };
      parent = next;
    }
    const last = keys[keys.length - 1]!;
    if (Array.isArray(parent)) {
      const i = Number(last);
      if (!Number.isInteger(i) || i < 0 || i > parent.length) return { ok: false, error: `ops[${n}]: Index ${last} liegt außerhalb (Länge ${parent.length}).` };
      if (op.remove) {
        if (i >= parent.length) return { ok: false, error: `ops[${n}]: Index ${last} gibt es nicht.` };
        parent.splice(i, 1);
      } else if (op.insert || i === parent.length) {
        if (op.value === undefined) return { ok: false, error: `ops[${n}]: value fehlt.` };
        parent.splice(i, 0, op.value);
      } else {
        if (op.value === undefined) return { ok: false, error: `ops[${n}]: value fehlt.` };
        parent[i] = op.value;
      }
    } else if (isObj(parent)) {
      if (op.remove || op.value === undefined) delete parent[last];
      else parent[last] = op.value;
    } else {
      return { ok: false, error: `ops[${n}]: „${op.path}“ zeigt nicht in ein Objekt oder eine Liste.` };
    }
  }
  return { ok: true, blocks: root };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
