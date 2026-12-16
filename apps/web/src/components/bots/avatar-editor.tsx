"use client";

import { AVATAR_OPTIONS, randomAppearance } from "@bibubots/avatar";
import type { AvatarState, BotAppearance } from "@bibubots/shared";
import { Check, Shuffle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AVATAR_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { AvatarSvg } from "./bot-avatar";

const PREVIEW_STATES: { state: AvatarState; label: string }[] = [
  { state: "idle", label: "Ruhig" },
  { state: "thinking", label: "Denkt" },
  { state: "working", label: "Arbeitet" },
  { state: "waiting", label: "Wartet" },
  { state: "done", label: "Fertig" },
  { state: "sleeping", label: "Schläft" },
];

type Key = "body" | "eyes" | "mouth" | "accessory" | "pattern";
const ROWS: { key: Key; label: string }[] = [
  { key: "body", label: "Körper" },
  { key: "eyes", label: "Augen" },
  { key: "mouth", label: "Mund" },
  { key: "accessory", label: "Accessoire" },
  { key: "pattern", label: "Muster" },
];

export function AvatarEditor({ value, onChange, seed = "bot", stacked }: { value: BotAppearance; onChange: (v: BotAppearance) => void; seed?: string; stacked?: boolean }) {
  const [preview, setPreview] = useState<AvatarState>("idle");
  const set = <K extends keyof BotAppearance>(k: K, v: BotAppearance[K]) => onChange({ ...value, [k]: v });

  return (
    <div className={cn("flex flex-col gap-5", !stacked && "sm:flex-row")}>
      <div className={cn("flex shrink-0 flex-col items-center gap-3", !stacked && "sm:w-44")}>
        <div className="flex size-36 items-center justify-center rounded-3xl bg-surface">
          <AvatarSvg key={preview} appearance={value} state={preview} size={96} seed={seed} />
        </div>
        <div className="flex flex-wrap justify-center gap-1">
          {PREVIEW_STATES.map((p) => (
            <button
              key={p.state}
              onClick={() => setPreview(p.state)}
              className={cn(
                "h-6 rounded-full px-2 text-[11.5px] transition-colors duration-[120ms]",
                preview === p.state ? "bg-accent text-accent-fg" : "text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={() => onChange(randomAppearance(`${seed}-${Math.random()}`))}>
          <Shuffle className="size-3.5" /> Zufällig
        </Button>
      </div>

      <div className="min-w-0 flex-1 space-y-3.5">
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Farbe</div>
          <div className="flex flex-wrap gap-1.5">
            {AVATAR_OPTIONS.color.map((c) => (
              <button
                key={c}
                aria-label={c}
                onClick={() => set("color", c)}
                className={cn(
                  "relative inline-flex size-7 items-center justify-center rounded-full border border-border transition-transform duration-[120ms] hover:scale-105",
                  value.color.toLowerCase() === c.toLowerCase() && "ring-2 ring-fg ring-offset-2 ring-offset-bg",
                )}
                style={{ background: c }}
              >
                {value.color.toLowerCase() === c.toLowerCase() ? <Check className="size-3.5" style={{ color: c === "#FFFFFF" || c === "#E9E9E9" ? "#0A0A0A" : "#fff" }} /> : null}
              </button>
            ))}
          </div>
        </div>
        {ROWS.map((row) => (
          <div key={row.key}>
            <div className="mb-1.5 text-[12px] font-medium text-muted">{row.label}</div>
            <div className="flex flex-wrap gap-1.5">
              {(AVATAR_OPTIONS[row.key] as readonly string[]).map((opt) => {
                const active = value[row.key] === opt;
                return (
                  <button
                    key={opt}
                    onClick={() => onChange({ ...value, [row.key]: opt })}
                    title={(AVATAR_LABELS[row.key] as Record<string, string>)[opt]}
                    className={cn(
                      "flex h-[58px] w-[58px] flex-col items-center justify-center gap-0.5 rounded-2xl border transition-colors duration-[120ms]",
                      active ? "border-fg/60 bg-surface" : "border-border hover:bg-hover",
                    )}
                  >
                    <AvatarSvg appearance={{ ...value, [row.key]: opt }} size={30} animate={false} />
                    <span className="max-w-full truncate px-1 text-[10px] text-muted">{(AVATAR_LABELS[row.key] as Record<string, string>)[opt]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
