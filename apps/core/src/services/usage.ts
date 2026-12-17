import type { UsageReport } from "@bibubots/shared";
import { eq, sql } from "drizzle-orm";
import type { Core } from "../core.js";
import { bots } from "../db/schema.js";

type Num = string | number | null;
const num = (v: Num) => Number(v ?? 0) || 0;

/** Labels that describe the context window, not a subscription limit. */
const CONTEXT_LABELS = ["Kontext"];

/** Pure (tested): local dates (YYYY-MM-DD) of the last `days` days ending today in `tz`. */
export function dayRange(days: number, tz: string, now = new Date()): string[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(fmt.format(new Date(now.getTime() - i * 86_400_000)));
  return [...new Set(out)];
}

/** Pure (tested): `Europe/Berlin` if the zone is unknown to the runtime. */
export function safeTimeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "Europe/Berlin";
  }
}

/** Token usage, API-equivalent cost and the newest subscription limits per harness (from the `usage` table). */
export class UsageService {
  constructor(private core: Core) {}

  async report(userId: string, range: "7d" | "30d", tzRaw: string): Promise<UsageReport> {
    const tz = safeTimeZone(tzRaw);
    const days = range === "30d" ? 30 : 7;
    const dates = dayRange(days, tz);
    // Start of the first local day (generous: one extra day, filtered by local date below).
    // Raw SQL params must be strings: a Date would reach Postgres as Date#toString() (unparseable).
    const from = new Date(Date.now() - (days + 1) * 86_400_000).toISOString();
    const limitsFrom = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const rows = this.core.database.rows.bind(this.core.database);

    const daily = await rows<{ day: string; i: Num; o: Num; c: Num; n: Num }>(sql`
      select to_char(created_at at time zone ${tz}, 'YYYY-MM-DD') as day,
        sum(coalesce(input_tokens, 0)) as i, sum(coalesce(output_tokens, 0)) as o, sum(coalesce(cost_usd, 0)) as c,
        count(*) filter (where input_tokens is not null or output_tokens is not null) as n
      from usage where user_id = ${userId} and created_at >= ${from}::timestamptz
      group by 1`);
    const inRange = new Set(dates);
    const byDay = new Map(daily.filter((d) => inRange.has(d.day)).map((d) => [d.day, d]));
    const firstDay = dates[0]!;

    const perBot = await rows<{ bot_id: string | null; i: Num; o: Num; c: Num }>(sql`
      select bot_id, sum(coalesce(input_tokens, 0)) as i, sum(coalesce(output_tokens, 0)) as o, sum(coalesce(cost_usd, 0)) as c
      from usage where user_id = ${userId} and created_at >= ${from}::timestamptz
        and to_char(created_at at time zone ${tz}, 'YYYY-MM-DD') >= ${firstDay}
      group by bot_id`);
    const perModel = await rows<{ harness: string | null; model: string | null; i: Num; o: Num; c: Num }>(sql`
      select harness, model, sum(coalesce(input_tokens, 0)) as i, sum(coalesce(output_tokens, 0)) as o, sum(coalesce(cost_usd, 0)) as c
      from usage where user_id = ${userId} and created_at >= ${from}::timestamptz
        and to_char(created_at at time zone ${tz}, 'YYYY-MM-DD') >= ${firstDay}
      group by harness, model`);
    // Newest value per harness + limit label (limits rows have no tokens; look back 30 days).
    const limits = await rows<{ harness: string; label: string; used: Num; resets_at: string | null; at: Date | string }>(sql`
      select distinct on (u.harness, l->>'label') u.harness, l->>'label' as label, (l->>'usedPercent')::float8 as used,
        l->>'resetsAt' as resets_at, u.created_at as at
      from usage u cross join lateral jsonb_array_elements(case when jsonb_typeof(u.limits) = 'array' then u.limits else '[]'::jsonb end) l
      where u.user_id = ${userId} and u.harness is not null and u.created_at >= ${limitsFrom}::timestamptz
      order by u.harness, l->>'label', u.created_at desc`);

    const names = new Map(
      (await this.core.db.select({ id: bots.id, name: bots.name }).from(bots).where(eq(bots.userId, userId))).map((b) => [b.id, b.name]),
    );
    const daysOut = dates.map((date) => {
      const d = byDay.get(date);
      return { date, inputTokens: num(d?.i ?? 0), outputTokens: num(d?.o ?? 0), costUsd: num(d?.c ?? 0) };
    });
    const totals = daysOut.reduce(
      (t, d) => ({ inputTokens: t.inputTokens + d.inputTokens, outputTokens: t.outputTokens + d.outputTokens, costUsd: t.costUsd + d.costUsd }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    );
    const turns = [...byDay.values()].reduce((n, d) => n + num(d.n), 0);
    const sortDesc = <T extends { inputTokens: number; outputTokens: number }>(a: T[]) =>
      a.filter((x) => x.inputTokens + x.outputTokens > 0 || ("costUsd" in x && (x as { costUsd: number }).costUsd > 0)).sort((x, y) => y.inputTokens + y.outputTokens - (x.inputTokens + x.outputTokens));

    return {
      range,
      from: firstDay,
      to: dates[dates.length - 1]!,
      limits: limits
        .filter((l) => !CONTEXT_LABELS.includes(l.label))
        .map((l) => ({
          harness: l.harness,
          label: l.label,
          usedPercent: num(l.used),
          ...(l.resets_at ? { resetsAt: l.resets_at } : {}),
          at: new Date(l.at).toISOString(),
        })),
      totals: { ...totals, turns },
      days: daysOut,
      byBot: sortDesc(
        perBot.map((b) => ({
          botId: b.bot_id ?? "",
          name: (b.bot_id && names.get(b.bot_id)) || "Gelöschter Bot",
          inputTokens: num(b.i),
          outputTokens: num(b.o),
          costUsd: num(b.c),
        })),
      ),
      byModel: sortDesc(
        perModel.map((m) => ({ harness: m.harness ?? "?", model: m.model ?? "default", inputTokens: num(m.i), outputTokens: num(m.o), costUsd: num(m.c) })),
      ),
    };
  }
}
