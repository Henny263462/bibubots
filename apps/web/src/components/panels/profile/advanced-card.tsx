"use client";

import type { Bot } from "@bibubots/shared";
import { Archive, ArchiveRestore, SlidersHorizontal, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ToolGroupPicker } from "@/components/bots/bot-fields";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import type { CardProps } from "./profile-cards";
import { SettingCard } from "./setting-card";

function SubTitle({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-[12.5px] font-medium text-muted">{children}</div>;
}

/** Tool groups (part of the draft), plus immediate actions: own box, archive, delete. */
export function AdvancedCard({ bot, draft, patch, ...card }: CardProps & { bot: Bot }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const patchBot = async (body: { archived?: boolean; isolated?: boolean }, success?: (b: Bot) => string) => {
    try {
      const updated = await api.call("PATCH /api/bots/:id", { params: { id: bot.id }, body });
      useApp.getState().upsertBot(updated);
      if (success) toast.success(success(updated));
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
    <>
      <SettingCard {...card} icon={<SlidersHorizontal />} title="Erweitert" summary="Werkzeuge, eigene Box, archivieren">
        <div className="space-y-4">
          <div>
            <SubTitle>Werkzeuge</SubTitle>
            <ToolGroupPicker value={draft.toolGroups} onChange={(toolGroups) => patch({ toolGroups })} narrow />
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2.5">
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">Eigene Box</span>
              <span className="block text-[12px] text-muted">Arbeitet isoliert in einem eigenen Container.</span>
            </span>
            <Switch checked={bot.isolated} onCheckedChange={(isolated) => void patchBot({ isolated })} />
          </label>
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void patchBot({ archived: !bot.archivedAt }, (u) => (u.archivedAt ? "Bot archiviert" : "Bot wiederhergestellt"))}
            >
              {bot.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              {bot.archivedAt ? "Wiederherstellen" : "Archivieren"}
            </Button>
            <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
              <Trash2 className="size-4" /> Löschen
            </Button>
          </div>
        </div>
      </SettingCard>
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
    </>
  );
}
