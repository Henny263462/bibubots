"use client";

import type { UiIcon as UiIconName, UiResponse, UiTone, UiValues } from "@bibubots/shared";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Car,
  ChartColumn,
  Check,
  Clock,
  Euro,
  File,
  Flag,
  Home,
  Info,
  Link2,
  Mail,
  MapPin,
  Package,
  Phone,
  Plane,
  Sparkles,
  Star,
  Tag,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";

/** Shared bits of the interactive card library: icons, tones, the action context. */

const ICONS: Record<UiIconName, LucideIcon> = {
  mail: Mail,
  calendar: Calendar,
  clock: Clock,
  user: User,
  users: Users,
  phone: Phone,
  "map-pin": MapPin,
  building: Building2,
  file: File,
  link: Link2,
  check: Check,
  alert: AlertTriangle,
  info: Info,
  star: Star,
  flag: Flag,
  tag: Tag,
  euro: Euro,
  chart: ChartColumn,
  "trending-up": TrendingUp,
  "trending-down": TrendingDown,
  package: Package,
  plane: Plane,
  car: Car,
  home: Home,
  sparkles: Sparkles,
};

export function UiIcon({ name, className }: { name: UiIconName | undefined; className?: string }) {
  if (!name) return null;
  const I = ICONS[name];
  return I ? <I className={cn("size-4 shrink-0", className)} /> : <span className={cn("inline-block size-1.5 rounded-full bg-current", className)} />;
}

/** Text color per tone; the design stays black/white, tones are small accents only. */
export const TONE_TEXT: Record<UiTone, string> = {
  default: "text-fg",
  muted: "text-muted",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-fg",
};

export const TONE_DOT: Record<UiTone, string> = {
  default: "bg-fg",
  muted: "bg-muted",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-fg",
};

/** Grayscale steps of the foreground for chart series. */
export const SERIES_OPACITY = [1, 0.55, 0.3, 0.75, 0.42, 0.18];

export const fmtNum = (n: number, unit?: string) =>
  `${n.toLocaleString("de-DE", { maximumFractionDigits: Math.abs(n) < 10 ? 2 : Math.abs(n) < 1000 ? 1 : 0 })}${unit ? ` ${unit}` : ""}`;

export const ENTER = { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] } as const;

// ----- Action context -----

export interface UiActionCtx {
  messageId: string;
  response: UiResponse | undefined;
  /** Action id currently being sent. */
  pending: string | null;
  /** Live card: action id the bot is still working on (tapped, card not updated yet). */
  awaiting: string | null;
  /** True when the card cannot be answered (already answered, sending, not a bot message). */
  locked: boolean;
  act(action: string, values?: UiValues): void;
}

export const UiActions = createContext<UiActionCtx | null>(null);

export function useUiActions(): UiActionCtx {
  const ctx = useContext(UiActions);
  if (!ctx) throw new Error("useUiActions outside UiCard");
  return ctx;
}

/** Small round action button used by list/email items and buttons. */
export function ActionPill({
  id,
  label,
  style = "secondary",
  icon,
  size = "md",
}: {
  id: string;
  label: string;
  style?: "primary" | "secondary" | "danger";
  icon?: UiIconName;
  size?: "sm" | "md";
}) {
  const { act, locked, pending, awaiting, response } = useUiActions();
  const chosen = response?.action === id;
  const busy = pending === id || awaiting === id;
  return (
    <button
      type="button"
      disabled={locked || busy}
      onClick={(e) => {
        e.stopPropagation();
        act(id);
      }}
      aria-pressed={chosen}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium transition-[background-color,color,opacity,transform] duration-[140ms] ease-out active:scale-[0.97]",
        size === "sm" ? "h-7 px-3 text-[12.5px]" : "h-9 px-4 text-[13.5px]",
        style === "primary" && "bg-fg text-bg hover:opacity-90",
        style === "secondary" && "border border-border bg-bg hover:bg-hover",
        style === "danger" && "border border-danger/40 text-danger hover:bg-danger/10",
        chosen && "ring-2 ring-fg ring-offset-2 ring-offset-bg",
        locked && !chosen && "opacity-40",
        locked && "active:scale-100",
      )}
    >
      {busy ? <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : icon ? <UiIcon name={icon} className="size-3.5" /> : null}
      {chosen ? <Check className="size-3.5" /> : null}
      {label}
    </button>
  );
}
