"use client";

import type { Conversation, RouteBody } from "@bibubots/shared";
import { Check, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { SettingsSection } from "@/components/layout/page";
import { HoverActions, ListRow } from "@/components/panels/panel-ui";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { IconButton } from "@/components/ui/icon-button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/menu";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

type WakeMode = Conversation["settings"]["wakeMode"];

function useUpdateGroup(c: Conversation) {
  const upsert = useApp((s) => s.upsertConversation);
  return async (body: RouteBody<"PATCH /api/conversations/:id">) => {
    try {
      upsert(await api.call("PATCH /api/conversations/:id", { params: { id: c.id }, body }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
}

/** Name, when bots answer, mute, delete. */
export function GroupGeneral({ conversation: c }: { conversation: Conversation }) {
  const router = useRouter();
  const update = useUpdateGroup(c);
  const [title, setTitle] = useState(c.title);
  const [confirm, setConfirm] = useState(false);

  const [prevTitle, setPrevTitle] = useState(c.title);
  if (prevTitle !== c.title) {
    setPrevTitle(c.title);
    setTitle(c.title);
  }

  const remove = async () => {
    try {
      await api.call("DELETE /api/conversations/:id", { params: { id: c.id } });
      const s = useApp.getState();
      s.openGroupSettings(null);
      s.removeConversation(c.id);
      router.push("/");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <SettingsSection title="Gruppe">
        <Field label="Name">
          <div className="flex gap-2">
            <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && title.trim() && title !== c.title && update({ title: title.trim() })} />
            {title.trim() && title !== c.title ? (
              <Button variant="primary" size="icon" aria-label="Speichern" onClick={() => update({ title: title.trim() })} className="h-10 w-10">
                <Check className="size-4" />
              </Button>
            ) : null}
          </div>
        </Field>
      </SettingsSection>

      <SettingsSection title="Wann antworten Bots?" description="Bei Erwähnung antwortet nur, wen du mit @Name ansprichst.">
        <Segmented<WakeMode>
          value={c.settings.wakeMode}
          onChange={(wakeMode) => update({ settings: { wakeMode } })}
          className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: "mention", label: "Bei Erwähnung" },
            { value: "all", label: "Alle lesen alles" },
          ]}
        />
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3">
          <span className="min-w-0">
            <span className="block text-[13.5px] font-medium">Stummgeschaltet</span>
            <span className="block text-[12.5px] text-muted">Keine Benachrichtigungen aus dieser Gruppe.</span>
          </span>
          <Switch checked={c.settings.muted} onCheckedChange={(muted) => update({ settings: { muted } })} />
        </label>
      </SettingsSection>

      <div className="border-t border-border pt-4">
        <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
          <Trash2 className="size-4" /> Gruppe löschen
        </Button>
      </div>
      <Confirm open={confirm} onOpenChange={setConfirm} title={`Gruppe „${c.title}“ löschen?`} description="Der Verlauf wird entfernt. Die Bots bleiben erhalten." confirmLabel="Löschen" danger onConfirm={remove} />
    </>
  );
}

/** Member bots: add, remove, open a bot's settings. */
export function GroupMembers({ conversation: c }: { conversation: Conversation }) {
  const bots = useApp((s) => s.bots);
  const openBotSettings = useApp((s) => s.openBotSettings);
  const update = useUpdateGroup(c);
  const memberIds = c.members.filter((m) => m.kind === "bot").map((m) => m.id);
  const others = Object.values(bots).filter((b) => !memberIds.includes(b.id) && !b.archivedAt);

  return (
    <SettingsSection title={`Mitglieder (${memberIds.length})`} description="Tippe auf einen Bot, um seine Einstellungen zu öffnen.">
      {others.length ? (
        <div className="flex justify-end">
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="sm" variant="outline">
                <Plus className="size-3.5" /> Bot hinzufügen
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              {others.map((b) => (
                <DropdownItem key={b.id} onSelect={() => update({ botIds: [...memberIds, b.id] })}>
                  <BotAvatar botId={b.id} size={20} animate={false} /> {b.name}
                </DropdownItem>
              ))}
            </DropdownContent>
          </Dropdown>
        </div>
      ) : null}
      <div className="space-y-0.5 rounded-2xl border border-border p-1">
        {memberIds.map((id) => {
          const b = bots[id];
          return (
            <ListRow
              key={id}
              onClick={() => openBotSettings(id, "general", { fromGroupId: c.id })}
              leading={<BotAvatar botId={id} size={36} statusDot />}
              title={b?.name ?? "Bot"}
              subtitle={b?.role || b?.description}
              trailing={
                <>
                  {memberIds.length > 1 ? (
                    <HoverActions>
                      <IconButton label="Aus der Gruppe entfernen" size="sm" onClick={() => update({ botIds: memberIds.filter((x) => x !== id) })}>
                        <X />
                      </IconButton>
                    </HoverActions>
                  ) : null}
                  <ChevronRight className="size-4 text-muted" />
                </>
              }
            />
          );
        })}
      </div>
    </SettingsSection>
  );
}
