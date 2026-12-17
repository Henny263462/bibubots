"use client";

import { IdCard, MessageSquareText } from "lucide-react";
import { AvatarEditor } from "@/components/bots/avatar-editor";
import { AvatarSvg } from "@/components/bots/bot-avatar";
import type { BotDraft } from "@/components/bots/bot-draft";
import { GeneralFields, HarnessModelFields, InstructionsField } from "@/components/bots/bot-fields";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { AVATAR_LABELS } from "@/lib/labels";
import { useModelSummary } from "../panel-header";
import { SettingCard } from "./setting-card";

export interface CardProps {
  draft: BotDraft;
  patch: (p: Partial<BotDraft>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changed: boolean;
}

export function GeneralCard({ draft, patch, ...card }: CardProps) {
  return (
    <SettingCard {...card} icon={<IdCard />} title="Allgemein" summary={<span className="block truncate">{[draft.name || "Ohne Namen", draft.role].filter(Boolean).join(" · ")}</span>}>
      <GeneralFields value={draft} onChange={patch} narrow />
    </SettingCard>
  );
}

export function AppearanceCard({ draft, patch, seed, ...card }: CardProps & { seed: string }) {
  const a = draft.appearance;
  const summary = [AVATAR_LABELS.body[a.body as keyof typeof AVATAR_LABELS.body], AVATAR_LABELS.accessory[a.accessory as keyof typeof AVATAR_LABELS.accessory]]
    .filter(Boolean)
    .join(" · ");
  return (
    <SettingCard {...card} icon={<AvatarSvg appearance={a} size={22} animate={false} seed={seed} />} title="Aussehen" summary={<span className="block truncate">{summary}</span>}>
      <AvatarEditor value={a} onChange={(appearance) => patch({ appearance })} seed={seed} compact />
    </SettingCard>
  );
}

export function BehaviorCard({ draft, patch, open, ...card }: CardProps) {
  const text = draft.instructions.trim();
  return (
    <SettingCard
      {...card}
      open={open}
      icon={<MessageSquareText />}
      title="Verhalten"
      summary={
        open ? (
          <span className="block truncate">Wird bei jeder Runde mitgegeben.</span>
        ) : (
          <span className="line-clamp-2 whitespace-pre-line">{text || "Noch keine Anweisungen."}</span>
        )
      }
    >
      <InstructionsField value={draft} onChange={patch} showLabel={false} autoFocus={!text} />
    </SettingCard>
  );
}

export function ModelCard({ draft, patch, ...card }: CardProps) {
  const s = useModelSummary(draft);
  return (
    <SettingCard {...card} icon={<HarnessLogo harnessId={draft.harness} size={16} className="text-fg" />} title="Modell" summary={<span className="block truncate">{s.full}</span>}>
      <HarnessModelFields value={draft} onChange={patch} narrow />
    </SettingCard>
  );
}
