"use client";

import type { Skill } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { FolderGit2, Plus, RefreshCw, Search, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { EmptyState, HoverActions, LoadingState } from "@/components/panels/panel-ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { GithubDialog } from "./add-dialogs";
import { extKeys, putSkill, useAllSkills, useInstalled } from "./ext-queries";
import { SectionHead } from "./section-ui";
import { patchSkill, SkillEditor } from "./skill-editor";

const shortSource = (src: string) => src.replace(/^github:/, "").replace(/@HEAD$/, "");

export function SkillsSection() {
  const qc = useQueryClient();
  const q = useAllSkills();
  const installed = useInstalled();
  const bots = useApp((s) => s.bots);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Skill | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const f = query.trim().toLowerCase();
  const list = (q.data ?? []).filter((s) => !f || `${s.name} ${s.description}`.toLowerCase().includes(f));
  const pluginName = (id: string | null) => (id ? installed.data?.plugins.find((p) => p.id === id)?.name : undefined);

  const edit = (s: Skill | null) => {
    setEditing(s);
    setEditorOpen(true);
  };

  const toggle = async (s: Skill, enabled: boolean) => {
    putSkill(qc, { ...s, enabled });
    try {
      putSkill(qc, await patchSkill(s.id, { enabled }));
    } catch (err) {
      putSkill(qc, s);
      toast.error(errorMessage(err));
    }
  };

  const update = async (s: Skill) => {
    setBusy(`up:${s.id}`);
    try {
      putSkill(qc, await api.call("POST /api/skills/:id/update", { params: { id: s.id } }));
      toast.success(`${s.name} ist aktuell.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const s = deleting;
    if (!s) return;
    setBusy(`del:${s.id}`);
    try {
      await api.call("DELETE /api/skills/:id", { params: { id: s.id } });
      qc.setQueryData<Skill[]>(extKeys.skills, (old) => old?.filter((x) => x.id !== s.id));
      void qc.invalidateQueries({ queryKey: ["skills"] });
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const meta = (s: Skill) =>
    [s.botId ? (bots[s.botId]?.name ?? "Bot") : "Alle Bots", pluginName(s.pluginId) ? `Plugin ${pluginName(s.pluginId)}` : s.source ? shortSource(s.source) : null, Object.keys(s.files ?? {}).length ? `${Object.keys(s.files).length} Dateien` : null]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Skills durchsuchen"
            aria-label="Skills durchsuchen"
            className="h-10 w-full rounded-xl bg-surface pr-3 pl-9 text-[14px] placeholder:text-muted"
          />
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => edit(null)} className="flex-1 sm:flex-none">
            <Plus className="size-4" /> Neuer Skill
          </Button>
          <Button variant="outline" onClick={() => setGithubOpen(true)} className="flex-1 sm:flex-none">
            <FolderGit2 className="size-4" /> Von GitHub
          </Button>
        </div>
      </div>

      {q.isLoading ? (
        <LoadingState />
      ) : !q.data?.length ? (
        <EmptyState icon={<Sparkles />} text="Skills sind wiederverwendbare Abläufe, die deine Bots bei passender Gelegenheit nutzen. Leg einen an oder lade einen von GitHub." />
      ) : (
        <section>
          <SectionHead title={f ? `${list.length} von ${q.data.length}` : `${q.data.length} Skills`} hint="Ausgeschaltete Skills sehen deine Bots nicht." />
          <div className="-mx-3 space-y-0.5">
            {list.map((s) => (
              <div key={s.id} className="group/row flex items-center gap-1 rounded-2xl transition-colors duration-[120ms] hover:bg-hover">
                <button onClick={() => edit(s)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2.5 text-left">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[28%] bg-surface-2 text-muted">
                    <Sparkles className="size-4" />
                  </span>
                  <span className={s.enabled ? "min-w-0 flex-1" : "min-w-0 flex-1 opacity-55"}>
                    <span className="block truncate font-mono text-[13px] font-medium">{s.name}</span>
                    <span className="block truncate text-[12.5px] text-muted">{s.description}</span>
                    <span className="block truncate text-[11.5px] text-muted/80">{meta(s)}</span>
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-1 pr-3">
                  <HoverActions>
                    {s.source ? (
                      <IconButton label="Aktualisieren" size="sm" loading={busy === `up:${s.id}`} onClick={() => void update(s)}>
                        <RefreshCw />
                      </IconButton>
                    ) : null}
                    <IconButton label="Löschen" size="sm" className="hover:text-danger" onClick={() => setDeleting(s)}>
                      <Trash2 />
                    </IconButton>
                  </HoverActions>
                  <Switch checked={s.enabled} onCheckedChange={(v) => void toggle(s, v)} aria-label={`${s.name} ${s.enabled ? "ausschalten" : "einschalten"}`} className="ml-1" />
                </div>
              </div>
            ))}
            {list.length === 0 ? <p className="px-3 py-2 text-[13px] text-muted">Kein Skill passt zu „{query}“.</p> : null}
          </div>
        </section>
      )}

      <SkillEditor open={editorOpen} onOpenChange={setEditorOpen} skill={editing} />
      <GithubDialog open={githubOpen} onOpenChange={setGithubOpen} kind="skill" />
      <Confirm
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`${deleting?.name ?? "Skill"} löschen?`}
        description="Deine Bots können diesen Ablauf dann nicht mehr nutzen."
        confirmLabel="Löschen"
        danger
        loading={!!deleting && busy === `del:${deleting.id}`}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
