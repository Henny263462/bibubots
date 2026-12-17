"use client";

import type { Message, Reaction } from "@bibubots/shared";
import * as Popover from "@radix-ui/react-popover";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Emoji } from "@/components/ui/emoji";
import { api } from "@/lib/api";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

function isMine(r: Reaction, meId: string | undefined) {
  return r.actor.kind === "user" && r.actor.id === meId;
}

/** Distinct emoji in order of first use. */
function distinctEmoji(reactions: Reaction[]) {
  return [...new Set(reactions.map((r) => r.emoji))];
}

export async function toggleReaction(message: Message, emoji: string) {
  const st = useApp.getState();
  const me = st.user;
  if (!me || message.id.startsWith("local_")) return;
  const mine = message.reactions.some((r) => r.emoji === emoji && isMine(r, me.id));
  const optimistic = mine
    ? message.reactions.filter((r) => !(r.emoji === emoji && isMine(r, me.id)))
    : [...message.reactions, { emoji, actor: { kind: "user" as const, id: me.id } }];
  st.upsertMessage({ ...message, reactions: optimistic });
  try {
    const reactions = await api.call("POST /api/messages/:id/reactions", { params: { id: message.id }, body: { emoji } });
    const cur = useApp.getState().messages[message.id];
    if (cur) useApp.getState().upsertMessage({ ...cur, reactions });
  } catch (err) {
    const cur = useApp.getState().messages[message.id];
    if (cur) useApp.getState().upsertMessage({ ...cur, reactions: message.reactions });
    toast.error(errorMessage(err));
  }
}

const POP = { type: "spring", stiffness: 520, damping: 17, mass: 0.6 } as const;

/**
 * One pill overlapping the bottom edge of the message's last bubble (iMessage/WhatsApp).
 * Tap: removes my only reaction, otherwise lists who reacted.
 */
export function ReactionPill({ message, side }: { message: Message; side: "left" | "right" }) {
  const meId = useApp((s) => s.user?.id);
  const bots = useApp((s) => s.bots);
  const [open, setOpen] = useState(false);
  const emoji = distinctEmoji(message.reactions);
  const total = message.reactions.length;
  const onlyMine = total === 1 && isMine(message.reactions[0]!, meId);
  const entries = message.reactions
    .map((r) => ({
      emoji: r.emoji,
      mine: isMine(r, meId),
      name: r.actor.kind === "user" ? (isMine(r, meId) ? "Du" : "Person") : (bots[r.actor.id]?.name ?? "Bot"),
    }))
    .sort((a, b) => Number(b.mine) - Number(a.mine));

  return (
    <div className={cn("absolute bottom-0 z-[2] translate-y-[72%]", side === "left" ? "left-2.5" : "right-2.5")}>
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.12 } }}
        transition={POP}
        className={side === "left" ? "origin-bottom-left" : "origin-bottom-right"}
      >
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onlyMine) {
                  e.preventDefault();
                  void toggleReaction(message, message.reactions[0]!.emoji);
                }
              }}
              aria-label={onlyMine ? "Reaktion entfernen" : `${total} ${total === 1 ? "Reaktion" : "Reaktionen"} anzeigen`}
              className="inline-flex h-6 items-center gap-px rounded-full border border-border bg-bg pr-1.5 pl-1 shadow-[0_1px_3px_rgba(0,0,0,0.1)] ring-2 ring-bg transition-colors duration-[120ms] hover:bg-surface"
            >
              <AnimatePresence initial={false} mode="popLayout">
                {emoji.slice(0, 3).map((e) => (
                  <motion.span key={e} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={POP} className="inline-flex">
                    <Emoji emoji={e} size={18} />
                  </motion.span>
                ))}
              </AnimatePresence>
              {total > 1 ? <span className="pl-0.5 text-[11.5px] font-medium text-muted tabular-nums">{total}</span> : null}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align={side === "left" ? "start" : "end"}
              sideOffset={8}
              collisionPadding={8}
              onClick={(e) => e.stopPropagation()}
              className="anim-pop z-[75] max-h-72 min-w-[200px] overflow-y-auto rounded-2xl border border-border bg-bg p-1.5 shadow-pop select-none"
            >
              <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">Reaktionen</div>
              {entries.map((e, i) =>
                e.mine ? (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      void toggleReaction(message, e.emoji);
                    }}
                    className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13.5px] transition-colors duration-[120ms] hover:bg-hover"
                  >
                    <Emoji emoji={e.emoji} size={22} />
                    <span className="min-w-0 flex-1 truncate font-medium">Du</span>
                    <span className="text-[11.5px] text-muted">Entfernen</span>
                  </button>
                ) : (
                  <div key={i} className="flex h-10 items-center gap-2.5 px-2.5 text-[13.5px]">
                    <Emoji emoji={e.emoji} size={22} />
                    <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  </div>
                ),
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </motion.div>
    </div>
  );
}

