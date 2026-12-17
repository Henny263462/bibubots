"use client";

import type { Message, UiBlock, UiLeaf, UiPart, UiValues } from "@bibubots/shared";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { BadgesBlock, HeadingBlock, ImageBlock, KvBlock, LinkBlock, ListBlock, ProgressBlock, StatBlock, TableBlock, TextBlock } from "./basic-blocks";
import { ChartBlock } from "./chart";
import { ButtonsBlock, FormBlock } from "./form";
import { ENTER, UiActions, UiIcon, type UiActionCtx } from "./kit";
import { ContactBlock, EmailsBlock, EventBlock } from "./people";
import { WeatherBlock } from "./weather";

function Leaf({ b }: { b: UiLeaf }) {
  switch (b.type) {
    case "text":
      return <TextBlock b={b} />;
    case "heading":
      return <HeadingBlock b={b} />;
    case "divider":
      return <hr className="border-border" />;
    case "badges":
      return <BadgesBlock b={b} />;
    case "kv":
      return <KvBlock b={b} />;
    case "stat":
      return <StatBlock b={b} />;
    case "progress":
      return <ProgressBlock b={b} />;
    case "list":
      return <ListBlock b={b} />;
    case "table":
      return <TableBlock b={b} />;
    case "chart":
      return <ChartBlock b={b} />;
    case "contact":
      return <ContactBlock b={b} />;
    case "weather":
      return <WeatherBlock b={b} />;
    case "event":
      return <EventBlock b={b} />;
    case "emails":
      return <EmailsBlock b={b} />;
    case "link":
      return <LinkBlock b={b} />;
    case "image":
      return <ImageBlock b={b} />;
    case "buttons":
      return <ButtonsBlock b={b} />;
    case "form":
      return <FormBlock b={b} />;
    default:
      return null;
  }
}

function Block({ b }: { b: UiBlock }) {
  if (b.type === "card") {
    return (
      <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border p-3.5">
        {b.title || b.subtitle ? (
          <header className="flex items-center gap-2.5">
            {b.icon ? (
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                <UiIcon name={b.icon} />
              </span>
            ) : null}
            <div className="min-w-0">
              {b.title ? <div className="truncate text-[14.5px] font-semibold">{b.title}</div> : null}
              {b.subtitle ? <div className="truncate text-[12.5px] text-muted">{b.subtitle}</div> : null}
            </div>
          </header>
        ) : null}
        {b.children.map((c, i) => (
          <Leaf key={i} b={c} />
        ))}
      </section>
    );
  }
  if (b.type === "columns") {
    return (
      <div className="grid gap-2.5 @md/ui:grid-cols-[repeat(var(--cols),minmax(0,1fr))]" style={{ "--cols": b.children.length } as React.CSSProperties}>
        {b.children.map((c, i) => (
          <Leaf key={i} b={c} />
        ))}
      </div>
    );
  }
  return <Leaf b={b} />;
}

/** How long a live card shows "the bot is on it" after a tap without an update. */
const AWAIT_MS = 45_000;

/** Action the bot still has to handle on a live card (tapped after the last update, not too long ago). */
function useAwaiting(part: UiPart): string | null {
  const last = part.live ? part.last : undefined;
  const open = Boolean(last && (!part.updatedAt || part.updatedAt < last.at));
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !last) return;
    const left = Date.parse(last.at) + AWAIT_MS - Date.now();
    const t = setTimeout(() => setExpired(last.at), Math.max(0, left));
    return () => clearTimeout(t);
  }, [open, last]);
  return open && last && expired !== last.at ? last.action : null;
}

/** Interactive card of a bot message, built from the shared UI library (packages/shared/src/ui.ts). */
export function UiCard({ message, part }: { message: Message; part: UiPart }) {
  const reduce = useReducedMotion();
  const [pending, setPending] = useState<string | null>(null);
  const interactive = message.author.kind === "bot" && !message.id.startsWith("local_");
  const awaiting = useAwaiting(part);
  const answered = part.live ? undefined : part.response;

  const ctx = useMemo<UiActionCtx>(
    () => ({
      messageId: message.id,
      response: answered,
      pending,
      awaiting,
      locked: Boolean(answered) || pending !== null || !interactive,
      act(action: string, values?: UiValues) {
        if (answered || pending) return;
        setPending(action);
        api
          .call("POST /api/messages/:id/ui-action", { params: { id: message.id }, body: { action, ...(values ? { values } : {}) } })
          .then((m) => useApp.getState().upsertMessage(m))
          .catch((err) => toast.error(errorMessage(err)))
          .finally(() => setPending(null));
      },
    }),
    [message.id, answered, pending, awaiting, interactive],
  );

  return (
    <UiActions.Provider value={ctx}>
      <div className="@container/ui w-full max-w-[min(100%,540px)]">
        <div className="flex flex-col gap-2.5 rounded-[22px] border border-border bg-bg p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          {part.blocks.map((b, i) => (
            <motion.div
              key={`${i}:${b.type}`}
              className="min-w-0"
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...ENTER, delay: reduce ? 0 : Math.min(i, 6) * 0.04 }}
            >
              <Block b={b} />
            </motion.div>
          ))}
          <CardFooter part={part} answered={answered} awaiting={awaiting} />
        </div>
      </div>
    </UiActions.Provider>
  );
}

function CardFooter({ part, answered, awaiting }: { part: UiPart; answered: UiPart["response"]; awaiting: string | null }) {
  if (answered) {
    return (
      <div className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
        <CheckCircle2 className="size-3.5" />
        Beantwortet: {answered.label}
      </div>
    );
  }
  if (!part.live && !part.updatedAt) return null;
  return (
    <div className="flex h-4 items-center gap-1.5 px-1 text-[12px] text-muted">
      <AnimatePresence initial={false} mode="wait">
        {awaiting ? (
          <motion.span key="busy" className="inline-flex items-center gap-1.5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <span className="size-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
            Wird aktualisiert…
          </motion.span>
        ) : (
          <motion.span key="idle" className="inline-flex items-center gap-1.5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            {part.live ? <span className="size-1.5 rounded-full bg-fg/60" /> : <RefreshCw className="size-3" />}
            {part.live ? "Live" : "Aktualisiert"}
            {part.updatedAt ? ` · ${new Date(part.updatedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : ""}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
