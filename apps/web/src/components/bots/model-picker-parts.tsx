"use client";

import type { Effort, HarnessDef, ModelInfo } from "@bibubots/shared";
import { Check, Search } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { Tooltip } from "@/components/ui/tooltip";
import { EFFORT_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

/** Building blocks of the model picker (layout after T3 Code: harness rail · models · effort). */

export interface PickerRow {
  harness: string;
  model: ModelInfo;
}

const ROW =
  "flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] outline-none transition-colors duration-[120ms] hover:bg-hover";

/** Vertical rail with one logo per harness; picks which models the list shows. */
export function HarnessRail({
  harnesses,
  active,
  current,
  offline,
  onPick,
}: {
  harnesses: HarnessDef[];
  active: string;
  current: string;
  offline: (id: string) => boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div className="flex w-11 shrink-0 flex-col gap-1 overflow-y-auto bg-surface/60 p-1 [scrollbar-width:none]">
      {harnesses.map((h) => (
        <Tooltip key={h.id} content={offline(h.id) ? `${h.label} · nicht verbunden` : h.label} side="left">
          <button
            type="button"
            aria-pressed={h.id === active}
            aria-label={h.label}
            onClick={() => onPick(h.id)}
            className={cn(
              "relative flex size-9 items-center justify-center rounded-lg text-muted outline-none transition-colors duration-[120ms] hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-fg/30",
              h.id === active && "bg-hover text-fg",
              offline(h.id) && "opacity-45",
            )}
          >
            <HarnessLogo harnessId={h.id} size={18} />
            {h.id === current ? <span aria-hidden className="absolute top-1.5 right-1 size-1.5 rounded-full bg-fg" /> : null}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

/** Search field + model rows. Arrow keys move the highlight, Enter picks. */
export function ModelList({
  query,
  onQuery,
  rows,
  highlight,
  onHighlight,
  isSelected,
  onPick,
  showHarness,
  loading,
  note,
  autoFocus,
}: {
  query: string;
  onQuery: (q: string) => void;
  rows: PickerRow[];
  highlight: number;
  onHighlight: (i: number) => void;
  isSelected: (r: PickerRow) => boolean;
  onPick: (r: PickerRow) => void;
  showHarness: boolean;
  loading: boolean;
  note: string | null;
  autoFocus: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${highlight}"]`)?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!rows.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      onHighlight((highlight + step + rows.length) % rows.length);
    } else if (e.key === "Enter" && rows[highlight]) {
      e.preventDefault();
      onPick(rows[highlight]!);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pt-2.5">
        <label className="flex h-8 items-center gap-2 border-b border-border pb-1.5 text-[13px]">
          <Search className="size-3.5 shrink-0 text-muted" />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKey}
            autoFocus={autoFocus}
            placeholder="Modelle suchen …"
            aria-label="Modelle suchen"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          />
        </label>
      </div>
      <div ref={listRef} role="listbox" aria-label="Modelle" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 pt-2 pb-1.5">
        {loading && !rows.length ? <div className="px-2 py-1.5 text-[12.5px] text-muted">Lädt …</div> : null}
        {!loading && !rows.length ? (
          <div className="px-2 py-1.5 text-[12.5px] text-muted">{query ? "Kein Modell gefunden." : "Keine Modelle."}</div>
        ) : null}
        {rows.map((r, i) => {
          const selected = isSelected(r);
          return (
            <button
              key={`${r.harness}:${r.model.id}`}
              type="button"
              role="option"
              aria-selected={selected}
              data-row={i}
              tabIndex={-1}
              onMouseMove={() => i !== highlight && onHighlight(i)}
              onClick={() => onPick(r)}
              className={cn(ROW, i === highlight && "bg-hover")}
            >
              {showHarness ? <HarnessLogo harnessId={r.harness} size={14} className="text-muted" /> : null}
              <span className={cn("min-w-0 flex-1 truncate", selected && "font-medium")}>{r.model.label}</span>
              {r.model.isDefault && !selected ? <span className="shrink-0 text-[11px] text-muted">Standard</span> : null}
              {selected ? <Check className="size-3.5 shrink-0" /> : null}
            </button>
          );
        })}
      </div>
      {note ? <div className="shrink-0 border-t border-border px-3 py-2 text-[11.5px] leading-snug text-muted">{note}</div> : null}
    </div>
  );
}

/** Effort levels of the selected model. "Standard" = the harness default. */
export function EffortColumn({
  modelLabel,
  efforts,
  value,
  onPick,
}: {
  modelLabel: string;
  efforts: Effort[];
  value: Effort | null;
  onPick: (e: Effort | null) => void;
}) {
  const levels: { id: Effort | null; label: string }[] = [{ id: null, label: "Standard" }, ...efforts.map((e) => ({ id: e, label: EFFORT_LABEL[e] }))];
  return (
    <div className="flex min-h-0 w-44 shrink-0 flex-col border-l border-border bg-surface/60 max-sm:h-auto max-sm:w-full max-sm:border-t max-sm:border-l-0">
      <div className="shrink-0 px-3 pt-2.5">
        <div className="flex h-8 items-center gap-2 border-b border-border pb-1.5 text-[13px]">
          <span className="text-muted">Effort</span>
          <span className="ms-auto min-w-0 truncate text-[11.5px] text-muted">{modelLabel}</span>
        </div>
      </div>
      <div role="radiogroup" aria-label="Effort" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pt-2 pb-1.5 max-sm:flex-row max-sm:flex-wrap">
        {efforts.length ? (
          levels.map((l) => {
            const checked = l.id === value;
            return (
              <button
                key={l.id ?? "default"}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onPick(l.id)}
                className={cn(ROW, "max-sm:w-auto", checked && "font-medium")}
              >
                <span className="min-w-0 flex-1 truncate">{l.label}</span>
                {checked ? <Check className="size-3.5 shrink-0" /> : null}
              </button>
            );
          })
        ) : (
          <div className="px-2 py-1.5 text-[12.5px] text-muted">Keine Stufen für dieses Modell.</div>
        )}
      </div>
    </div>
  );
}
