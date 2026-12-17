"use client";

import type { Message } from "@bibubots/shared";
import { Copy, CornerUpLeft, ListTree, MoreHorizontal, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/menu";
import { Emoji } from "@/components/ui/emoji";
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { QUICK_REACTIONS } from "@/lib/labels";
import { cn, copyText, errorMessage } from "@/lib/utils";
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

export function HoverBar({ message, side, onWorklog }: { message: Message; side: "left" | "right"; onWorklog?: () => void }) {
  const setReplyTo = useApp((s) => s.setReplyTo);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={cn(
        "pointer-events-none absolute -top-[30px] z-20 flex translate-y-0.5 items-center gap-0.5 rounded-full border border-border bg-bg p-1 opacity-0 shadow-pop transition-[opacity,translate] duration-[140ms] ease-out",
        "group-hover/msg:pointer-events-auto group-hover/msg:translate-y-0 group-hover/msg:opacity-100 [@media(hover:none)]:hidden",
        menuOpen && "pointer-events-auto translate-y-0 opacity-100",
        side === "right" ? "right-1" : "left-10",
      )}
    >
      {QUICK_REACTIONS.map((e) => (
        <motion.button
          key={e}
          type="button"
          aria-label={`Mit ${e} reagieren`}
          onClick={() => toggleReaction(message, e)}
          whileHover={{ scale: 1.22, y: -1 }}
          whileTap={{ scale: 0.88 }}
          transition={EMOJI_SPRING}
          className="inline-flex size-8 items-center justify-center rounded-full"
        >
          <Emoji emoji={e} size={22} />
        </motion.button>
      ))}
      <span className="mx-0.5 h-5 w-px bg-border" />
      <Tooltip content="Antworten">
        <button onClick={() => setReplyTo(message.conversationId, message.id)} className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg" aria-label="Antworten">
          <CornerUpLeft className="size-4" />
        </button>
      </Tooltip>
      <Dropdown open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownTrigger asChild>
          <button className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg" aria-label="Mehr">
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownTrigger>
        <DropdownContent align={side === "right" ? "end" : "start"}>
          <DropdownItem onSelect={() => copyMessage(message)}>
            <Copy /> Kopieren
          </DropdownItem>
          <DropdownItem onSelect={() => setReplyTo(message.conversationId, message.id)}>
            <CornerUpLeft /> Antworten
          </DropdownItem>
          {onWorklog ? (
            <DropdownItem onSelect={onWorklog}>
              <ListTree /> Arbeitsverlauf anzeigen
            </DropdownItem>
          ) : null}
          <DropdownSeparator />
          <DropdownItem destructive onSelect={() => deleteMessage(message)}>
            <Trash2 /> Löschen
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
    </div>
  );
}

