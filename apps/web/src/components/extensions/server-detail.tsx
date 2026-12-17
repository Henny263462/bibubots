"use client";

import type { Extension, Plugin } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, RefreshCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/utils";
import { AccountsBlock } from "./accounts-block";
import { BotsBlock } from "./bots-block";
import { ExtIcon, StatusBadge } from "./ext-icon";
import { invalidateAll, putExtension } from "./ext-queries";
import { showDetail } from "./ext-store";
import { SectionHead } from "./section-ui";
import { ToolsBlock } from "./tools-block";
import { usePatchExtension } from "./use-patch-extension";

const SOURCE_LABEL: Record<Extension["source"], string> = { curated: "Empfohlen", registry: "MCP Registry", github: "GitHub", custom: "Eigener Server" };

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 px-4 py-2.5 text-[13px]">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      <span className="selectable min-w-0 flex-1 break-all">{children}</span>
    </div>
  );
}

export function ServerDetail({ ext, plugin }: { ext: Extension; plugin: Plugin | null }) {
  const qc = useQueryClient();
  const patch = usePatchExtension();
  const [refreshing, setRefreshing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      putExtension(qc, await api.call("POST /api/extensions/:id/refresh", { params: { id: ext.id } }));
      toast.success("Neu geladen.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRefreshing(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await api.call("DELETE /api/extensions/:id", { params: { id: ext.id } });
      showDetail(null);
      invalidateAll(qc);
      toast.success(`${ext.name} entfernt.`);
    } catch (err) {
      toast.error(errorMessage(err));
      setRemoving(false);
    }
  };

  const c = ext.config;
  return (
    <div className="space-y-8">
      <div>
        <button onClick={() => showDetail(null)} className="-ml-1 mb-4 inline-flex items-center gap-1.5 rounded-full px-1 text-[13px] text-muted transition-colors duration-[120ms] hover:text-fg">
          <ArrowLeft className="size-4" /> Installiert
        </button>
        <div className="flex items-start gap-4">
          <ExtIcon icon={ext.icon} name={ext.name} size={52} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[18px] font-semibold tracking-tight">{ext.name}</h2>
              <StatusBadge status={ext.enabled ? ext.status : "disabled"} />
            </div>
            {ext.description ? <p className="mt-1 text-[13px] leading-snug text-muted">{ext.description}</p> : null}
          </div>
          <Switch checked={ext.enabled} onCheckedChange={(v) => void patch(ext, { enabled: v }, { enabled: v })} aria-label={ext.enabled ? "Ausschalten" : "Einschalten"} className="mt-1" />
        </div>
        {ext.error && ext.status === "error" ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="selectable line-clamp-4 min-w-0 break-all" title={ext.error}>
              {ext.error}
            </span>
          </div>
        ) : null}
      </div>

      <AccountsBlock ext={ext} />
      <BotsBlock ext={ext} />
      <ToolsBlock ext={ext} />

      <section>
        <SectionHead title="Details" />
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
          <InfoRow label="Quelle">{plugin ? `Plugin ${plugin.name}` : SOURCE_LABEL[ext.source]}</InfoRow>
          <InfoRow label="Verbindung">{c.transport === "http" ? (c.url ?? "–") : [c.command, ...c.args].filter(Boolean).join(" ")}</InfoRow>
          <InfoRow label="Werkzeug-Präfix">
            <span className="font-mono">{c.prefix}__</span>
          </InfoRow>
          <InfoRow label="Installiert">{formatDateTime(ext.createdAt)}</InfoRow>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
        <Button variant="outline" size="sm" loading={refreshing} onClick={() => void refresh()}>
          {refreshing ? null : <RefreshCw className="size-3.5" />} Neu laden
        </Button>
        <Button variant="danger-ghost" size="sm" onClick={() => setConfirmRemove(true)}>
          <Trash2 className="size-3.5" /> Entfernen
        </Button>
      </div>

      <Confirm
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`${ext.name} entfernen?`}
        description="Verbundene Konten werden getrennt, und deine Bots können die Werkzeuge nicht mehr nutzen."
        confirmLabel="Entfernen"
        danger
        loading={removing}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
