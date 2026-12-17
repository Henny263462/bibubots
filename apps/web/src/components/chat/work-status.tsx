"use client";

import type { Message } from "@bibubots/shared";
import { motion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { cn } from "@/lib/utils";
import { useApp, type Activity } from "@/store/app";
import { currentStepLabel } from "./worklog";

const NO_IDS: string[] = [];

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} und ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} und ${names[2]}`;
  return `${names[0]}, ${names[1]} und ${names.length - 2} weitere`;
}

function statusText(names: string[], act: Activity | undefined, msg: Message | undefined) {
  if (names.length > 1) return `${joinNames(names)} arbeiten …`;
  const name = names[0] ?? "Bot";
  const label = msg ? currentStepLabel(msg.parts) : null;
  if (label && label !== "Denkt nach …" && label !== "Arbeitet …") return `${name} · ${label}`;
  const working = label === "Arbeitet …" || (!label && act === "working");
  return `${name} ${working ? "arbeitet" : "denkt nach"} …`;
}

/** Which bots work in this conversation right now: activity events or a running (streaming) message. */
export function useWorkingBots(conversationId: string) {
  const activity = useApp((s) => s.activity[conversationId]);
  const ids = useApp((s) => s.convMessages[conversationId]?.ids) ?? NO_IDS;
  const running = useApp(
    useShallow((s) =>
      ids
        .slice(-40)
        .map((id) => s.messages[id])
        .filter((m): m is Message => m?.status === "streaming" && m.author.kind === "bot" && !!m.author.id),
    ),
  );
  const botIds = [...new Set([...Object.keys(activity ?? {}), ...running.map((m) => m.author.id!)])];
  return { botIds, activity, running };
}

/**
 * One shimmering status line at the end of the chat while bots work ("Chef · Sucht im Web …").
 * Tap opens the worklog of the running turn.
 */
export function WorkStatus({ conversationId }: { conversationId: string }) {
  const { botIds, activity, running } = useWorkingBots(conversationId);
  const openWorklog = useApp((s) => s.openWorklog);
  const names = useApp(useShallow((s) => botIds.map((id) => s.bots[id]?.name ?? "Bot")));
  if (!botIds.length) return null;
  const first = botIds[0]!;
  const msg = running.find((m) => m.author.id === first);
  const text = statusText(names, activity?.[first], msg);
  const clickable = running.length > 0;
  const Tag = clickable ? motion.button : motion.div;

  return (
    <Tag
      type={clickable ? "button" : undefined}
      onClick={clickable ? () => openWorklog(running.map((m) => m.id)) : undefined}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 2, transition: { duration: 0.12 } }}
      transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
      className={cn(
        "mt-3.5 flex h-7 max-w-full min-w-0 items-center gap-2 self-start rounded-full pr-2.5 text-left",
        clickable && "transition-colors duration-[120ms] hover:bg-hover",
      )}
      aria-live="polite"
      aria-label={clickable ? `${text} – Arbeitsverlauf anzeigen` : text}
    >
      <span className="flex min-w-7 shrink-0 items-center justify-center [&>*+*]:-ml-2.5">
        {botIds.slice(0, 3).map((id) => (
          <span key={id} className="relative inline-flex rounded-full bg-bg ring-2 ring-bg">
            <BotAvatar botId={id} size={botIds.length > 1 ? 20 : 24} animate={botIds.length === 1} />
          </span>
        ))}
      </span>
      <motion.span
        key={text}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="shimmer-text min-w-0 truncate pl-1 text-[13px] leading-5"
      >
        {text}
      </motion.span>
    </Tag>
  );
}
