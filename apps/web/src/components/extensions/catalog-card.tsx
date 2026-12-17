"use client";

import type { CatalogEntry } from "@bibubots/shared";
import { Check, Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ExtIcon, KindBadge, VerifiedBadge } from "./ext-icon";

function InstallButton({ entry, busy, onInstall }: { entry: CatalogEntry; busy: boolean; onInstall: () => void }) {
  if (entry.installed) {
    return (
      <Button size="sm" variant="ghost" disabled className="disabled:opacity-70">
        <Check className="size-3.5" /> Installiert
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" loading={busy} onClick={onInstall}>
      {busy ? null : <Download className="size-3.5" />} Installieren
    </Button>
  );
}

function Meta({ entry }: { entry: CatalogEntry }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {entry.verified ? <VerifiedBadge /> : null}
      <KindBadge kind={entry.kind} />
      {entry.source === "registry" ? <span className="text-[11.5px] text-muted">MCP Registry</span> : null}
      {entry.source === "github" ? <span className="text-[11.5px] text-muted">GitHub</span> : null}
    </div>
  );
}

/** Recommended entry: a card with logo, text and the install button. */
export function CatalogCard({ entry, busy, onInstall }: { entry: CatalogEntry; busy: boolean; onInstall: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-bg p-4 transition-colors duration-[120ms] hover:border-[color-mix(in_srgb,var(--fg)_22%,var(--border))]">
      <div className="flex items-start gap-3">
        <ExtIcon icon={entry.icon} name={entry.name} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">{entry.name}</div>
          {entry.publisher ? <div className="truncate text-[12px] text-muted">{entry.publisher}</div> : null}
        </div>
      </div>
      <p className="line-clamp-2 min-h-[2.6em] text-[13px] leading-snug text-muted">{entry.description}</p>
      <div className="mt-auto flex items-center justify-between gap-2">
        <Meta entry={entry} />
        <InstallButton entry={entry} busy={busy} onInstall={onInstall} />
      </div>
    </div>
  );
}

/** Search result: compact row. */
export function CatalogRow({ entry, busy, onInstall, className }: { entry: CatalogEntry; busy: boolean; onInstall: () => void; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors duration-[120ms] hover:bg-hover", className)}>
      <ExtIcon icon={entry.icon} name={entry.name} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13.5px] font-medium">{entry.name}</span>
          {entry.homepage ? (
            <a href={entry.homepage} target="_blank" rel="noreferrer noopener" className="shrink-0 text-muted hover:text-fg" aria-label="Webseite öffnen">
              <ExternalLink className="size-3.5" />
            </a>
          ) : null}
        </div>
        <p className="line-clamp-1 text-[12.5px] text-muted">
          {entry.publisher ? `${entry.publisher} · ` : ""}
          {entry.description}
        </p>
        <div className="mt-1.5">
          <Meta entry={entry} />
        </div>
      </div>
      <InstallButton entry={entry} busy={busy} onInstall={onInstall} />
    </div>
  );
}
