"use client";

import type { Bot } from "@bibubots/shared";
import { useState } from "react";
import { SectionTitle } from "../panel-ui";
import { AdvancedCard } from "./advanced-card";
import { AppearanceCard, BehaviorCard, GeneralCard, ModelCard } from "./profile-cards";
import { ProfileOverview } from "./profile-overview";
import { SaveBar } from "./save-bar";
import { useProfileDraft, type DraftSection } from "./use-profile-draft";

type CardId = "general" | "appearance" | "behavior" | "model" | "advanced";

/** Overview on top, then collapsible setting cards that edit in place; one shared save bar. */
export function ProfileTab({ bot }: { bot: Bot }) {
  const { draft, patch, changed, sectionChanged, discard, save, saving } = useProfileDraft(bot);
  const [open, setOpen] = useState<Set<CardId>>(() => new Set());

  const card = (id: CardId, section: DraftSection) => ({
    draft,
    patch,
    open: open.has(id),
    changed: sectionChanged(section),
    onOpenChange: (v: boolean) =>
      setOpen((s) => {
        const next = new Set(s);
        if (v) next.add(id);
        else next.delete(id);
        return next;
      }),
  });

  return (
    <div className="relative h-full">
      <div className="scroll-area h-full px-4 pt-4 pb-24">
        <div className="mx-auto w-full max-w-[728px]">
          <ProfileOverview bot={bot} />
          <SectionTitle className="mt-6 mb-2">Einstellungen</SectionTitle>
          <div className="space-y-2">
            <GeneralCard {...card("general", "general")} />
            <BehaviorCard {...card("behavior", "behavior")} />
            <AppearanceCard {...card("appearance", "appearance")} seed={bot.id} />
            <ModelCard {...card("model", "model")} />
            <AdvancedCard {...card("advanced", "tools")} bot={bot} />
          </div>
        </div>
      </div>
      <SaveBar show={changed} saving={saving} onDiscard={discard} onSave={() => void save()} />
    </div>
  );
}
