"use client";

import { AVATAR_OPTIONS, randomAppearance } from "@bibubots/avatar";
import type { AvatarState, BotAppearance } from "@bibubots/shared";
import { Check, Shuffle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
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
const ROWS: { key: Key; label: string; short: string }[] = [
  { key: "body", label: "Körper", short: "Form" },
  { key: "eyes", label: "Augen", short: "Augen" },
  { key: "mouth", label: "Mund", short: "Mund" },
  { key: "accessory", label: "Accessoire", short: "Extra" },
  { key: "pattern", label: "Muster", short: "Muster" },
];

type Props = { value: BotAppearance; onChange: (v: BotAppearance) => void; seed?: string };

const optionLabel = (key: Key, opt: string) => (AVATAR_LABELS[key] as Record<string, string>)[opt] ?? opt;
const darkCheck = (c: string) => (c === "#FFFFFF" || c === "#E9E9E9" ? "#0A0A0A" : "#fff");

function ColorSwatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {AVATAR_OPTIONS.color.map((c) => {
        const on = value.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            aria-label={c}
            aria-pressed={on}
            onClick={() => onPick(c)}
            className={cn(
              "relative inline-flex size-7 items-center justify-center rounded-full border border-border transition-transform duration-[120ms] ease-out hover:scale-105",
              on && "ring-2 ring-fg ring-offset-2 ring-offset-bg",
            )}
            style={{ background: c }}
          >
            {on ? <Check className="size-3.5" style={{ color: darkCheck(c) }} /> : null}
          </button>
        );
      })}
    </div>
  );
}

function PartTiles({ value, part, onChange, tile, showLabels }: Props & { part: Key; tile: number; showLabels: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(AVATAR_OPTIONS[part] as readonly string[]).map((opt) => {
        const active = value[part] === opt;
        return (
          <button
            key={opt}
            onClick={() => onChange({ ...value, [part]: opt })}
            title={optionLabel(part, opt)}
            aria-label={optionLabel(part, opt)}
            aria-pressed={active}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 rounded-xl border transition-colors duration-[120ms] ease-out",
              active ? "border-fg/60 bg-surface" : "border-border hover:bg-hover",
            )}
            style={{ width: tile, height: tile }}
          >
            <AvatarSvg appearance={{ ...value, [part]: opt }} size={Math.round(tile * 0.52)} animate={false} />
            {showLabels ? <span className="max-w-full truncate px-1 text-[10px] text-muted">{optionLabel(part, opt)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Narrow editor: small preview, part switcher, one option row at a time. */
function CompactAvatarEditor({ value, onChange, seed = "bot" }: Props) {
  const [part, setPart] = useState<Key | "color">("color");
  const tabs: { key: Key | "color"; label: string }[] = [{ key: "color", label: "Farbe" }, ...ROWS.map((r) => ({ key: r.key, label: r.short }))];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-surface">
          <AvatarSvg appearance={value} state="idle" size={44} seed={seed} />
        </div>
        <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-muted">Stell das Aussehen zusammen oder lass dich überraschen.</div>
        <Button size="sm" variant="outline" onClick={() => onChange(randomAppearance(`${seed}-${Math.random()}`))}>
          <Shuffle className="size-3.5" /> Zufällig
        </Button>
      </div>
      <div role="tablist" aria-label="Teil" className="grid grid-cols-6 gap-0.5 rounded-full bg-surface p-[3px]">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={part === t.key}
            onClick={() => setPart(t.key)}
            className={cn(
              "h-7 truncate rounded-full px-1 text-[11.5px] font-medium transition-colors duration-[120ms] ease-out",
              part === t.key ? "bg-bg text-fg shadow-[0_1px_2px_rgba(0,0,0,0.08),0_0_0_1px_var(--border)]" : "text-muted hover:text-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={part} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="min-h-[92px]">
          {part === "color" ? (
            <ColorSwatches value={value.color} onPick={(color) => onChange({ ...value, color })} />
          ) : (
            <PartTiles value={value} onChange={onChange} part={part} tile={44} showLabels={false} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Avatar editor. `compact` is the narrow panel variant; `stacked` keeps the full editor but in one column. */
export function AvatarEditor({ value, onChange, seed = "bot", stacked, compact }: Props & { stacked?: boolean; compact?: boolean }) {
  const [preview, setPreview] = useState<AvatarState>("idle");
  if (compact) return <CompactAvatarEditor value={value} onChange={onChange} seed={seed} />;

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
                "h-6 rounded-full px-2 text-[11.5px] transition-colors duration-[120ms] ease-out",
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

      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Farbe</div>
          <ColorSwatches value={value.color} onPick={(color) => onChange({ ...value, color })} />
        </div>
        {ROWS.map((row) => (
          <div key={row.key}>
            <div className="mb-1.5 text-[12px] font-medium text-muted">{row.label}</div>
            <PartTiles value={value} onChange={onChange} part={row.key} tile={58} showLabels />
          </div>
        ))}
      </div>
    </div>
  );
}
