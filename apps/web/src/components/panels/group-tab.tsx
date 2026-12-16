"use client";

import type { Conversation, RouteBody } from "@bibubots/shared";

type WakeMode = Conversation["settings"]["wakeMode"];
import { Check, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/menu";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

export function GroupTab({ conversation: c, onOpenBot }: { conversation: Conversation; onOpenBot: (botId: string) => void }) {
  const router = useRouter();
  const bots = useApp((s) => s.bots);
  const upsert = useApp((s) => s.upsertConversation);
  const [title, setTitle] = useState(c.title);
  const [confirm, setConfirm] = useState(false);
  const memberIds = c.members.filter((m) => m.kind === "bot").map((m) => m.id);
  const others = Object.values(bots).filter((b) => !memberIds.includes(b.id) && !b.archivedAt);

  useEffect(() => setTitle(c.title), [c.title]);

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
    <div className="scroll-area h-full space-y-6 px-4 py-4">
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

      <div className="space-y-2">
        <div className="text-[13px] font-medium">Wann antworten Bots?</div>
        <Segmented<WakeMode>
          value={c.settings.wakeMode}
          onChange={(wakeMode) => update({ settings: { wakeMode } })}
          options={[
            { value: "mention", label: "Bei Erwähnung" },
            { value: "all", label: "Alle lesen alles" },
          ]}
        />
      </div>

      <label className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium">Stummgeschaltet</span>
        <Switch checked={c.settings.muted} onCheckedChange={(muted) => update({ settings: { muted } })} />
      </label>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[13px] font-medium">Mitglieder ({memberIds.length})</span>
          {others.length ? (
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
          ) : null}
        </div>
        <div className="space-y-0.5">
          {memberIds.map((id) => {
            const b = bots[id];
            return (
              <div key={id} className="group/m flex items-center gap-1 rounded-2xl pr-1 hover:bg-hover">
                <button onClick={() => onOpenBot(id)} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left">
                  <BotAvatar botId={id} size={32} statusDot />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{b?.name ?? "Bot"}</span>
                    <span className="block truncate text-[12px] text-muted">{b?.role || b?.description}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted" />
                </button>
                {memberIds.length > 1 ? (
                  <button
                    aria-label="Entfernen"
                    onClick={() => update({ botIds: memberIds.filter((x) => x !== id) })}
                    className="inline-flex size-7 items-center justify-center rounded-full text-muted opacity-0 group-hover/m:opacity-100 hover:bg-press hover:text-fg"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(true)}>
        <Trash2 className="size-4" /> Gruppe löschen
      </Button>
      <Confirm open={confirm} onOpenChange={setConfirm} title={`Gruppe „${c.title}“ löschen?`} description="Der Verlauf wird entfernt. Die Bots bleiben erhalten." confirmLabel="Löschen" danger onConfirm={remove} />
    </div>
  );
}
