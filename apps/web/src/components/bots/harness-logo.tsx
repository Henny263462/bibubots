"use client";

import { harnessLogo } from "@bibubots/shared";
import { useId, useMemo } from "react";
import { cn } from "@/lib/utils";

/** Makes ids inside the svg unique per instance (gradients), and forces currentColor for mono logos. */
function prepareSvg(svg: string, mono: boolean, suffix: string) {
  let out = svg;
  const ids = [...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]!);
  for (const id of ids) {
    out = out.split(`id="${id}"`).join(`id="${id}-${suffix}"`).split(`#${id})`).join(`#${id}-${suffix})`);
  }
  if (mono && !/^<svg[^>]*\sfill=/.test(out)) out = out.replace("<svg", '<svg fill="currentColor"');
  return out;
}

/**
 * Provider logo of a harness (Claude, Codex, Gemini …). Mono logos follow the text color.
 * Unknown harnesses get a neutral letter tile.
 */
export function HarnessLogo({ harnessId, size = 16, className }: { harnessId: string; size?: number; className?: string }) {
  const logo = harnessLogo(harnessId);
  const suffix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const html = useMemo(() => (logo ? prepareSvg(logo.svg, logo.mono, suffix) : null), [logo, suffix]);
  if (!html) {
    return (
      <span
        aria-hidden
        className={cn("inline-flex shrink-0 items-center justify-center rounded-[4px] bg-surface-2 font-semibold text-muted uppercase", className)}
        style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.55)) }}
      >
        {harnessId.slice(0, 1)}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center [&>svg]:size-full", className)}
      style={{ width: size, height: size }}
      // Static, bundled svg markup from @bibubots/shared (LobeHub icons), never user input.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
