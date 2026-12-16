"use client";

import { randomAppearance } from "@bibubots/avatar";
import { BotAppearance, type Bot, type HarnessDef, type BotInput, type Effort, type ToolGroup } from "@bibubots/shared";
import { Check } from "lucide-react";
import { useEffect, useId } from "react";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EFFORT_LABEL, TOOL_GROUPS } from "@/lib/labels";
import { useModels } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";
import { AvatarEditor } from "./avatar-editor";

const NO_HARNESSES: HarnessDef[] = [];

export interface BotDraft {
  name: string;
  role: string;
  description: string;
  instructions: string;
  appearance: BotAppearance;
  harness: string;
  model: string;
  effort?: Effort;
  toolGroups: ToolGroup[];
  templateId?: string;
}

export const DEFAULT_TOOL_GROUPS: ToolGroup[] = ["chat", "tasks", "memory", "routines", "skills", "web"];

export function emptyDraft(defaultHarness: string): BotDraft {
  return {
    name: "",
    role: "",
    description: "",
    instructions: "",
    appearance: randomAppearance(`new-${Date.now()}`),
    harness: defaultHarness,
    model: "",
    toolGroups: DEFAULT_TOOL_GROUPS,
  };
}

export function draftFromInput(input: BotInput, defaultHarness: string): BotDraft {
  return {
    name: input.name ?? "",
    role: input.role ?? "",
    description: input.description ?? "",
    instructions: input.instructions ?? "",
    appearance: BotAppearance.parse({ ...randomAppearance(input.name || "bot"), ...(input.appearance ?? {}) }),
    harness: input.harness ?? defaultHarness,
    model: input.model ?? "",
    effort: input.effort,
    toolGroups: input.toolGroups ?? DEFAULT_TOOL_GROUPS,
    templateId: input.templateId,
  };
}

export function draftFromBot(b: Bot): BotDraft {
  return {
    name: b.name,
    role: b.role,
    description: b.description,
    instructions: b.instructions,
    appearance: b.appearance,
    harness: b.harness,
    model: b.model,
    effort: b.effort,
    toolGroups: b.toolGroups,
  };
}

export function draftToInput(d: BotDraft): BotInput {
  return {
    name: d.name.trim(),
    role: d.role.trim(),
    description: d.description.trim(),
    instructions: d.instructions,
    appearance: d.appearance,
    harness: d.harness || undefined,
    model: d.model || undefined,
    effort: d.effort,
    toolGroups: d.toolGroups,
    templateId: d.templateId,
  };
}

const DEFAULT_EFFORT = "__default";

/** Harness + model + effort selects. Picks the harness default model when the current one is unknown. */
export function HarnessModelFields({ value, onChange, narrow }: { value: BotDraft; onChange: (patch: Partial<BotDraft>) => void; narrow?: boolean }) {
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
    <div className={cn("grid gap-3", !narrow && "sm:grid-cols-3")}>
      <Field label="Harness" htmlFor={`${id}-h`}>
        <Select
          id={`${id}-h`}
          value={value.harness}
          onValueChange={(harness) => onChange({ harness, model: "" })}
          options={harnesses
            .filter((h) => h.enabled)
            .map((h) => ({
              value: h.id,
              label: h.label,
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

export function ToolGroupPicker({ value, onChange, narrow }: { value: ToolGroup[]; onChange: (v: ToolGroup[]) => void; narrow?: boolean }) {
  return (
    <div className={cn("grid gap-1.5", !narrow && "sm:grid-cols-2")}>
      {TOOL_GROUPS.map((g) => {
        const on = value.includes(g.id);
        return (
          <button
            key={g.id}
            onClick={() => onChange(on ? value.filter((x) => x !== g.id) : [...value, g.id])}
            className={cn(
              "flex items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors duration-[120ms]",
              on ? "border-fg/40 bg-surface" : "border-border hover:bg-hover",
            )}
          >
            <span className={cn("inline-flex size-[18px] shrink-0 items-center justify-center rounded-md border", on ? "border-accent bg-accent text-accent-fg" : "border-border")}>
              {on ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">{g.label}</span>
              <span className="block truncate text-[11.5px] text-muted">{g.hint}</span>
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
      <h3 className="text-[12px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Full editable bot profile (used in creation dialog and profile panel). */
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
  const id = useId();
  return (
    <div className="space-y-7">
      <Section title="Profil">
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
            className="min-h-16"
            placeholder="Was macht dieser Bot?"
            onChange={(e) => onChange({ description: e.target.value })}
          />
        </Field>
        <Field label="Anweisungen" htmlFor={`${id}-instr`} hint="Wie soll der Bot arbeiten? Wird bei jeder Runde mitgegeben.">
          <Textarea
            id={`${id}-instr`}
            value={value.instructions}
            className="min-h-32 font-mono text-[12.5px]"
            placeholder="Du sortierst meine Mails, fasst sie zusammen und schreibst Antwortentwürfe zur Freigabe …"
            onChange={(e) => onChange({ instructions: e.target.value })}
          />
        </Field>
      </Section>
      {showAvatar ? (
        <Section title="Aussehen">
          <AvatarEditor value={value.appearance} onChange={(appearance) => onChange({ appearance })} seed={seed} stacked={narrow} />
        </Section>
      ) : null}
      <Section title="Harness und Modell">
        <HarnessModelFields value={value} onChange={onChange} narrow={narrow} />
      </Section>
      <Section title="Werkzeuge">
        <ToolGroupPicker value={value.toolGroups} onChange={(toolGroups) => onChange({ toolGroups })} narrow={narrow} />
      </Section>
    </div>
  );
}
