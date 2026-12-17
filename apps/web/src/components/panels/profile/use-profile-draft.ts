"use client";

import type { Bot } from "@bibubots/shared";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { draftFromBot, type BotDraft } from "@/components/bots/bot-draft";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

export type DraftSection = "general" | "appearance" | "behavior" | "model" | "tools";

const SECTION_KEYS: Record<DraftSection, (keyof BotDraft)[]> = {
  general: ["name", "role", "description"],
  appearance: ["appearance"],
  behavior: ["instructions"],
  model: ["harness", "model", "effort"],
  tools: ["toolGroups"],
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Local edit buffer for the profile tab. Accepts remote changes while nothing is edited. */
export function useProfileDraft(bot: Bot) {
  const base = useMemo(() => draftFromBot(bot), [bot]);
  const [draft, setDraft] = useState<BotDraft>(base);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Adopt a new base during render (React's "adjust state on prop change" pattern).
  const [prevBase, setPrevBase] = useState(base);
  if (prevBase !== base) {
    setPrevBase(base);
    if (!dirty) setDraft(base);
  }

  const patch = useCallback((p: Partial<BotDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  }, []);

  const changed = !same(draft, base);
  const sectionChanged = (s: DraftSection) => SECTION_KEYS[s].some((k) => !same(draft[k], base[k]));

  const discard = () => {
    setDraft(base);
    setDirty(false);
  };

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

  return { draft, patch, changed, sectionChanged, discard, save, saving };
}
