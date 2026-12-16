import type { Decision, Risk } from "@bibubots/shared";

/**
 * Policy engine (spec §2 Freigaben, §5.3). Pure function over a rule list.
 *
 * Precedence:
 * 1. Any matching `deny` (any scope) wins.
 * 2. Otherwise the most specific scope with a match decides: bot > user > instance.
 *    Within one scope the most specific pattern wins (most literal characters); ties → `ask`.
 * 3. No rule → default by risk: read/write → allow; external/destructive/payment/privilege → ask.
 * 4. `privilege` can never become `allow` (own instructions, rights): at least `ask`.
 */

export interface RuleLike {
  userId: string | null;
  botId: string | null;
  toolPattern: string;
  decision: Decision;
}

export interface PolicyQuery {
  tool: string;
  risk: Risk;
  userId: string;
  botId: string | null;
}

export function defaultDecision(risk: Risk): Decision {
  return risk === "read" || risk === "write" ? "allow" : "ask";
}

const globCache = new Map<string, RegExp>();
export function globToRegExp(pattern: string): RegExp {
  let re = globCache.get(pattern);
  if (!re) {
    const src = pattern
      .split("")
      .map((ch) => (ch === "*" ? ".*" : ch === "?" ? "." : ch.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
      .join("");
    re = new RegExp(`^${src}$`);
    globCache.set(pattern, re);
  }
  return re;
}

export const globMatch = (pattern: string, name: string) => globToRegExp(pattern).test(name);

const specificity = (pattern: string) => pattern.replace(/[*?]/g, "").length;

type Scope = 0 | 1 | 2; // 0 instance, 1 user, 2 bot

function scopeOf(rule: RuleLike, q: PolicyQuery): Scope | null {
  if (rule.botId) return rule.botId === q.botId && (rule.userId === null || rule.userId === q.userId) ? 2 : null;
  if (rule.userId) return rule.userId === q.userId ? 1 : null;
  return 0;
}

export function evaluatePolicy(rules: RuleLike[], q: PolicyQuery): Decision {
  const matching: { rule: RuleLike; scope: Scope }[] = [];
  for (const rule of rules) {
    const scope = scopeOf(rule, q);
    if (scope === null) continue;
    if (!globMatch(rule.toolPattern, q.tool)) continue;
    matching.push({ rule, scope });
  }
  let decision: Decision;
  if (matching.some((m) => m.rule.decision === "deny")) return "deny";
  if (matching.length === 0) {
    decision = defaultDecision(q.risk);
  } else {
    const top = Math.max(...matching.map((m) => m.scope));
    const inScope = matching.filter((m) => m.scope === top);
    const best = Math.max(...inScope.map((m) => specificity(m.rule.toolPattern)));
    const candidates = inScope.filter((m) => specificity(m.rule.toolPattern) === best);
    decision = candidates.some((c) => c.rule.decision === "ask") ? "ask" : "allow";
  }
  if (q.risk === "privilege" && decision === "allow") return "ask";
  return decision;
}
