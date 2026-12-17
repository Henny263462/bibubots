"use client";

import type { Extension, Plugin } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Package, PlugZap, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { EmptyState, LoadingState } from "@/components/panels/panel-ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { ExtIcon, STATUS_LABEL, StatusDot } from "./ext-icon";
import { invalidateAll, useAllSkills, useInstalled } from "./ext-queries";
import { openExtensions, showDetail, useExtUi } from "./ext-store";
import { SectionHead } from "./section-ui";
import { ServerDetail } from "./server-detail";
import { usePatchExtension } from "./use-patch-extension";

const fade = {
  initial: { opacity: 0, x: 8 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, transition: { duration: 0.08 } },
  transition: { duration: 0.15, ease: [0.2, 0.8, 0.2, 1] as const },
};

export function InstalledSection() {
  const q = useInstalled();
  const detailId = useExtUi((s) => s.detailId);
  const detail = q.data?.extensions.find((e) => e.id === detailId) ?? null;

  if (q.isLoading) return <LoadingState />;
  return (
    <AnimatePresence mode="wait" initial={false}>
      {detail ? (
        <motion.div key={`d-${detail.id}`} {...fade}>
          <ServerDetail ext={detail} plugin={q.data?.plugins.find((p) => p.id === detail.pluginId) ?? null} />
        </motion.div>
      ) : (
        <motion.div key="list" {...fade} className="space-y-8">
          <ServerList extensions={q.data?.extensions ?? []} plugins={q.data?.plugins ?? []} />
          {q.data?.plugins.length ? <PluginList plugins={q.data.plugins} extensions={q.data.extensions} /> : null}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function subtitle(e: Extension, plugins: Plugin[]) {
  const parts: string[] = [!e.enabled ? STATUS_LABEL.disabled : STATUS_LABEL[e.status]];
  if (e.accounts.length > 1) parts.push(`${e.accounts.length} Konten`);
  else if (e.accounts[0]) parts.push(e.accounts[0].label);
  if (e.tools.length) parts.push(e.tools.length === 1 ? "1 Werkzeug" : `${e.tools.length} Werkzeuge`);
  const plugin = e.pluginId ? plugins.find((p) => p.id === e.pluginId) : null;
  if (plugin) parts.push(`aus ${plugin.name}`);
  return parts.join(" · ");
}

function ServerList({ extensions, plugins }: { extensions: Extension[]; plugins: Plugin[] }) {
  const patch = usePatchExtension();
  if (!extensions.length) {
    return (
      <EmptyState
        icon={<PlugZap />}
        text="Noch keine MCP-Server. Verbinde Dienste wie Gmail oder Kalender, damit deine Bots sie nutzen können."
        action={
          <Button size="sm" variant="primary" onClick={() => openExtensions("discover")}>
            Entdecken
          </Button>
        }
      />
    );
  }
  return (
    <section>
      <SectionHead title="MCP-Server" hint="Verbindungen zu Diensten. Zugangsdaten bleiben auf dem Server, nie beim Bot." />
      <div className="-mx-3 space-y-0.5">
        {extensions.map((e) => (
          <div key={e.id} className="group/row flex items-center gap-1 rounded-2xl transition-colors duration-[120ms] hover:bg-hover">
            <button onClick={() => showDetail(e.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2.5 text-left">
              <span className="relative">
                <ExtIcon icon={e.icon} name={e.name} size={36} />
                <StatusDot status={e.enabled ? e.status : "disabled"} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-bg" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{e.name}</span>
                <span className="block truncate text-[12px] text-muted">{subtitle(e, plugins)}</span>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-2 pr-3">
              <Switch checked={e.enabled} onCheckedChange={(v) => void patch(e, { enabled: v }, { enabled: v })} aria-label={`${e.name} ${e.enabled ? "ausschalten" : "einschalten"}`} />
              <ChevronRight className="size-4 text-muted" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function PluginList({ plugins, extensions }: { plugins: Plugin[]; extensions: Extension[] }) {
  const qc = useQueryClient();
  const skills = useAllSkills();
  const [removing, setRemoving] = useState<Plugin | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await api.call("DELETE /api/plugins/:id", { params: { id: removing.id } });
      invalidateAll(qc);
      toast.success(`${removing.name} entfernt.`);
      setRemoving(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const brought = (p: Plugin) => {
    const names = [
      ...p.skillIds.map((id) => skills.data?.find((s) => s.id === id)?.name).filter(Boolean),
      ...p.extensionIds.map((id) => extensions.find((e) => e.id === id)?.name).filter(Boolean),
    ];
    const counts = [p.skillIds.length ? `${p.skillIds.length} Skill${p.skillIds.length === 1 ? "" : "s"}` : null, p.extensionIds.length ? `${p.extensionIds.length} Server` : null].filter(Boolean);
    return `${counts.join(", ") || "Leer"}${names.length ? `: ${names.join(", ")}` : ""}`;
  };

  return (
    <section>
      <SectionHead title="Plugins" hint="Bündel aus Skills und MCP-Servern. Entfernen nimmt alles mit, was sie mitgebracht haben." />
      <div className="-mx-3 space-y-0.5">
        {plugins.map((p) => (
          <div key={p.id} className="group/row flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors duration-[120ms] hover:bg-hover">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[28%] bg-surface-2 text-muted">
              <Package className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[13.5px] font-medium">{p.name}</span>
                {p.version ? <span className="shrink-0 text-[11.5px] text-muted">v{p.version}</span> : null}
              </span>
              <span className="block truncate text-[12px] text-muted" title={p.origin}>
                {brought(p)}
              </span>
              <span className="block truncate font-mono text-[11px] text-muted/80">{p.origin.replace(/^github:/, "")}</span>
            </span>
            <IconButton label="Plugin entfernen" size="sm" className="hover:text-danger" onClick={() => setRemoving(p)}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
      </div>
      <Confirm
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`${removing?.name ?? "Plugin"} entfernen?`}
        description="Die Skills und MCP-Server aus diesem Plugin werden mit entfernt. Verbundene Konten werden getrennt."
        confirmLabel="Entfernen"
        danger
        loading={busy}
        onConfirm={() => void remove()}
      />
    </section>
  );
}
