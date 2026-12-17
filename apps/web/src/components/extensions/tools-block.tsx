"use client";

import type { Extension, ToolPolicy } from "@bibubots/shared";
import { Search, Wrench } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { RISK_LABEL } from "@/lib/labels";
import { SectionHead } from "./section-ui";
import { usePatchExtension } from "./use-patch-extension";

const POLICY_OPTIONS: { value: ToolPolicy; label: string }[] = [
  { value: "allow", label: "Erlaubt" },
  { value: "ask", label: "Fragen" },
  { value: "off", label: "Aus" },
];

/** Tools of a server with a 3-way gate each: run freely, ask first, hidden from bots. */
export function ToolsBlock({ ext }: { ext: Extension }) {
  const patch = usePatchExtension();
  const [filter, setFilter] = useState("");
  const f = filter.trim().toLowerCase();
  const tools = f ? ext.tools.filter((t) => `${t.name} ${t.title ?? ""} ${t.description}`.toLowerCase().includes(f)) : ext.tools;

  const setPolicy = (name: string, policy: ToolPolicy) => {
    const toolPolicies = Object.fromEntries(ext.tools.map((t) => [t.name, t.name === name ? policy : t.policy]));
    void patch(ext, { toolPolicies }, { tools: ext.tools.map((t) => (t.name === name ? { ...t, policy } : t)) });
  };

  return (
    <section>
      <SectionHead
        title="Werkzeuge"
        hint="Erlaubt läuft ohne Rückfrage, Fragen zeigt dir vorher eine Freigabe, Aus versteckt das Werkzeug vor deinen Bots."
      />
      {ext.tools.length > 8 ? (
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Werkzeuge filtern"
            aria-label="Werkzeuge filtern"
            className="h-9 w-full rounded-xl bg-surface pr-3 pl-9 text-[13.5px] placeholder:text-muted"
          />
        </div>
      ) : null}
      {ext.tools.length === 0 ? (
        <p className="flex items-center gap-2.5 rounded-2xl bg-surface px-4 py-3 text-[13px] text-muted">
          <Wrench className="size-4 shrink-0" />
          {ext.status === "needs_auth" ? "Die Werkzeuge erscheinen, sobald ein Konto verbunden ist." : "Keine Werkzeuge gefunden. „Neu laden“ fragt den Server erneut."}
        </p>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
          {tools.map((t) => (
            <div key={t.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-[200px] flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{t.title || t.name}</span>
                  {t.risk !== "read" ? <Badge tone={t.risk === "write" ? "neutral" : "warning"}>{RISK_LABEL[t.risk]}</Badge> : null}
                </div>
                {t.description ? <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-muted">{t.description}</p> : null}
                {t.title ? <p className="mt-0.5 truncate font-mono text-[11px] text-muted/80">{t.name}</p> : null}
              </div>
              <Segmented value={t.policy} onChange={(p) => setPolicy(t.name, p)} options={POLICY_OPTIONS} className="shrink-0" />
            </div>
          ))}
          {tools.length === 0 ? <p className="px-4 py-3 text-[13px] text-muted">Kein Werkzeug passt zu „{filter}“.</p> : null}
        </div>
      )}
    </section>
  );
}
