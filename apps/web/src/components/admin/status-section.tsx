"use client";

import { useQuery } from "@tanstack/react-query";
import { Box, RotateCw } from "lucide-react";
import { SettingsSection } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { formatRelative } from "@/lib/utils";

type Tone = "success" | "warning" | "danger" | "neutral";
const tone = (s: string): Tone => (s === "online" ? "success" : s === "starting" ? "warning" : s === "error" ? "danger" : "neutral");
const LABEL: Record<string, string> = { online: "Online", starting: "Startet", offline: "Offline", error: "Fehler" };

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border p-4">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** Admin: version, boxes and running tasks of the instance. */
export function StatusSection() {
  const q = useQuery({ queryKey: qk.adminStatus, queryFn: () => api.call("GET /api/admin/status"), refetchInterval: 10_000 });
  if (q.isLoading) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (!q.data) return <p className="text-[13px] text-muted">Status nicht verfügbar.</p>;
  return (
    <SettingsSection title="Status">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Version">
          <span className="font-mono text-[15px]">{q.data.version}</span>
        </Stat>
        <Stat label="Boxen online">
          <span className="text-[20px] font-semibold tabular-nums">
            {q.data.boxes.filter((b) => b.status === "online").length}
            <span className="text-[13px] font-normal text-muted"> / {q.data.boxes.length}</span>
          </span>
        </Stat>
        <Stat label="Laufende Aufträge">
          <span className="text-[20px] font-semibold tabular-nums">{q.data.runningTasks}</span>
        </Stat>
      </div>
      <div className="flex items-center justify-between pt-2">
        <span className="text-[13px] font-medium">Boxen</span>
        <IconButton label="Aktualisieren" size="sm" onClick={() => q.refetch()}>
          <RotateCw className={q.isFetching ? "spin" : ""} />
        </IconButton>
      </div>
      {q.data.boxes.length === 0 ? (
        <p className="text-[13px] text-muted">Noch keine Boxen.</p>
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {q.data.boxes.map((b) => (
            <div key={`${b.userId}-${b.botId ?? "user"}`} className="flex items-center gap-3 px-4 py-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                <Box className="size-4 text-muted" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{b.userName}</span>
                  {b.botId ? <Badge>eigene Box</Badge> : null}
                </div>
                <div className="text-[12px] text-muted">
                  {b.screens} Bildschirme · {b.runningTasks} Aufträge · {b.lastSeenAt ? `zuletzt ${formatRelative(b.lastSeenAt)}` : "nie gesehen"}
                </div>
              </div>
              <Badge tone={tone(b.status)}>{LABEL[b.status] ?? b.status}</Badge>
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
