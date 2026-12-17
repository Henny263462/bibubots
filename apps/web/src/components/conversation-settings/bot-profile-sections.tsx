"use client";

import type { Bot } from "@bibubots/shared";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AvatarEditor } from "@/components/bots/avatar-editor";
import type { BotDraft } from "@/components/bots/bot-draft";
import { GeneralFields, HarnessModelFields, InstructionsField } from "@/components/bots/bot-fields";
import { Row } from "@/components/layout/page";
import { ProfileOverview } from "@/components/panels/profile/profile-overview";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

/** Bodies of the bot settings tabs that edit the shared draft (one save bar for all of them). */

export interface DraftProps {
  bot: Bot;
  draft: BotDraft;
  patch: (p: Partial<BotDraft>) => void;
}

function Head({ title, description }: { title: string; description: ReactNode }) {
  return (
    <div className="mb-5">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <p className="mt-0.5 text-[13px] text-muted">{description}</p>
    </div>
  );
}

export function GeneralSection({ bot, draft, patch }: DraftProps) {
  return (
    <>
      <Head title="Allgemein" description="Name, Rolle und wofür der Bot da ist." />
      <div className="space-y-6">
        <GeneralFields value={draft} onChange={patch} />
        <ProfileOverview bot={bot} compact />
      </div>
    </>
  );
}

export function BehaviorSection({ draft, patch }: DraftProps) {
  return (
    <>
      <Head title="Verhalten" description="Anweisungen, die der Bot bei jeder Runde mitbekommt: Aufgaben, Ton, was er darf und was nicht." />
      <InstructionsField value={draft} onChange={patch} showLabel={false} autoFocus={!draft.instructions.trim()} />
    </>
  );
}

export function AppearanceSection({ bot, draft, patch }: DraftProps) {
  return (
    <>
      <Head title="Aussehen" description="So sieht der Bot im Chat aus." />
      <AvatarEditor value={draft.appearance} onChange={(appearance) => patch({ appearance })} seed={bot.id} />
    </>
  );
}

export function ModelSection({ draft, patch }: DraftProps) {
  return (
    <>
      <Head title="Modell" description="Mit welchem Harness und Modell der Bot arbeitet. Jeder Bot kann alle Werkzeuge nutzen." />
      <HarnessModelFields value={draft} onChange={patch} />
    </>
  );
}

/** Immediate actions (not part of the draft): own box, archive, delete. */
export function AdvancedSection({ bot }: { bot: Bot }) {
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
      st.openBotSettings(null);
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
      <Head title="Erweitert" description="Box, Archiv und Löschen. Änderungen gelten sofort." />
      <div className="space-y-3">
        <Row title="Eigene Box" description="Arbeitet isoliert in einem eigenen Container, mit eigenen Dateien und eigenem Browser.">
          <Switch checked={bot.isolated} onCheckedChange={(isolated) => void patchBot({ isolated })} />
        </Row>
        <Row
          title={bot.archivedAt ? "Archiviert" : "Archivieren"}
          description={bot.archivedAt ? "Der Bot schläft und taucht nicht in der Liste auf." : "Der Bot schläft, Chat und Gedächtnis bleiben erhalten."}
        >
          <Button variant="outline" size="sm" onClick={() => void patchBot({ archived: !bot.archivedAt }, (u) => (u.archivedAt ? "Bot archiviert" : "Bot wiederhergestellt"))}>
            {bot.archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
            {bot.archivedAt ? "Wiederherstellen" : "Archivieren"}
          </Button>
        </Row>
        <Row title="Löschen" description="Entfernt Bot, Chat, Gedächtnis und Routinen endgültig.">
          <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" /> Löschen
          </Button>
        </Row>
      </div>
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
