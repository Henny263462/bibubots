"use client";

import * as shared from "@bibubots/shared";
import type { ExtensionKind, ExtensionStatus } from "@bibubots/shared";
import { BadgeCheck } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Logo = { svg: string; mono: boolean };
/** Extension logos may be added to logos.ts later (EXTENSION_LOGOS); harness logos cover the rest. */
const EXTRA_LOGOS = (shared as unknown as { EXTENSION_LOGOS?: Record<string, Logo> }).EXTENSION_LOGOS ?? {};
const logoFor = (key: string): Logo | null => EXTRA_LOGOS[key] ?? shared.HARNESS_LOGOS[key] ?? null;

function prepareSvg(svg: string, mono: boolean, suffix: string) {
  let out = svg;
  for (const m of svg.matchAll(/id="([^"]+)"/g)) {
    const id = m[1]!;
    out = out.split(`id="${id}"`).join(`id="${id}-${suffix}"`).split(`#${id})`).join(`#${id}-${suffix})`);
  }
  if (mono && !/^<svg[^>]*\sfill=/.test(out)) out = out.replace("<svg", '<svg fill="currentColor"');
  return out;
}

/** Icon of an extension: bundled logo key, https image, or a letter tile. */
export function ExtIcon({ icon, name, size = 40, className }: { icon: string | null; name: string; size?: number; className?: string }) {
  const suffix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const logo = icon && !icon.startsWith("https://") ? logoFor(icon) : null;
  const html = useMemo(() => (logo ? prepareSvg(logo.svg, logo.mono, suffix) : null), [logo, suffix]);
  const [broken, setBroken] = useState(false);
  const tile = cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] border border-border bg-bg", className);
  const style = { width: size, height: size };

  if (html) {
    return (
      <span aria-hidden className={tile} style={style}>
        {/* Static svg markup bundled in @bibubots/shared, never user input. */}
        <span className="inline-flex size-[62%] [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: html }} />
      </span>
    );
  }
  if (icon?.startsWith("https://") && !broken) {
    return (
      <span aria-hidden className={tile} style={style}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote catalog icons, any host */}
        <img src={icon} alt="" className="size-[70%] object-contain" onError={() => setBroken(true)} referrerPolicy="no-referrer" />
      </span>
    );
  }
  return (
    <span aria-hidden className={cn(tile, "bg-surface-2 font-semibold text-muted uppercase")} style={{ ...style, fontSize: Math.round(size * 0.42) }}>
      {name.trim().slice(0, 1) || "?"}
    </span>
  );
}

export const KIND_LABEL: Record<ExtensionKind, string> = { mcp: "MCP", skill: "Skill", plugin: "Plugin" };

export function KindBadge({ kind }: { kind: ExtensionKind }) {
  return <Badge>{KIND_LABEL[kind]}</Badge>;
}

export function VerifiedBadge() {
  return (
    <Badge tone="solid">
      <BadgeCheck /> Verifiziert
    </Badge>
  );
}

export const STATUS_LABEL: Record<ExtensionStatus, string> = {
  ok: "Verbunden",
  needs_auth: "Anmeldung nötig",
  error: "Fehler",
  disabled: "Aus",
};

const STATUS_TONE = { ok: "success", needs_auth: "warning", error: "danger", disabled: "neutral" } as const;

export function StatusBadge({ status }: { status: ExtensionStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

/** Small dot for list rows. */
export function StatusDot({ status, className }: { status: ExtensionStatus; className?: string }) {
  const color = status === "ok" ? "bg-success" : status === "needs_auth" ? "bg-warning" : status === "error" ? "bg-danger" : "bg-muted/50";
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", color, className)} />;
}
