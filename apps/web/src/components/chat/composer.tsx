"use client";

import type { Bot, Conversation } from "@bibubots/shared";
import { ArrowUp, CornerUpLeft, Paperclip, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { HarnessChip } from "@/components/bots/harness-chip";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";
import { AttachmentChip, type AttachmentsApi } from "./composer-attachments";
import { MENTION_RE, MentionList } from "./mention-list";
import { sendMessage } from "./send";

export { useAttachments, type AttachmentsApi, type PendingAttachment } from "./composer-attachments";

// ---------- Composer ----------

export function Composer({ conversation, attachments }: { conversation: Conversation; attachments: AttachmentsApi }) {
  const convId = conversation.id;
  const draft = useApp((s) => s.drafts[convId] ?? "");
  const setDraft = useApp((s) => s.setDraft);
  const replyToId = useApp((s) => s.replyTo[convId] ?? null);
  const setReplyTo = useApp((s) => s.setReplyTo);
  const bot = useApp((s) => (conversation.botId ? s.bots[conversation.botId] : undefined));
  const killSwitch = useApp((s) => s.settings?.killSwitch ?? false);
  const memberBots = useApp(
    useShallow((s) =>
      conversation.kind === "group"
        ? conversation.members.filter((m) => m.kind === "bot").map((m) => s.bots[m.id]).filter((b): b is Bot => !!b)
        : [],
    ),
  );
  const replyTarget = useApp((s) => (replyToId ? s.messages[replyToId] : undefined));
  const replyAuthor = useApp((s) =>
    replyTarget ? (replyTarget.author.kind === "user" ? "dich" : (s.bots[replyTarget.author.id ?? ""]?.name ?? "Bot")) : "",
  );

  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mention, setMention] = useState<{ query: string; index: number } | null>(null);

  // Auto-grow up to ~40% of the viewport.
  const fitHeight = useCallback(() => {
    const ta = taRef.current;
    if (!ta || !ta.clientWidth) return;
    ta.style.height = "0px";
    const max = Math.round(window.innerHeight * 0.4);
    ta.style.height = `${Math.min(ta.scrollHeight, max)}px`;
    ta.style.overflowY = ta.scrollHeight > max ? "auto" : "hidden";
  }, []);
  useLayoutEffect(fitHeight, [draft, fitHeight]);
  // Re-measure when the width changes (mount inside an animating/hidden pane,
  // panel toggles, window resize) — a measurement at width 0 would max it out.
  useEffect(() => {
    const parent = taRef.current?.parentElement;
    if (!parent) return;
    let lastWidth = parent.clientWidth;
    const ro = new ResizeObserver(() => {
      if (parent.clientWidth === lastWidth) return;
      lastWidth = parent.clientWidth;
      fitHeight();
    });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [fitHeight]);

  // Focus when the chat opens (desktop pointers only, so mobile keyboards don't pop up).
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) taRef.current?.focus({ preventScroll: true });
  }, [convId]);

  useEffect(() => {
    if (replyToId) taRef.current?.focus();
  }, [replyToId]);

  const mentionOptions = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return memberBots.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 8);
  }, [mention, memberBots]);

  const updateMention = (value: string, caret: number) => {
    if (conversation.kind !== "group") return;
    const m = MENTION_RE.exec(value.slice(0, caret));
    if (m) setMention((cur) => ({ query: m[2] ?? "", index: cur && cur.query === m[2] ? cur.index : 0 }));
    else setMention(null);
  };

  const pickMention = (b: Bot) => {
    const ta = taRef.current;
    if (!ta) return;
    const caret = ta.selectionStart;
    const before = draft.slice(0, caret).replace(MENTION_RE, (_all, pre: string) => `${pre}@${b.name} `);
    const next = before + draft.slice(caret);
    setDraft(convId, next);
    setMention(null);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(before.length, before.length);
    });
  };

  const uploading = attachments.items.some((a) => a.status === "uploading");
  const ready = attachments.items.filter((a) => a.status === "done" && a.info);
  const canSend = (draft.trim().length > 0 || ready.length > 0) && !uploading;
  const send = () => {
    if (uploading) {
      toast("Anhänge werden noch hochgeladen …");
      return;
    }
    const text = draft.trim();
    if (!text && !ready.length) return;
    const lower = text.toLowerCase();
    const mentions = memberBots.filter((b) => lower.includes(`@${b.name.toLowerCase()}`)).map((b) => b.id);
    sendMessage(convId, {
      text,
      attachments: ready.map((a) => a.info!),
      replyToId,
      mentions,
    });
    setDraft(convId, "");
    setReplyTo(convId, null);
    attachments.clear();
    setMention(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionOptions.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMention({ ...mention, index: (mention.index + 1) % mentionOptions.length });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMention({ ...mention, index: (mention.index - 1 + mentionOptions.length) % mentionOptions.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const b = mentionOptions[mention.index];
        if (b) pickMention(b);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === "Escape" && replyToId) {
      setReplyTo(convId, null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) send();
    }
  };

  // No stop button: like writing to a colleague, a message during a running turn simply joins it
  // (steer harnesses) or is picked up right after.
  const placeholder = `Nachricht an ${conversation.kind === "direct" ? (bot?.name ?? conversation.title) : conversation.title} …`;

  return (
    <div className="shrink-0 px-3 pt-1 pb-3 md:px-6 md:pb-5">
      <div className="relative mx-auto max-w-[780px]">
        <AnimatePresence>
          {mention && mentionOptions.length ? (
            <MentionList bots={mentionOptions} index={mention.index} onPick={pickMention} onHover={(i) => setMention({ ...mention, index: i })} />
          ) : null}
        </AnimatePresence>

        {killSwitch ? (
          <div className="mb-2 rounded-2xl border border-danger/30 bg-danger/8 px-3.5 py-2 text-[12.5px] text-danger">
            Not-Aus ist aktiv. Nachrichten werden gespeichert, aber kein Bot arbeitet.
          </div>
        ) : null}

        <div
          className={cn(
            "rounded-3xl border border-border bg-surface transition-[border-color,background-color,box-shadow] duration-[160ms]",
            "focus-within:border-[color-mix(in_srgb,var(--fg)_22%,var(--border))] focus-within:bg-bg focus-within:shadow-[0_2px_16px_-6px_rgba(0,0,0,0.12)]",
          )}
        >
          <AnimatePresence initial={false}>
            {replyToId ? (
              <motion.div
                key="reply"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <div className="flex items-center gap-2 px-4 pt-3 text-[12.5px]">
                  <CornerUpLeft className="size-3.5 shrink-0 text-muted" />
                  <span className="shrink-0 text-muted">Antwort an {replyAuthor}</span>
                  <span className="min-w-0 flex-1 truncate">{replyTarget ? partsText(replyTarget.parts) || "Anhang" : ""}</span>
                  <button onClick={() => setReplyTo(convId, null)} aria-label="Antwort entfernen" className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg">
                    <X className="size-3.5" />
                  </button>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {attachments.items.length ? (
            <div className="no-scrollbar flex gap-2 overflow-x-auto px-3 pt-3 pb-0.5">
              <AnimatePresence initial={false}>
                {attachments.items.map((a) => (
                  <AttachmentChip key={a.id} item={a} onRemove={() => attachments.remove(a.id)} onRetry={() => attachments.retry(a.id)} />
                ))}
              </AnimatePresence>
            </div>
          ) : null}

          <div className="relative">
            <textarea
              ref={taRef}
              rows={1}
              value={draft}
              aria-label={placeholder}
              onChange={(e) => {
                setDraft(convId, e.target.value);
                updateMention(e.target.value, e.target.selectionStart);
              }}
              onSelect={(e) => updateMention(e.currentTarget.value, e.currentTarget.selectionStart)}
              onBlur={() => setTimeout(() => setMention(null), 120)}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files);
                if (files.length) {
                  e.preventDefault();
                  attachments.add(files);
                }
              }}
              className="block max-h-[40vh] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-[1.5]"
            />
            {/* Own placeholder: always one line, ellipsized – a native one wraps and gets cut mid-word. */}
            {!draft ? (
              <span aria-hidden className="pointer-events-none absolute inset-x-4 top-3.5 truncate text-[15px] leading-[1.5] text-muted/80">
                {placeholder}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1 px-2 pt-1 pb-2">
            <Tooltip content="Datei anhängen">
              <button
                onClick={() => fileRef.current?.click()}
                aria-label="Datei anhängen"
                className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-fg"
              >
                <Paperclip className="size-[17px]" />
              </button>
            </Tooltip>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                attachments.add(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            {bot ? <HarnessChip bot={bot} /> : null}
            <div className="flex-1" />
            <SendButton disabled={!canSend} onSend={send} />
          </div>
        </div>
      </div>
    </div>
  );
}

function SendButton({ disabled, onSend }: { disabled: boolean; onSend: () => void }) {
  return (
    <Tooltip content="Senden (Enter)">
      <motion.button
        aria-label="Senden"
        disabled={disabled}
        onClick={onSend}
        whileTap={disabled ? undefined : { scale: 0.94 }}
        className={cn(
          "inline-flex size-9 items-center justify-center rounded-full transition-colors duration-[120ms]",
          disabled ? "bg-surface-2 text-muted" : "bg-accent text-accent-fg",
        )}
      >
        <ArrowUp className="size-[18px]" strokeWidth={2.25} />
      </motion.button>
    </Tooltip>
  );
}
