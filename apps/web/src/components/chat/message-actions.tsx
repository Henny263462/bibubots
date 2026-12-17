"use client";

import type { Message } from "@bibubots/shared";
import { Copy, CornerUpLeft, ListTree, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Emoji } from "@/components/ui/emoji";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { QUICK_REACTIONS } from "@/lib/labels";
import { copyText, errorMessage } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";
import { toggleReaction } from "./reactions";

export function copyMessage(m: Message) {
  const sel = window.getSelection()?.toString();
  void copyText(sel && sel.length > 0 ? sel : partsText(m.parts)).then((ok) => ok && toast.success("Kopiert"));
}

export async function deleteMessage(m: Message) {
  if (m.id.startsWith("local_")) {
    useApp.getState().removeMessage(m.id);
    return;
  }
  try {
    await api.call("DELETE /api/messages/:id", { params: { id: m.id } });
    useApp.getState().removeMessage(m.id);
  } catch (err) {
    toast.error(errorMessage(err));
  }
}

const EMOJI_SPRING = { type: "spring", stiffness: 600, damping: 18 } as const;

/**
 * Right click (long press on touch) on a message: quick reactions on top, then reply, copy, worklog
 * and delete. Nothing appears on hover, so reading and selecting text stays calm.
 */
export function MessageContextMenu({ message, onWorklog, children }: { message: Message; onWorklog?: () => void; children: ReactNode }) {
  const setReplyTo = useApp((s) => s.setReplyTo);
  const meId = useApp((s) => s.user?.id);
  const mine = (e: string) => message.reactions.some((r) => r.emoji === e && r.actor.kind === "user" && r.actor.id === meId);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-[232px]">
        <div className="flex items-center justify-between gap-0.5 px-0.5 pt-0.5 pb-1.5">
          {QUICK_REACTIONS.map((e) => (
            <ContextMenuItem
              key={e}
              onSelect={() => toggleReaction(message, e)}
              aria-label={`Mit ${e} reagieren`}
              className={`size-9 justify-center rounded-full px-0 data-[highlighted]:bg-transparent ${mine(e) ? "bg-surface-2" : ""}`}
            >
              <motion.span whileHover={{ scale: 1.25, y: -1 }} whileTap={{ scale: 0.85 }} transition={EMOJI_SPRING} className="inline-flex">
                <Emoji emoji={e} size={22} />
              </motion.span>
            </ContextMenuItem>
          ))}
        </div>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => setReplyTo(message.conversationId, message.id)}>
          <CornerUpLeft /> Antworten
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => copyMessage(message)}>
          <Copy /> Kopieren
        </ContextMenuItem>
        {onWorklog ? (
          <ContextMenuItem onSelect={onWorklog}>
            <ListTree /> Arbeitsverlauf anzeigen
          </ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem destructive onSelect={() => deleteMessage(message)}>
          <Trash2 /> Löschen
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
