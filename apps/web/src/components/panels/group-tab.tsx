"use client";

import type { Conversation, RouteBody } from "@bibubots/shared";
import { Check, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bots/bot-avatar";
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
import { HoverActions, ListRow, SectionTitle } from "./panel-ui";

type WakeMode = Conversation["settings"]["wakeMode"];

export function GroupTab({ conversation: c, onOpenBot }: { conversation: Conversation; onOpenBot: (botId: string) => void }) {
  const router = useRouter();
  const bots = useApp((s) => s.bots);
  const upsert = useApp((s) => s.upsertConversation);
  const [title, setTitle] = useState(c.title);
  const [confirm, setConfirm] = useState(false);
  const memberIds = c.members.filter((m) => m.kind === "bot").map((m) => m.id);
  const others = Object.values(bots).filter((b) => !memberIds.includes(b.id) && !b.archivedAt);

  const [prevTitle, setPrevTitle] = useState(c.title);
  if (prevTitle !== c.title) {
    setPrevTitle(c.title);
    setTitle(c.title);
  }

  const update = async (body: RouteBody<"PATCH /api/conversations/:id">) => {
    try {
      upsert(await api.call("PATCH /api/conversations/:id", { params: { id: c.id }, body }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    try {
      await api.call("DELETE /api/conversations/:id", { params: { id: c.id } });
      useApp.getState().removeConversation(c.id);
      router.push("/");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="scroll-area h-full space-y-6 px-4 pt-4 pb-6">
      <Field label="Name">
        <div className="flex gap-2">
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          {title.trim() && title !== c.title ? (
            <Button variant="primary" size="icon" aria-label="Speichern" onClick={() => update({ title: title.trim() })} className="h-10 w-10">
              <Check className="size-4" />
            </Button>
          ) : null}
        </div>
      </Field>

      <section className="space-y-2">
        <SectionTitle>Wann antworten Bots?</SectionTitle>
        <Segmented<WakeMode>
          value={c.settings.wakeMode}
          onChange={(wakeMode) => update({ settings: { wakeMode } })}
          className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: "mention", label: "Bei Erwähnung" },
            { value: "all", label: "Alle lesen alles" },
          ]}
        />
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2.5">
          <span className="min-w-0">
            <span className="block text-[13px] font-medium">Stummgeschaltet</span>
            <span className="block text-[12px] text-muted">Keine Benachrichtigungen aus dieser Gruppe.</span>
          </span>
          <Switch checked={c.settings.muted} onCheckedChange={(muted) => update({ settings: { muted } })} />
        </label>
      </section>

      <section>
        <SectionTitle
          className="mb-1"
          action={
            others.length ? (
              <Dropdown>
                <DropdownTrigger asChild>
                  <Button size="sm" variant="ghost">
                    <Plus className="size-3.5" /> Hinzufügen
                  </Button>
                </DropdownTrigger>
                <DropdownContent>
                  {others.map((b) => (
                    <DropdownItem key={b.id} onSelect={() => update({ botIds: [...memberIds, b.id] })}>
                      <BotAvatar botId={b.id} size={20} animate={false} /> {b.name}
                    </DropdownItem>
                  ))}
                </DropdownContent>
              </Dropdown>
            ) : null
          }
        >
          Mitglieder <span className="font-normal text-muted">{memberIds.length}</span>
        </SectionTitle>
        <div className="-mx-2 space-y-0.5">
          {memberIds.map((id) => {
            const b = bots[id];
            return (
              <ListRow
                key={id}
                onClick={() => onOpenBot(id)}
                leading={<BotAvatar botId={id} size={32} statusDot />}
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
      </section>

      <div className="border-t border-border pt-4">
        <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
          <Trash2 className="size-4" /> Gruppe löschen
        </Button>
      </div>
      <Confirm open={confirm} onOpenChange={setConfirm} title={`Gruppe „${c.title}“ löschen?`} description="Der Verlauf wird entfernt. Die Bots bleiben erhalten." confirmLabel="Löschen" danger onConfirm={remove} />
    </div>
  );
}
