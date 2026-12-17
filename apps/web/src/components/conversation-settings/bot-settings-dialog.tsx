"use client";

import { Brain, CalendarClock, ChevronLeft, Sparkles, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { ModelChip } from "@/components/panels/panel-header";
import { MemoryTab } from "@/components/panels/memory-tab";
import { ProfileTab } from "@/components/panels/profile/profile-tab";
import { RoutinesTab } from "@/components/panels/routines-tab";
import { SkillsTab } from "@/components/panels/skills-tab";
import { IconButton } from "@/components/ui/icon-button";
import { SectionDialog, type SectionDef } from "@/components/ui/section-dialog";
import { useLast } from "@/lib/use-last";
import { useApp, type BotSettingsTab } from "@/store/app";

const SECTIONS: SectionDef<BotSettingsTab>[] = [
  { id: "profile", label: "Profil", icon: UserRound, layout: "fill", keywords: "name rolle beschreibung aussehen avatar modell verhalten werkzeuge erweitert" },
  { id: "memory", label: "Gedächtnis", icon: Brain, layout: "fill", keywords: "erinnerungen merken gemeinsam" },
  { id: "routines", label: "Routinen", icon: CalendarClock, layout: "fill", keywords: "zeitplan cron morgens wiederholen" },
  { id: "skills", label: "Skills", icon: Sparkles, layout: "fill", keywords: "abläufe anleitungen fähigkeiten" },
];

/** Full content area; the tab bodies scroll on their own and centre their content (max 760 px). */
function Column({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-0 w-full flex-col md:px-4 md:pt-3">{children}</div>;
}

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

/** Settings of one bot (profile, memory, routines, skills) in the same layout as the app settings. */
export function BotSettingsDialog() {
  const open = useApp((s) => s.botSettings);
  const state = useLast(open);
  const bot = useApp((s) => (state ? s.bots[state.botId] : undefined));
  const openBotSettings = useApp((s) => s.openBotSettings);
  const openGroupSettings = useApp((s) => s.openGroupSettings);
  const tab = state?.tab ?? "profile";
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
      current={tab}
      onSelect={(t) => state && openBotSettings(state.botId, t, { fromGroupId })}
      layoutId="bot-settings-tab"
      searchLabel="Bot-Einstellungen durchsuchen"
      navTop={state ? <Identity botId={state.botId} /> : null}
    >
      {bot ? (
        <Column>
          {tab === "profile" ? (
            <ProfileTab key={bot.id} bot={bot} />
          ) : tab === "memory" ? (
            <MemoryTab botId={bot.id} />
          ) : tab === "routines" ? (
            <RoutinesTab botId={bot.id} />
          ) : (
            <SkillsTab botId={bot.id} />
          )}
        </Column>
      ) : null}
    </SectionDialog>
  );
}
