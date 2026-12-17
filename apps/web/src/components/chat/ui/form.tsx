"use client";

import { uiFieldDefault, uiValueText, validateUiForm, type UiField, type UiLeaf, type UiValue, type UiValues } from "@bibubots/shared";
import { Check, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { ActionPill, useUiActions } from "./kit";

type Of<T extends UiLeaf["type"]> = Extract<UiLeaf, { type: T }>;

export function ButtonsBlock({ b }: { b: Of<"buttons"> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {b.items.map((it) => (
        <ActionPill key={it.id} id={it.id} label={it.label} style={it.style} icon={it.icon} />
      ))}
    </div>
  );
}

function Pills({ f, value, onChange, disabled }: { f: UiField; value: UiValue; onChange: (v: UiValue) => void; disabled: boolean }) {
  const multi = f.kind === "multi";
  const sel = new Set(Array.isArray(value) ? value : typeof value === "string" && value ? [value] : []);
  return (
    <div className="flex flex-wrap gap-1.5" role={multi ? "group" : "radiogroup"} aria-label={f.label}>
      {(f.options ?? []).map((o) => {
        const on = sel.has(o.value);
        return (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => {
              if (!multi) return onChange(o.value);
              const next = new Set(sel);
              if (on) next.delete(o.value);
              else next.add(o.value);
              onChange([...next]);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-[background-color,color,border-color,transform] duration-[140ms] ease-out active:scale-[0.97] disabled:opacity-60",
              on ? "border-fg bg-fg text-bg" : "border-border hover:bg-hover",
            )}
          >
            {on && multi ? <Check className="size-3.5" /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Stepper({ f, value, onChange, disabled }: { f: UiField; value: number; onChange: (v: number) => void; disabled: boolean }) {
  const step = f.step ?? 1;
  const clamp = (n: number) => Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n));
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={f.min ?? 0}
        max={f.max ?? 100}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-surface-2 accent-[var(--fg)]"
        aria-label={f.label}
      />
      <div className="flex items-center gap-1">
        <button type="button" disabled={disabled} onClick={() => onChange(clamp(value - step))} className="inline-flex size-7 items-center justify-center rounded-full border border-border hover:bg-hover" aria-label="Weniger">
          <Minus className="size-3.5" />
        </button>
        <span className="min-w-12 text-center text-[13px] tabular-nums">{uiValueText(f, value)}</span>
        <button type="button" disabled={disabled} onClick={() => onChange(clamp(value + step))} className="inline-flex size-7 items-center justify-center rounded-full border border-border hover:bg-hover" aria-label="Mehr">
          <Plus className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function FieldInput({ f, value, onChange, disabled }: { f: UiField; value: UiValue; onChange: (v: UiValue) => void; disabled: boolean }) {
  const id = `uif-${f.name}`;
  switch (f.kind) {
    case "textarea":
      return <Textarea id={id} value={String(value ?? "")} placeholder={f.placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="min-h-[72px] text-[14px]" />;
    case "number":
      return (
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          value={value === "" ? "" : String(value)}
          min={f.min}
          max={f.max}
          step={f.step}
          placeholder={f.placeholder}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
          className="h-9 text-[14px]"
        />
      );
    case "date":
    case "time":
      return <Input id={id} type={f.kind} value={String(value ?? "")} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-9 text-[14px]" />;
    case "select":
      return <Select id={id} value={typeof value === "string" ? value : ""} onValueChange={onChange} options={(f.options ?? []).map((o) => ({ value: o.value, label: o.label }))} placeholder={f.placeholder ?? "Auswählen"} disabled={disabled} className="h-9 text-[14px]" />;
    case "choice":
    case "multi":
      return <Pills f={f} value={value} onChange={onChange} disabled={disabled} />;
    case "toggle":
      return <Switch id={id} checked={value === true} onCheckedChange={onChange} disabled={disabled} />;
    case "slider":
      return <Stepper f={f} value={typeof value === "number" ? value : (f.min ?? 0)} onChange={onChange} disabled={disabled} />;
    default:
      return <Input id={id} value={String(value ?? "")} placeholder={f.placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-9 text-[14px]" />;
  }
}

/** Small form; values are checked with the shared validator before they are sent. Read-only once answered. */
export function FormBlock({ b }: { b: Of<"form"> }) {
  const { act, locked, pending, response } = useUiActions();
  const answered = response?.action === b.id ? response.values : undefined;
  const [values, setValues] = useState<UiValues>(() => Object.fromEntries(b.fields.map((f) => [f.name, uiFieldDefault(f)])));
  const shown = answered ?? values;
  const disabled = locked;

  if (answered || (locked && response)) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-2xl bg-surface px-3.5 py-3 text-[13.5px]">
        {b.fields.map((f) => (
          <div key={f.name} className="contents">
            <dt className="text-muted">{f.label}</dt>
            <dd className="selectable min-w-0 break-words">{shown[f.name] !== undefined ? uiValueText(f, shown[f.name]!) : "–"}</dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const v = validateUiForm(b.fields, values);
        if (!v.ok) return void toast.error(v.error);
        act(b.id, v.values);
      }}
    >
      {b.fields.map((f) => (
        <div key={f.name} className={cn("flex gap-1.5", f.kind === "toggle" ? "items-center justify-between" : "flex-col")}>
          <label htmlFor={`uif-${f.name}`} className="text-[13px] font-medium">
            {f.label}
            {f.required ? <span className="text-muted"> *</span> : null}
          </label>
          <FieldInput f={f} value={values[f.name] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} disabled={disabled} />
        </div>
      ))}
      <div>
        <Button type="submit" variant="primary" size="md" loading={pending === b.id} disabled={disabled}>
          {b.submitLabel}
        </Button>
      </div>
    </form>
  );
}
