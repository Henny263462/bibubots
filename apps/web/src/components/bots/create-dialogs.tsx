"use client";

import type { BotTemplate } from "@bibubots/shared";

type WakeMode = "mention" | "all";
import { ArrowLeft, Check, PenLine, Sparkles, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { useTemplates } from "@/lib/queries";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { AvatarSvg, BotAvatar } from "./bot-avatar";
import { BotFields, draftFromInput, draftToInput, emptyDraft, type BotDraft } from "./bot-fields";

type Mode = "template" | "describe" | "manual";

function TemplateGrid({ onPick }: { onPick: (t: BotTemplate) => void }) {
  const q = useTemplates();
  if (q.isLoading) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (q.error) return <p className="py-10 text-center text-[13px] text-muted">Vorlagen konnten nicht geladen werden.</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {(q.data ?? []).map((t) => (
        <button
          key={t.id}
          onClick={() => onPick(t)}
          className="group/tpl flex items-start gap-3 rounded-2xl border border-border p-3.5 text-left transition-colors duration-[120ms] hover:bg-hover"
        >
          <span className="rounded-2xl bg-surface p-1.5">
            <AvatarSvg appearance={t.appearance} size={44} seed={t.id} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold">{t.name}</span>
            <span className="block text-[12px] text-muted">{t.role}</span>
            <span className="mt-1 line-clamp-2 block text-[12.5px] text-muted">{t.description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function CreateBotDialog() {
  const router = useRouter();
  const open = useApp((s) => s.createBotOpen);
  const setOpen = useApp((s) => s.setCreateBotOpen);
  const defaultHarness = useApp((s) => s.instance?.defaultHarness ?? "claude");
  const [mode, setMode] = useState<Mode>("template");
  const [draft, setDraft] = useState<BotDraft | null>(null);
  const [description, setDescription] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      const t = setTimeout(() => {
        setDraft(null);
        setDescription("");
        setMode("template");
      }, 200);
      return () => clearTimeout(t);
    }
  }, [open]);

  const patch = useCallback((p: Partial<BotDraft>) => setDraft((d) => (d ? { ...d, ...p } : d)), []);

  const fromTemplate = (t: BotTemplate) =>
    setDraft({
      ...emptyDraft(defaultHarness),
      name: t.name,
      role: t.role,
      description: t.description,
      instructions: t.instructions,
      appearance: t.appearance,
      toolGroups: t.toolGroups,
      templateId: t.id,
    });

  const describe = async () => {
    setDrafting(true);
    try {
      const input = await api.call("POST /api/bots/draft", { body: { description } });
      setDraft(draftFromInput(input, defaultHarness));
    } catch (err) {
      toast.error(errorMessage(err, "Entwurf konnte nicht erstellt werden."));
    } finally {
      setDrafting(false);
    }
  };

  const create = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast.error("Bitte gib dem Bot einen Namen.");
      return;
    }
    setSaving(true);
    try {
      const { bot, conversation } = await api.call("POST /api/bots", { body: draftToInput(draft) });
      const st = useApp.getState();
      st.upsertBot(bot);
      st.upsertConversation(conversation);
      setOpen(false);
      router.push(`/c/${conversation.id}`);
      toast.success(`${bot.name} ist bereit.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={draft ? (draft.templateId ? "Vorlage anpassen" : "Bot gestalten") : "Neuer Bot"}
      description={draft ? "Alles lässt sich später im Profil ändern." : "Starte mit einer Vorlage, beschreibe deinen Bot oder gestalte ihn selbst."}
      className="max-w-2xl"
      footer={
        draft ? (
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              <ArrowLeft className="size-4" /> Zurück
            </Button>
            <div className="flex-1" />
            <Button variant="primary" loading={saving} onClick={create}>
              <Check className="size-4" /> Bot erstellen
            </Button>
          </>
        ) : undefined
      }
    >
      {draft ? (
        <BotFields value={draft} onChange={patch} seed={draft.name || "new"} />
      ) : (
        <div className="space-y-4">
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m);
              if (m === "manual") setDraft(emptyDraft(defaultHarness));
            }}
            options={[
              { value: "template", label: (<><Sparkles /> Vorlage</>) },
              { value: "describe", label: (<><Wand2 /> Beschreiben</>) },
              { value: "manual", label: (<><PenLine /> Selbst gestalten</>) },
            ]}
          />
          {mode === "template" ? <TemplateGrid onPick={fromTemplate} /> : null}
          {mode === "describe" ? (
            <div className="space-y-3">
              <Textarea
                autoFocus
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mach mir einen Bot für meine Rechnungen: er sammelt sie aus dem Postfach, legt sie ab und erinnert mich an Fristen."
                className="min-h-32"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && description.trim().length >= 3) void describe();
                }}
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] text-muted">Der Standard-Harness macht daraus einen Entwurf, den du anpassen kannst.</span>
                <Button variant="primary" loading={drafting} disabled={description.trim().length < 3} onClick={describe}>
                  <Wand2 className="size-4" /> Entwurf erstellen
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

export function CreateGroupDialog() {
  const router = useRouter();
  const open = useApp((s) => s.createGroupOpen);
  const setOpen = useApp((s) => s.setCreateGroupOpen);
  const bots = useApp((s) => s.bots);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [wakeMode, setWakeMode] = useState<WakeMode>("mention");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      const t = setTimeout(() => {
        setTitle("");
        setPicked([]);
        setWakeMode("mention");
      }, 200);
      return () => clearTimeout(t);
    }
  }, [open]);

  const list = Object.values(bots)
    .filter((b) => !b.archivedAt)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  const create = async () => {
    setSaving(true);
    try {
      const c = await api.call("POST /api/conversations", { body: { title: title.trim(), botIds: picked, wakeMode } });
      useApp.getState().upsertConversation(c);
      setOpen(false);
      router.push(`/c/${c.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const valid = title.trim().length > 0 && picked.length >= 2;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Neue Gruppe"
      description="Eine Person und 2 bis 6 Bots. Bots lesen mit und entscheiden selbst, ob sie antworten."
      footer={
        <>
          <span className="mr-auto text-[12px] text-muted">{picked.length} ausgewählt</span>
          <Button variant="primary" disabled={!valid} loading={saving} onClick={create}>
            Gruppe erstellen
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name der Gruppe">
          <Input autoFocus value={title} maxLength={80} placeholder="z. B. Büro" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div>
          <div className="mb-1.5 text-[13px] font-medium">Bots</div>
          {list.length === 0 ? <p className="text-[13px] text-muted">Du hast noch keine Bots.</p> : null}
          <div className="space-y-1">
            {list.map((b) => {
              const on = picked.includes(b.id);
              const full = !on && picked.length >= 12;
              return (
                <button
                  key={b.id}
                  disabled={full}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left transition-colors duration-[120ms] disabled:opacity-40",
                    on ? "border-fg/40 bg-surface" : "border-transparent hover:bg-hover",
                  )}
                >
                  <BotAvatar botId={b.id} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{b.name}</span>
                    <span className="block truncate text-[12px] text-muted">{b.role || b.description}</span>
                  </span>
                  <span className={cn("inline-flex size-5 items-center justify-center rounded-full border", on ? "border-accent bg-accent text-accent-fg" : "border-border")}>
                    {on ? <Check className="size-3" strokeWidth={3} /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[13px] font-medium">Wann antworten Bots?</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                { v: "mention", t: "Bei Erwähnung", d: "Nur wenn @erwähnt oder direkt geantwortet" },
                { v: "all", t: "Alle lesen alles", d: "Jeder Bot liest mit und entscheidet selbst" },
              ] as const
            ).map((o) => (
              <button
                key={o.v}
                onClick={() => setWakeMode(o.v)}
                className={cn("rounded-2xl border p-3 text-left transition-colors duration-[120ms]", wakeMode === o.v ? "border-fg/40 bg-surface" : "border-border hover:bg-hover")}
              >
                <span className="block text-[13.5px] font-medium">{o.t}</span>
                <span className="block text-[12px] text-muted">{o.d}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
