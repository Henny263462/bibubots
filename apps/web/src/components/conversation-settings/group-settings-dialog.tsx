"use client";

import { Settings2, Users } from "lucide-react";
import { GroupAvatar } from "@/components/bots/bot-avatar";
import { SectionDialog, type SectionDef } from "@/components/ui/section-dialog";
import { useLast } from "@/lib/use-last";
import { useApp, type GroupSettingsTab } from "@/store/app";
import { GroupGeneral, GroupMembers } from "./group-sections";

const SECTIONS: SectionDef<GroupSettingsTab>[] = [
  { id: "general", label: "Allgemein", icon: Settings2, keywords: "name antworten erwähnung stumm löschen" },
  { id: "members", label: "Mitglieder", icon: Users, keywords: "bots hinzufügen entfernen" },
];

/** Settings of a group chat, in the same layout as the app settings. */
export function GroupSettingsDialog() {
  const open = useApp((s) => s.groupSettings);
  const state = useLast(open);
  const conv = useApp((s) => (state ? s.conversations[state.conversationId] : undefined));
  const openGroupSettings = useApp((s) => s.openGroupSettings);
  const tab = state?.tab ?? "general";
  const memberIds = conv?.members.filter((m) => m.kind === "bot").map((m) => m.id) ?? [];

  return (
    <SectionDialog
      open={!!open && conv?.kind === "group"}
      onClose={() => openGroupSettings(null)}
      title={conv?.title ?? "Gruppe"}
      sections={SECTIONS}
      current={tab}
      onSelect={(t) => state && openGroupSettings(state.conversationId, t)}
      layoutId="group-settings-tab"
      searchLabel="Gruppen-Einstellungen durchsuchen"
      navTop={
        conv ? (
          <div className="flex items-center gap-3 px-4 pt-4 pb-1">
            <GroupAvatar botIds={memberIds} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] leading-5 font-semibold">{conv.title}</div>
              <div className="truncate text-[12.5px] text-muted">
                Gruppe · {memberIds.length} {memberIds.length === 1 ? "Bot" : "Bots"}
              </div>
            </div>
          </div>
        ) : null
      }
    >
      {conv ? tab === "general" ? <GroupGeneral key={conv.id} conversation={conv} /> : <GroupMembers conversation={conv} /> : null}
    </SectionDialog>
  );
}
