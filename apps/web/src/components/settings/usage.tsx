"use client";

import { useQuery } from "@tanstack/react-query";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { useState } from "react";
import { formatTokens, formatUsd } from "./format";
import { LimitCard } from "./limit-views";
import { UsageChart } from "./usage-chart";

function Table({ rows }: { rows: Array<{ key: string; label: string; sub?: string; inputTokens: number; outputTokens: number; costUsd: number }> }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="border-b border-border text-left text-muted">
            <th className="px-4 py-2 font-normal" />
            <th className="px-2 py-2 text-right font-normal">Eingabe</th>
            <th className="px-2 py-2 text-right font-normal">Ausgabe</th>
            <th className="px-4 py-2 text-right font-normal">API-Gegenwert</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="max-w-0 truncate px-4 py-2">
                {r.label}
                {r.sub ? <span className="text-muted"> · {r.sub}</span> : null}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{formatTokens(r.inputTokens)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{formatTokens(r.outputTokens)}</td>
              <td className="px-4 py-2 text-right text-muted tabular-nums">{formatUsd(r.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Shared by the settings section and the usage ring in the sidebar. */
export function usageQuery(range: "7d" | "30d") {
  return {
    queryKey: ["usage", range],
    queryFn: () => api.call("GET /api/usage", { query: { range, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin" } }),
    staleTime: 60_000,
  };
}

/** Settings section "Nutzung": subscription limits per harness, tokens per day, per bot and model. */
export function UsageSettings() {
  const [range, setRange] = useState<"7d" | "30d">("7d");
  const harnesses = useApp((s) => s.instance?.harnesses);
  const q = useQuery(usageQuery(range));
  const labelOf = (id: string) => harnesses?.find((h) => h.id === id)?.label ?? id;

  if (q.isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-border px-4 py-3.5 text-[13px] text-muted">
        <Spinner className="size-3.5" /> Nutzung wird geladen …
      </div>
    );
  }
  if (!q.data) return <p className="text-[13px] text-muted">{q.error ? errorMessage(q.error) : "Nutzung nicht verfügbar."}</p>;
  const data = q.data;
  // "Now" = when the data arrived (refetched with the query); keeps render pure.
  const now = q.dataUpdatedAt;

  return (
    <>
      {data.limits.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.limits.map((l) => (
            <LimitCard key={`${l.harness}:${l.label}`} limit={l} harnessLabel={labelOf(l.harness)} now={now} />
          ))}
        </div>
      ) : (
        <p className="px-1 text-[12.5px] text-muted">Abo-Limits erscheinen hier, sobald ein Bot mit Claude oder Codex gearbeitet hat.</p>
      )}

      <div className="rounded-2xl border border-border px-4 py-3.5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[13.5px] font-medium tabular-nums">{formatTokens(data.totals.inputTokens + data.totals.outputTokens)} Tokens</div>
            <div className="text-[12.5px] text-muted">
              {data.totals.turns} Runden · API-Gegenwert (Schätzung) {formatUsd(data.totals.costUsd)}
            </div>
          </div>
          <Segmented
            value={range}
            onChange={setRange}
            options={[
              { value: "7d", label: "7 Tage" },
              { value: "30d", label: "30 Tage" },
            ]}
          />
        </div>
        <UsageChart days={data.days} />
      </div>

      <Table rows={data.byBot.map((b) => ({ key: b.botId, label: b.name, ...b }))} />
      <Table rows={data.byModel.map((m) => ({ key: `${m.harness}:${m.model}`, label: labelOf(m.harness), sub: m.model, ...m }))} />
      <p className="px-1 text-[12px] text-muted">
        API-Gegenwert (Schätzung): was dieselben Tokens über die API kosten würden. Mit einem Abo zahlst du das nicht zusätzlich.
      </p>
    </>
  );
}
