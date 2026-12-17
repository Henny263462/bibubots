"use client";

import type { Bot } from "@bibubots/shared";
import { Brain, CalendarClock, ChevronLeft, Cpu, IdCard, MessageSquareText, Palette, SlidersHorizontal, Sparkles } from "lucide-react";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { ModelChip } from "@/components/panels/panel-header";
import { MemoryTab } from "@/components/panels/memory-tab";
import { SaveBar } from "@/components/panels/profile/save-bar";
import { useProfileDraft } from "@/components/panels/profile/use-profile-draft";
import { RoutinesTab } from "@/components/panels/routines-tab";
import { SkillsTab } from "@/components/panels/skills-tab";
import { IconButton } from "@/components/ui/icon-button";
import { SectionDialog, type SectionDef } from "@/components/ui/section-dialog";
import { useLast } from "@/lib/use-last";
import { useApp, type BotSettingsTab } from "@/store/app";
import { AdvancedSection, AppearanceSection, BehaviorSection, GeneralSection, ModelSection } from "./bot-profile-sections";

const SECTIONS: SectionDef<BotSettingsTab>[] = [
  { id: "general", label: "Allgemein", icon: IdCard, layout: "fill", keywords: "name rolle beschreibung status" },
  { id: "behavior", label: "Verhalten", icon: MessageSquareText, layout: "fill", keywords: "anweisungen ton aufgaben prompt" },
  { id: "appearance", label: "Aussehen", icon: Palette, layout: "fill", keywords: "avatar farbe bild" },
  { id: "model", label: "Modell", icon: Cpu, layout: "fill", keywords: "harness claude codex denken effort" },
  { id: "advanced", label: "Erweitert", icon: SlidersHorizontal, layout: "fill", keywords: "box archivieren löschen isoliert" },
  { id: "memory", label: "Gedächtnis", icon: Brain, layout: "fill", group: "knowledge", keywords: "erinnerungen merken gemeinsam" },
  { id: "routines", label: "Routinen", icon: CalendarClock, layout: "fill", group: "knowledge", keywords: "zeitplan cron morgens wiederholen" },
  { id: "skills", label: "Skills", icon: Sparkles, layout: "fill", group: "knowledge", keywords: "abläufe anleitungen fähigkeiten" },
];

const GROUP_LABELS = { knowledge: "Wissen & Abläufe" };

function Identity({ botId }: { botId: string }) {
  const bot = useApp((s) => s.bots[botId]);
  if (!bot) return null;
  return (
    <div className="flex items-center gap-3 px-4 pt-4 pb-1">
      <BotAvatar botId={botId} size={44} statusDot />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14.5px] leading-5 font-semibold">{bot.name}</div>
        <div className="mt-1 flex min-w-0">
          <ModelChip bot={bot} />
        </div>
      </div>
    </div>
  );
}

/** Tab bodies. Keyed by bot id so the shared draft (one save bar for all profile tabs) survives tab switches. */
function BotSettingsBody({ bot, tab }: { bot: Bot; tab: BotSettingsTab }) {
  const { draft, patch, changed, discard, save, saving } = useProfileDraft(bot);
  const props = { bot, draft, patch };

  const profile =
    tab === "general" ? (
      <GeneralSection {...props} />
    ) : tab === "behavior" ? (
      <BehaviorSection {...props} />
    ) : tab === "appearance" ? (
      <AppearanceSection {...props} />
    ) : tab === "model" ? (
      <ModelSection {...props} />
    ) : tab === "advanced" ? (
      <AdvancedSection bot={bot} />
    ) : null;

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col md:px-4 md:pt-3">
      {profile ? (
        <div className="scroll-area h-full px-4 pt-4 pb-24">
          <div className="mx-auto w-full max-w-[728px]">{profile}</div>
        </div>
      ) : tab === "memory" ? (
        <MemoryTab botId={bot.id} />
      ) : tab === "routines" ? (
        <RoutinesTab botId={bot.id} />
      ) : (
        <SkillsTab botId={bot.id} />
      )}
      <SaveBar show={changed} saving={saving} onDiscard={discard} onSave={() => void save()} />
    </div>
  );
}

/** Settings of one bot, one tab per area, in the same layout as the app settings. */
export function BotSettingsDialog() {
  const open = useApp((s) => s.botSettings);
  const state = useLast(open);
  const bot = useApp((s) => (state ? s.bots[state.botId] : undefined));
  const openBotSettings = useApp((s) => s.openBotSettings);
  const openGroupSettings = useApp((s) => s.openGroupSettings);
  const tab = state?.tab ?? "general";
  const fromGroupId = state?.fromGroupId;

  const back = fromGroupId ? (
    <IconButton label="Zurück zur Gruppe" onClick={() => openGroupSettings(fromGroupId, "members")}>
      <ChevronLeft />
    </IconButton>
  ) : null;

  return (
    <SectionDialog
      open={!!open && !!bot}
      onClose={() => openBotSettings(null)}
      title={bot?.name ?? "Bot"}
      headerLeading={back}
      sections={SECTIONS}
      groupLabels={GROUP_LABELS}
      current={tab}
      onSelect={(t) => state && openBotSettings(state.botId, t, { fromGroupId })}
      layoutId="bot-settings-tab"
      searchLabel="Bot-Einstellungen durchsuchen"
      navTop={state ? <Identity botId={state.botId} /> : null}
    >
      {bot ? <BotSettingsBody key={bot.id} bot={bot} tab={tab} /> : null}
    </SectionDialog>
  );
}
