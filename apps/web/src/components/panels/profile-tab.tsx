"use client";

import type { Bot } from "@bibubots/shared";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BotFields, draftFromBot, type BotDraft } from "@/components/bots/bot-fields";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

export function ProfileTab({ bot }: { bot: Bot }) {
  const router = useRouter();
  const base = useMemo(() => draftFromBot(bot), [bot]);
  const [draft, setDraft] = useState<BotDraft>(base);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Accept remote changes when the user has not edited anything.
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setDraft(base);
  }, [base, dirty]);

  const patch = useCallback((p: Partial<BotDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  }, []);

  const changed = JSON.stringify(draft) !== JSON.stringify(base);

  const save = async () => {
    if (!draft.name.trim()) {
      toast.error("Der Name darf nicht leer sein.");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.call("PATCH /api/bots/:id", {
        params: { id: bot.id },
        body: {
          name: draft.name.trim(),
          role: draft.role.trim(),
          description: draft.description.trim(),
          instructions: draft.instructions,
          appearance: draft.appearance,
          harness: draft.harness,
          model: draft.model || undefined,
          effort: draft.effort ?? null,
          toolGroups: draft.toolGroups,
        },
      });
      useApp.getState().upsertBot(updated);
      setDirty(false);
      toast.success("Gespeichert");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleBotArchived = async () => {
    try {
      const updated = await api.call("PATCH /api/bots/:id", { params: { id: bot.id }, body: { archived: !bot.archivedAt } });
      useApp.getState().upsertBot(updated);
      toast.success(updated.archivedAt ? "Bot archiviert" : "Bot wiederhergestellt");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const toggleIsolated = async (isolated: boolean) => {
    try {
      useApp.getState().upsertBot(await api.call("PATCH /api/bots/:id", { params: { id: bot.id }, body: { isolated } }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.call("DELETE /api/bots/:id", { params: { id: bot.id } });
      const st = useApp.getState();
      st.removeBot(bot.id);
      for (const c of Object.values(st.conversations)) if (c.kind === "direct" && c.botId === bot.id) st.removeConversation(c.id);
      router.push("/");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
      setConfirm(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="scroll-area min-h-0 flex-1 px-4 pt-2 pb-6">
        <BotFields value={draft} onChange={patch} seed={bot.id} narrow />
        <section className="mt-7 space-y-3">
          <h3 className="text-[12px] font-semibold tracking-wide text-muted uppercase">Erweitert</h3>
          <label className="flex items-center justify-between gap-3 rounded-2xl border border-border px-3.5 py-3">
            <span>
              <span className="block text-[13px] font-medium">Eigene Box</span>
              <span className="block text-[12px] text-muted">Der Bot arbeitet isoliert in einem eigenen Container.</span>
            </span>
            <Switch checked={bot.isolated} onCheckedChange={toggleIsolated} />
          </label>
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => void toggleBotArchived()}>
              {bot.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              {bot.archivedAt ? "Bot wiederherstellen" : "Bot archivieren"}
            </Button>
            <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
              <Trash2 className="size-4" /> Bot löschen
            </Button>
          </div>
        </section>
      </div>
      <AnimatePresence>
        {changed ? (
          <motion.div
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 12, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-bg px-4 py-3"
          >
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(base);
                setDirty(false);
              }}
            >
              Verwerfen
            </Button>
            <Button variant="primary" size="sm" loading={saving} onClick={save}>
              Speichern
            </Button>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title={`${bot.name} löschen?`}
        description="Der Bot, sein Chat, sein Gedächtnis und seine Routinen werden entfernt."
        confirmLabel="Löschen"
        danger
        loading={deleting}
        onConfirm={remove}
      />
    </div>
  );
}
