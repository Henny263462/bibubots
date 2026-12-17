"use client";

import type { HarnessDef, Effort, ToolGroup } from "@bibubots/shared";
import { Check } from "lucide-react";
import { useEffect, useId } from "react";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EFFORT_LABEL, TOOL_GROUPS } from "@/lib/labels";
import { useModels } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";
import { AvatarEditor } from "./avatar-editor";
import type { BotDraft } from "./bot-draft";
import { HarnessLogo } from "./harness-logo";

export { DEFAULT_TOOL_GROUPS, draftFromBot, draftFromInput, draftToInput, emptyDraft, type BotDraft } from "./bot-draft";

const NO_HARNESSES: HarnessDef[] = [];
const DEFAULT_EFFORT = "__default";

type FieldProps = { value: BotDraft; onChange: (patch: Partial<BotDraft>) => void; narrow?: boolean };

/** Name, role and description. */
export function GeneralFields({ value, onChange, narrow }: FieldProps) {
  const id = useId();
  return (
    <div className="space-y-3">
      <div className={cn("grid gap-3", !narrow && "sm:grid-cols-2")}>
        <Field label="Name" htmlFor={`${id}-name`}>
          <Input id={`${id}-name`} value={value.name} maxLength={40} placeholder="z. B. Postbote" onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field label="Rolle" htmlFor={`${id}-role`}>
          <Input id={`${id}-role`} value={value.role} maxLength={60} placeholder="z. B. Postfach" onChange={(e) => onChange({ role: e.target.value })} />
        </Field>
      </div>
      <Field label="Beschreibung" htmlFor={`${id}-desc`}>
        <Textarea
          id={`${id}-desc`}
          value={value.description}
          maxLength={500}
          className="min-h-20"
          placeholder="Was macht dieser Bot?"
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** Free-text instructions (proportional font; it is prose, not code). */
export function InstructionsField({ value, onChange, autoFocus, showLabel = true }: FieldProps & { autoFocus?: boolean; showLabel?: boolean }) {
  const id = useId();
  const area = (
    <Textarea
      id={`${id}-instr`}
      value={value.instructions}
      autoFocus={autoFocus}
      aria-label={showLabel ? undefined : "Anweisungen"}
      className="min-h-40 resize-y text-[13.5px]"
      placeholder="Du sortierst meine Mails, fasst sie zusammen und schreibst Antwortentwürfe zur Freigabe …"
      onChange={(e) => onChange({ instructions: e.target.value })}
    />
  );
  if (!showLabel) return area;
  return (
    <Field label="Anweisungen" htmlFor={`${id}-instr`} hint="Wie soll der Bot arbeiten? Wird bei jeder Runde mitgegeben.">
      {area}
    </Field>
  );
}

function HarnessOption({ id, label }: { id: string; label: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <HarnessLogo harnessId={id} size={16} />
      <span className="truncate">{label}</span>
    </span>
  );
}

/** Harness + model + effort selects. Picks the harness default model when the current one is unknown. */
export function HarnessModelFields({ value, onChange, narrow }: FieldProps) {
  const id = useId();
  const harnesses = useApp((s) => s.instance?.harnesses) ?? NO_HARNESSES;
  const auth = useApp((s) => s.harnessAuth);
  const models = useModels(value.harness);
  const current = models.data?.find((m) => m.id === value.model);

  useEffect(() => {
    if (!models.data?.length) return;
    if (!models.data.some((m) => m.id === value.model)) {
      const def = models.data.find((m) => m.isDefault) ?? models.data[0]!;
      onChange({ model: def.id, effort: value.effort && def.efforts.includes(value.effort) ? value.effort : undefined });
    }
  }, [models.data, value.model, value.effort, onChange]);

  return (
    <div className={cn("grid gap-3", narrow ? "grid-cols-[minmax(0,1fr)_112px]" : "sm:grid-cols-3")}>
      <Field label="Harness" htmlFor={`${id}-h`} className={cn(narrow && "col-span-2")}>
        <Select
          id={`${id}-h`}
          value={value.harness}
          onValueChange={(harness) => onChange({ harness, model: "" })}
          options={harnesses
            .filter((h) => h.enabled)
            .map((h) => ({
              value: h.id,
              label: <HarnessOption id={h.id} label={h.label} />,
              hint: auth[h.id] && auth[h.id]!.status !== "ready" ? "Nicht verbunden" : undefined,
            }))}
        />
      </Field>
      <Field label="Modell" htmlFor={`${id}-m`}>
        <Select
          id={`${id}-m`}
          value={value.model || undefined}
          placeholder={models.isLoading ? "Lädt …" : "Modell wählen"}
          onValueChange={(model) => {
            const m = models.data?.find((x) => x.id === model);
            onChange({ model, effort: m && value.effort && !m.efforts.includes(value.effort) ? undefined : value.effort });
          }}
          options={(models.data ?? []).map((m) => ({ value: m.id, label: m.label }))}
        />
      </Field>
      <Field label="Effort" htmlFor={`${id}-e`}>
        <Select
          id={`${id}-e`}
          value={current?.efforts.length ? (value.effort ?? DEFAULT_EFFORT) : undefined}
          disabled={!current?.efforts.length}
          placeholder="–"
          onValueChange={(v) => onChange({ effort: v === DEFAULT_EFFORT ? undefined : (v as Effort) })}
          options={[
            { value: DEFAULT_EFFORT, label: "Standard", hint: "Wie der Harness es vorgibt" },
            ...(current?.efforts ?? []).map((e) => ({ value: e, label: EFFORT_LABEL[e] })),
          ]}
        />
      </Field>
    </div>
  );
}

/** Tool group toggles. `narrow` renders compact chips (hint as tooltip) instead of cards. */
export function ToolGroupPicker({ value, onChange, narrow }: { value: ToolGroup[]; onChange: (v: ToolGroup[]) => void; narrow?: boolean }) {
  const toggle = (g: ToolGroup) => onChange(value.includes(g) ? value.filter((x) => x !== g) : [...value, g]);
  if (narrow) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {TOOL_GROUPS.map((g) => {
          const on = g.alwaysOn || value.includes(g.id);
          return (
            <button
              key={g.id}
              title={g.alwaysOn ? `${g.hint} (immer an)` : g.hint}
              aria-pressed={on}
              disabled={g.alwaysOn}
              onClick={() => toggle(g.id)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors duration-[120ms] ease-out",
                on ? "border-transparent bg-accent text-accent-fg" : "border-border text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {on ? <Check className="-ml-0.5 size-3.5" strokeWidth={2.5} /> : null}
              {g.label}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {TOOL_GROUPS.map((g) => {
        const on = g.alwaysOn || value.includes(g.id);
        return (
          <button
            key={g.id}
            aria-pressed={on}
            disabled={g.alwaysOn}
            onClick={() => toggle(g.id)}
            className={cn(
              "flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors duration-[120ms] ease-out",
              on ? "border-fg/40 bg-surface" : "border-border hover:bg-hover",
            )}
          >
            <span className={cn("inline-flex size-[18px] shrink-0 items-center justify-center rounded-md border", on ? "border-accent bg-accent text-accent-fg" : "border-border")}>
              {on ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">{g.label}</span>
              <span className="block truncate text-[12px] text-muted">{g.alwaysOn ? `${g.hint} · immer an` : g.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-[14px] font-semibold text-fg">{title}</h3>
      {children}
    </section>
  );
}

/** Full editable bot profile (used by the create dialog). */
export function BotFields({
  value,
  onChange,
  seed,
  showAvatar = true,
  narrow,
}: {
  value: BotDraft;
  onChange: (patch: Partial<BotDraft>) => void;
  seed?: string;
  showAvatar?: boolean;
  narrow?: boolean;
}) {
  return (
    <div className="space-y-8">
      <Section title="Allgemein">
        <GeneralFields value={value} onChange={onChange} narrow={narrow} />
      </Section>
      <Section title="Verhalten">
        <InstructionsField value={value} onChange={onChange} />
      </Section>
      {showAvatar ? (
        <Section title="Aussehen">
          <AvatarEditor value={value.appearance} onChange={(appearance) => onChange({ appearance })} seed={seed} compact={narrow} />
        </Section>
      ) : null}
      <Section title="Modell">
        <HarnessModelFields value={value} onChange={onChange} narrow={narrow} />
      </Section>
      <Section title="Werkzeuge">
        <ToolGroupPicker value={value.toolGroups} onChange={(toolGroups) => onChange({ toolGroups })} narrow={narrow} />
      </Section>
    </div>
  );
}
