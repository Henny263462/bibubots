"use client";

import { useQuery } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { SettingsSection } from "@/components/layout/page";
import { formatSize } from "@/components/settings/format";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { formatRelative } from "@/lib/utils";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-border p-4">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1 text-[20px] font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-[12px] text-muted">{sub}</div> : null}
    </div>
  );
}

/** Admin: storage per person (box home + attachments), host disk, core data dir. */
export function AdminStorageTab() {
  const q = useQuery({ queryKey: ["admin", "storage"], queryFn: () => api.call("GET /api/admin/storage"), staleTime: 60_000 });
  if (q.isLoading) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (!q.data) return <p className="text-[13px] text-muted">Speicher nicht verfügbar.</p>;
  const { users, disk, coreDataBytes, quotaBytes } = q.data;
  const max = Math.max(1, ...users.map((u) => (u.homeBytes ?? 0) + u.attachmentsBytes));
  return (
    <SettingsSection
      title="Speicher"
      description="Box-Größen werden nur bei laufenden Boxen gemessen. Das Kontingent ist ein Richtwert: Personen werden ab 90 % gewarnt, nichts wird blockiert."
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Server-Festplatte frei" value={disk ? formatSize(disk.free) : "–"} sub={disk ? `von ${formatSize(disk.total)}` : "keine Box online"} />
        <Stat label="Core-Daten" value={formatSize(coreDataBytes)} sub="Datenbank und Anhänge" />
        <Stat label="Kontingent pro Box" value={quotaBytes ? formatSize(quotaBytes) : "Keins"} sub="unter Instanz → Limits" />
      </div>
      <div className="flex items-center justify-between pt-2">
        <span className="text-[13px] font-medium">Personen</span>
        <IconButton label="Aktualisieren" size="sm" onClick={() => q.refetch()}>
          <RotateCw className={q.isFetching ? "spin" : ""} />
        </IconButton>
      </div>
      <div className="divide-y divide-border rounded-2xl border border-border">
        {users.map((u) => {
          const total = (u.homeBytes ?? 0) + u.attachmentsBytes;
          const over = quotaBytes && u.homeBytes !== null && u.homeBytes >= quotaBytes * 0.9;
          return (
            <div key={u.userId} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[13.5px] font-medium">{u.userName}</span>
                <span className={`text-[13px] tabular-nums ${over ? "text-warning" : ""}`}>{formatSize(total)}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-fg transition-[width] duration-200 ease-out" style={{ width: `${(total / max) * 100}%` }} />
              </div>
              <div className="mt-1 text-[12px] text-muted">
                Box {u.homeBytes === null ? "nicht gemessen" : formatSize(u.homeBytes)} · Anhänge {formatSize(u.attachmentsBytes)} · {u.messagesCount.toLocaleString("de-DE")} Nachrichten
                {u.measuredAt ? ` · gemessen ${formatRelative(u.measuredAt)}` : ""}
              </div>
            </div>
          );
        })}
      </div>
    </SettingsSection>
  );
}
