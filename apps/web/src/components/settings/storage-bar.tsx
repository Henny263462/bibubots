"use client";

import type { StorageCategory } from "@bibubots/shared";
import { motion, useReducedMotion } from "motion/react";
import { formatSize } from "./format";

export const CATEGORY_LABELS: Record<StorageCategory, string> = {
  bots: "Bots",
  harnesses: "Harness-Programme",
  harnessData: "Harness-Daten",
  browser: "Browser-Profile",
  caches: "Caches",
  shared: "Geteilte Dateien",
  other: "Sonstiges",
};

/** Shades of the text color, darkest first: works in light and dark mode. */
const SHADES = [1, 0.72, 0.52, 0.38, 0.27, 0.18, 0.11];

export interface Segment {
  id: string;
  label: string;
  bytes: number;
}

/**
 * Stacked usage bar in grays. `scale` is the full width in bytes (quota or used space);
 * the rest of the bar stays empty.
 */
export function StorageBar({ segments, scale }: { segments: Segment[]; scale: number }) {
  const reduce = useReducedMotion();
  const visible = segments.filter((s) => s.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Speicherbelegung">
        {visible.map((s, i) => (
          <motion.div
            key={s.id}
            className="h-full border-r border-bg last:border-r-0"
            style={{ backgroundColor: `color-mix(in srgb, var(--fg) ${SHADES[i % SHADES.length]! * 100}%, transparent)` }}
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${scale > 0 ? Math.max(0.6, (s.bytes / scale) * 100) : 0}%` }}
            transition={{ type: "spring", stiffness: 420, damping: 40 }}
          />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {visible.map((s, i) => (
          <span key={s.id} className="inline-flex items-center gap-1.5 text-[12.5px]">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: `color-mix(in srgb, var(--fg) ${SHADES[i % SHADES.length]! * 100}%, transparent)` }}
            />
            <span>{s.label}</span>
            <span className="text-muted tabular-nums">{formatSize(s.bytes)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
