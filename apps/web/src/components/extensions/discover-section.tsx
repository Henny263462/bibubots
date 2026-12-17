"use client";

import type { CatalogEntry, ExtensionKind } from "@bibubots/shared";
import { FolderGit2, Plus, Search, SearchX, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { EmptyState, LoadingState } from "@/components/panels/panel-ui";
import { cn } from "@/lib/utils";
import { CustomMcpDialog, GithubDialog } from "./add-dialogs";
import { CatalogCard, CatalogRow } from "./catalog-card";
import { useCatalog, useCurated, useDebounced } from "./ext-queries";
import { useExtUi } from "./ext-store";
import { SectionHead } from "./section-ui";
import { useInstall } from "./use-install";

type Filter = ExtensionKind | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Alle" },
  { value: "mcp", label: "MCP" },
  { value: "skill", label: "Skills" },
  { value: "plugin", label: "Plugins" },
];

export function FilterChips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="radiogroup" className="no-scrollbar flex gap-1.5 overflow-x-auto">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 shrink-0 rounded-full border px-3.5 text-[13px] font-medium transition-colors duration-[120ms] ease-out",
              active ? "border-transparent bg-accent text-accent-fg" : "border-border text-muted hover:bg-hover hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function DiscoverSection() {
  // A suggestion may prefill the search once.
  const [query, setQuery] = useState(() => {
    const q = useExtUi.getState().discoverQuery;
    if (q) useExtUi.setState({ discoverQuery: "" });
    return q;
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [customOpen, setCustomOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const q = useDebounced(query.trim());
  const curated = useCurated();
  const results = useCatalog(q, filter);
  const { busy, run } = useInstall();

  const installEntry = (e: CatalogEntry) => void run(e.id, { catalogId: e.id }, e.kind === "mcp" ? e.mcp?.auth : null);
  const recommended = (curated.data ?? []).filter((e) => filter === "all" || e.kind === filter);
  const shownIds = new Set(q ? [] : recommended.map((e) => e.id));
  const list = (results.data ?? []).filter((e) => !shownIds.has(e.id));
  const searching = results.isFetching && q !== "";

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery("");
                }
              }}
              placeholder="MCP-Server, Skills und Plugins suchen"
              aria-label="Erweiterungen suchen"
              className="h-10 w-full rounded-xl bg-surface pr-9 pl-9 text-[14px] placeholder:text-muted"
            />
            {searching ? (
              <Spinner className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" />
            ) : query ? (
              <button onClick={() => setQuery("")} aria-label="Suche leeren" className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-muted hover:text-fg">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setCustomOpen(true)} className="flex-1 sm:flex-none">
              <Plus className="size-4" /> Eigener Server
            </Button>
            <Button variant="outline" onClick={() => setGithubOpen(true)} className="flex-1 sm:flex-none">
              <FolderGit2 className="size-4" /> Von GitHub
            </Button>
          </div>
        </div>
        <FilterChips value={filter} onChange={setFilter} options={FILTERS} />
      </div>

      {!q && (curated.isLoading || recommended.length > 0) ? (
        <section>
          <SectionHead title="Empfohlen" hint="Von uns geprüft, mit sinnvollen Freigaben voreingestellt." />
          {curated.isLoading ? (
            <LoadingState />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {recommended.map((e) => (
                <CatalogCard key={e.id} entry={e} busy={busy === e.id} onInstall={() => installEntry(e)} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section>
        <SectionHead title={q ? "Ergebnisse" : "Weitere"} hint={q ? undefined : "Aus der MCP Registry, Skill-Sammlungen und Plugin-Marktplätzen."} />
        {results.isLoading ? (
          <LoadingState />
        ) : results.isError ? (
          <EmptyState icon={<SearchX />} text="Die Suche hat gerade nicht geklappt. Versuch es gleich noch einmal." />
        ) : list.length === 0 ? (
          <EmptyState icon={<SearchX />} text={q ? `Nichts gefunden für „${q}“.` : "Noch nichts im Katalog."} />
        ) : (
          <div className="-mx-3 space-y-0.5">
            {list.map((e) => (
              <CatalogRow key={e.id} entry={e} busy={busy === e.id} onInstall={() => installEntry(e)} />
            ))}
          </div>
        )}
      </section>

      <CustomMcpDialog open={customOpen} onOpenChange={setCustomOpen} />
      <GithubDialog open={githubOpen} onOpenChange={setGithubOpen} />
    </div>
  );
}
