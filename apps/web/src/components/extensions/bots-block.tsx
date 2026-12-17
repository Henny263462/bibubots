"use client";

import type { Extension } from "@bibubots/shared";
import { Check } from "lucide-react";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";
import { SectionHead } from "./section-ui";
import { usePatchExtension } from "./use-patch-extension";

/** Which bots may use a server: all bots of the person, or a selection. */
export function BotsBlock({ ext }: { ext: Extension }) {
  const patch = usePatchExtension();
  const bots = useApp(useShallow((s) => Object.values(s.bots).filter((b) => !b.archivedAt)));
  const sorted = useMemo(() => [...bots].sort((a, b) => a.name.localeCompare(b.name, "de")), [bots]);
  const mode = ext.botIds === null ? "all" : "some";
  const selected = new Set(ext.botIds ?? []);

  const setMode = (m: "all" | "some") => {
    if (m === mode) return;
    const botIds = m === "all" ? null : sorted.map((b) => b.id);
    void patch(ext, { botIds }, { botIds });
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const botIds = sorted.map((b) => b.id).filter((b) => next.has(b));
    void patch(ext, { botIds }, { botIds });
  };

  return (
    <section>
      <SectionHead
        title="Bots"
        hint={mode === "all" ? "Alle deine Bots dürfen diesen Server nutzen." : `${selected.size} von ${sorted.length} Bots dürfen ihn nutzen.`}
        action={
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "all", label: "Alle" },
              { value: "some", label: "Auswahl" },
            ]}
          />
        }
      />
      {mode === "some" ? (
        sorted.length ? (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {sorted.map((b) => {
              const on = selected.has(b.id);
              return (
                <button
                  key={b.id}
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(b.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors duration-[120ms] ease-out",
                    on ? "border-[color-mix(in_srgb,var(--fg)_30%,var(--border))] bg-surface" : "border-border hover:bg-hover",
                  )}
                >
                  <BotAvatar botId={b.id} size={28} animate={false} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{b.name}</span>
                  <span
                    className={cn(
                      "inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-[120ms]",
                      on ? "border-transparent bg-accent text-accent-fg" : "border-border text-transparent",
                    )}
                  >
                    <Check className="size-3" />
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-[13px] text-muted">Du hast noch keine Bots.</p>
        )
      ) : null}
    </section>
  );
}
