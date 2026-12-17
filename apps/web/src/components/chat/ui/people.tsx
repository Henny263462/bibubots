"use client";

import type { UiLeaf } from "@bibubots/shared";
import { Building2, Check, Copy, Mail, MapPin, Paperclip, Phone, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn, copyText } from "@/lib/utils";
import { ActionPill } from "./kit";

type Of<T extends UiLeaf["type"]> = Extract<UiLeaf, { type: T }>;

/** Contact name plate, calendar event and e-mail inbox blocks. */

function initials(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "?") + (p.length > 1 ? (p[p.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

function ContactRow({ icon: I, value, href }: { icon: typeof Mail; value: string; href?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group/row flex h-9 items-center gap-2.5 rounded-xl px-2 transition-colors duration-[120ms] hover:bg-hover">
      <I className="size-4 shrink-0 text-muted" />
      {href ? (
        <a href={href} className="selectable min-w-0 flex-1 truncate text-[13.5px] hover:underline">
          {value}
        </a>
      ) : (
        <span className="selectable min-w-0 flex-1 truncate text-[13.5px]">{value}</span>
      )}
      <button
        type="button"
        aria-label="Kopieren"
        onClick={async () => {
          if (await copyText(value)) {
            setCopied(true);
            toast.success("Kopiert");
            setTimeout(() => setCopied(false), 1200);
          }
        }}
        className="inline-flex size-7 items-center justify-center rounded-lg text-muted opacity-0 transition-opacity duration-[120ms] group-hover/row:opacity-100 hover:text-fg focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

export function ContactBlock({ b }: { b: Of<"contact"> }) {
  const sub = [b.title, b.company].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0 rounded-2xl border border-border p-1.5">
      <div className="flex items-center gap-3 p-2">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-fg text-[16px] font-semibold text-bg">{initials(b.name)}</span>
        <div className="min-w-0">
          <div className="selectable truncate text-[15.5px] font-semibold">{b.name}</div>
          {sub ? <div className="truncate text-[12.5px] text-muted">{sub}</div> : null}
        </div>
      </div>
      {b.email || b.phone || b.address ? (
        <div className="flex flex-col">
          {b.email ? <ContactRow icon={Mail} value={b.email} href={`mailto:${b.email}`} /> : null}
          {b.phone ? <ContactRow icon={Phone} value={b.phone} href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} /> : null}
          {b.address ? <ContactRow icon={MapPin} value={b.address} /> : null}
          {!b.address && b.company && !b.title ? <ContactRow icon={Building2} value={b.company} /> : null}
        </div>
      ) : null}
      {b.note ? <div className="px-2 pt-1 pb-1.5 text-[12.5px] text-muted">{b.note}</div> : null}
    </div>
  );
}

function parseWhen(s: string): Date | null {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const time = (d: Date) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

export function EventBlock({ b }: { b: Of<"event"> }) {
  const start = parseWhen(b.start);
  const end = b.end ? parseWhen(b.end) : null;
  const allDay = b.allDay || /^\d{4}-\d{2}-\d{2}$/.test(b.start);
  const when = !start
    ? b.start
    : allDay
      ? `${start.toLocaleDateString("de-DE", { weekday: "long" })}, ganztägig`
      : `${start.toLocaleDateString("de-DE", { weekday: "long" })}, ${time(start)}${end ? ` – ${time(end)}` : ""} Uhr`;
  return (
    <div className={cn("flex min-w-0 gap-3 rounded-2xl border border-border p-3", b.status === "cancelled" && "opacity-60")}>
      <div className="flex w-12 shrink-0 flex-col items-center overflow-hidden rounded-xl border border-border">
        <span className="w-full bg-fg py-0.5 text-center text-[10.5px] font-semibold tracking-wide text-bg uppercase">
          {start ? start.toLocaleDateString("de-DE", { month: "short" }).replace(".", "") : "–"}
        </span>
        <span className="py-1 text-[19px] leading-none font-semibold tabular-nums">{start ? start.getDate() : "?"}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("text-[14.5px] leading-snug font-semibold", b.status === "cancelled" && "line-through")}>{b.title}</div>
        <div className="mt-0.5 text-[12.5px] text-muted">
          {when}
          {b.status === "tentative" ? " · vorläufig" : b.status === "cancelled" ? " · abgesagt" : ""}
        </div>
        {b.location ? (
          <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
            <MapPin className="size-3.5 shrink-0" />
            <span className="truncate">{b.location}</span>
          </div>
        ) : null}
        {b.attendees?.length ? (
          <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted" title={b.attendees.join(", ")}>
            <Users className="size-3.5 shrink-0" />
            <span className="truncate">{b.attendees.length <= 3 ? b.attendees.join(", ") : `${b.attendees.slice(0, 2).join(", ")} +${b.attendees.length - 2}`}</span>
          </div>
        ) : null}
        {b.note ? <div className="mt-1.5 text-[12.5px]">{b.note}</div> : null}
      </div>
    </div>
  );
}

export function EmailsBlock({ b }: { b: Of<"emails"> }) {
  return (
    <ul className="-mx-1 flex flex-col">
      {b.items.map((m, i) => (
        <li key={i} className={cn("flex gap-2.5 rounded-xl px-1 py-2", i > 0 && "border-t border-border/70")}>
          <span className="mt-[7px] flex w-2 shrink-0 justify-center">{m.unread ? <span className="size-2 rounded-full bg-fg" /> : null}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", m.unread ? "font-semibold" : "font-medium")}>
                {m.important ? <span className="mr-1 text-danger">!</span> : null}
                {m.from}
              </span>
              {m.attachments ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] text-muted">
                  <Paperclip className="size-3" />
                  {m.attachments > 1 ? m.attachments : null}
                </span>
              ) : null}
              {m.date ? <span className="shrink-0 text-[11.5px] text-muted tabular-nums">{m.date}</span> : null}
            </div>
            <div className={cn("truncate text-[13px]", m.unread ? "text-fg" : "text-fg/85")}>{m.subject || "(kein Betreff)"}</div>
            {m.snippet ? <div className="line-clamp-2 text-[12.5px] text-muted">{m.snippet}</div> : null}
            {m.action ? (
              <div className="mt-1.5">
                <ActionPill id={m.action.id} label={m.action.label} size="sm" />
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
