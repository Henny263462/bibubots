import type { UiField, UiValue } from "./ui";

/** Form handling of interactive cards, shared by core (validation) and clients (defaults, display). */

export type UiValues = Record<string, UiValue>;

/** Initial value of a field (its default, otherwise empty). */
export function uiFieldDefault(f: UiField): UiValue {
  if (f.default !== undefined) return f.default;
  switch (f.kind) {
    case "toggle":
      return false;
    case "multi":
      return [];
    case "number":
    case "slider":
      return f.min ?? 0;
    default:
      return "";
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

const isEmpty = (v: UiValue | undefined) => v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** Check submitted values against the fields; unknown keys are dropped. Pure (tested). */
export function validateUiForm(fields: UiField[], input: Record<string, unknown>): { ok: true; values: UiValues } | { ok: false; error: string } {
  const values: UiValues = {};
  for (const f of fields) {
    const v = input[f.name] as UiValue | undefined;
    if (isEmpty(v)) {
      if (f.required) return { ok: false, error: `„${f.label}“ fehlt.` };
      continue;
    }
    const opts = f.options?.map((o) => o.value) ?? [];
    switch (f.kind) {
      case "number":
      case "slider": {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) return { ok: false, error: `„${f.label}“ ist keine Zahl.` };
        if (f.min !== undefined && n < f.min) return { ok: false, error: `„${f.label}“ ist kleiner als ${f.min}.` };
        if (f.max !== undefined && n > f.max) return { ok: false, error: `„${f.label}“ ist größer als ${f.max}.` };
        values[f.name] = n;
        break;
      }
      case "toggle":
        if (typeof v !== "boolean") return { ok: false, error: `„${f.label}“ ist ungültig.` };
        values[f.name] = v;
        break;
      case "multi": {
        if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || (opts.length > 0 && !opts.includes(x)))) {
          return { ok: false, error: `„${f.label}“ ist ungültig.` };
        }
        values[f.name] = v;
        break;
      }
      case "select":
      case "choice":
        if (typeof v !== "string" || (opts.length > 0 && !opts.includes(v))) return { ok: false, error: `„${f.label}“ ist ungültig.` };
        values[f.name] = v;
        break;
      case "date":
        if (typeof v !== "string" || !DATE.test(v)) return { ok: false, error: `„${f.label}“ ist kein Datum.` };
        values[f.name] = v;
        break;
      case "time":
        if (typeof v !== "string" || !TIME.test(v)) return { ok: false, error: `„${f.label}“ ist keine Uhrzeit.` };
        values[f.name] = v;
        break;
      default:
        if (typeof v !== "string") return { ok: false, error: `„${f.label}“ ist ungültig.` };
        values[f.name] = v.slice(0, 4000);
    }
  }
  return { ok: true, values };
}

/** Human-readable value of a field (option labels, German booleans and dates). */
export function uiValueText(f: UiField, v: UiValue): string {
  const label = (x: string) => f.options?.find((o) => o.value === x)?.label ?? x;
  if (typeof v === "boolean") return v ? "Ja" : "Nein";
  if (Array.isArray(v)) return v.map(label).join(", ") || "–";
  if (f.kind === "date" && typeof v === "string" && DATE.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}.${m}.${y}`;
  }
  if (typeof v === "number") return `${v.toLocaleString("de-DE")}${f.unit ? ` ${f.unit}` : ""}`;
  return label(v);
}

/** The reply the person "sends" when tapping an action of a card. */
export function uiResponseText(label: string, fields: UiField[] | undefined, values: UiValues | undefined): string {
  if (!fields) return `Auswahl: ${label}`;
  const lines = fields.filter((f) => values && values[f.name] !== undefined).map((f) => `• ${f.label}: ${uiValueText(f, values![f.name]!)}`);
  return [`Formular „${label}“:`, ...lines].join("\n");
}
