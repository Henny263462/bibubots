"use client";

import type { CleanCategory, StorageReport } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, FolderOpen, RotateCw, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage, formatRelative } from "@/lib/utils";
import { formatSize, homePath } from "./format";
import { CATEGORY_LABELS, StorageBar } from "./storage-bar";

const STORAGE_KEY = ["storage"] as const;

const CLEAN: { id: CleanCategory; title: string; description: string }[] = [
  { id: "caches", title: "Caches", description: "Zwischenspeicher von Programmen (~/.cache). Wird bei Bedarf neu angelegt." },
  { id: "npm", title: "npm-Cache", description: "Heruntergeladene Pakete. Installationen bleiben erhalten." },
  { id: "browser", title: "Browser-Caches", description: "Zwischenspeicher der Bot-Browser. Anmeldungen und Cookies bleiben." },
  { id: "temp", title: "Temporäre Dateien", description: "Eigene temporäre Dateien, die älter als ein Tag sind." },
  { id: "tasks", title: "Alte Auftragsordner", description: "Arbeitsordner abgeschlossener Aufträge, älter als 14 Tage." },
];

/** Folder to open in the box file browser for a path (files open their parent folder). */
const browsePath = (path: string, dir: boolean) => (dir ? path : path.slice(0, path.lastIndexOf("/")) || "/home/bibu");

function Box({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-border px-4 py-3.5 ${className}`}>{children}</div>;
}

function Overview({ data }: { data: StorageReport }) {
  const box = data.box;
  if (!box) {
    return (
      <Box className="flex items-center gap-2 text-[13px] text-muted">
        <TriangleAlert className="size-4 shrink-0" /> {data.boxError ?? "Die Box ist gerade nicht erreichbar."}
      </Box>
    );
  }
  const quota = data.quotaBytes;
  const ratio = quota ? box.homeBytes / quota : null;
  const segments = box.categories.map((c) => ({ id: c.id, label: CATEGORY_LABELS[c.id], bytes: c.bytes }));
  return (
    <Box>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <span className="text-[20px] font-semibold tabular-nums">{formatSize(box.homeBytes)}</span>
          <span className="text-[13px] text-muted">{quota ? ` von ${formatSize(quota)}` : " in deiner Box"}</span>
        </div>
        <span className="text-[12px] text-muted">
          {box.partial ? "Teilweise gemessen · " : ""}
          {formatRelative(box.measuredAt)}
        </span>
      </div>
      <StorageBar segments={segments} scale={quota ?? box.homeBytes} />
      <p className={`mt-3 text-[12.5px] ${ratio !== null && ratio >= 0.9 ? "text-warning" : "text-muted"}`}>
        {ratio !== null && ratio >= 0.9 ? `Fast voll: ${Math.round(ratio * 100)} % belegt. Räum unten auf, um Platz zu schaffen. · ` : ""}
        Frei auf dem Server: {formatSize(box.disk.free)} von {formatSize(box.disk.total)}
      </p>
    </Box>
  );
}

function CleanRow({ cat, bytes, onDone }: { cat: (typeof CLEAN)[number]; bytes: number; onDone: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const clean = async () => {
    setBusy(true);
    try {
      const res = await api.call("POST /api/storage/clean", { body: { categories: [cat.id] } });
      toast.success(res.freedBytes > 0 ? `${formatSize(res.freedBytes)} freigegeben.` : "Nichts zu löschen.");
      setConfirm(false);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium">
          {cat.title} <span className="font-normal text-muted tabular-nums">· {formatSize(bytes)}</span>
        </div>
        <div className="text-[12.5px] text-muted">{cat.description}</div>
      </div>
      <Button size="sm" variant="outline" disabled={bytes <= 0} onClick={() => setConfirm(true)}>
        Leeren
      </Button>
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title={`${cat.title} leeren?`}
        description={`${cat.description} Etwa ${formatSize(bytes)} werden frei.`}
        confirmLabel="Leeren"
        danger
        loading={busy}
        onConfirm={clean}
      />
    </div>
  );
}

function Attachments({ data, onDone }: { data: StorageReport; onDone: () => void }) {
  const [target, setTarget] = useState<StorageReport["largeAttachments"][number] | null>(null);
  const [busy, setBusy] = useState(false);
  const list = data.largeAttachments.slice(0, 6);
  if (!list.length) return null;
  const remove = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api.call("DELETE /api/attachments/:id", { params: { id: target.id } });
      toast.success(`${formatSize(target.size)} freigegeben.`);
      setTarget(null);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="divide-y divide-border rounded-2xl border border-border">
      <div className="px-4 py-2.5 text-[12.5px] text-muted">
        Anhänge im Chat: {formatSize(data.core.attachmentsBytes)} ({data.core.attachmentsCount}) · Nachrichten: {data.core.messagesCount.toLocaleString("de-DE")} (
        {formatSize(data.core.messagesBytes)})
      </div>
      {list.map((a) => (
        <div key={a.id} className="flex items-center gap-3 px-4 py-2.5">
          <FileText className="size-4 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate text-[13px]">{a.name}</span>
          <span className="text-[12.5px] text-muted tabular-nums">{formatSize(a.size)}</span>
          <IconButton label="Anhang löschen" size="sm" onClick={() => setTarget(a)}>
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <Confirm
        open={!!target}
        onOpenChange={(v) => !v && setTarget(null)}
        title="Anhang löschen?"
        description={`„${target?.name ?? ""}“ wird endgültig gelöscht. In alten Nachrichten ist er dann nicht mehr abrufbar.`}
        confirmLabel="Löschen"
        danger
        loading={busy}
        onConfirm={remove}
      />
    </div>
  );
}

/** Settings section "Speicher": box usage by category, biggest items, cleanup, large attachments. */
export function StorageSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: STORAGE_KEY, queryFn: () => api.call("GET /api/storage"), staleTime: 5 * 60_000 });
  const refresh = () => void qc.invalidateQueries({ queryKey: STORAGE_KEY });

  if (q.isLoading) {
    return (
      <Box className="flex items-center gap-2 text-[13px] text-muted">
        <Spinner className="size-3.5" /> Speicher wird gemessen …
      </Box>
    );
  }
  if (!q.data) return <Box className="text-[13px] text-muted">{q.error ? errorMessage(q.error) : "Speicher nicht verfügbar."}</Box>;
  const data = q.data;
  const bots = (data.box?.bots ?? []).filter((b) => b.bytes > 0).slice(0, 8);
  const top = (data.box?.top ?? []).slice(0, 12);

  return (
    <>
      <div className="flex justify-end">
        <IconButton label="Neu messen" size="sm" onClick={refresh}>
          <RotateCw className={q.isFetching ? "spin" : ""} />
        </IconButton>
      </div>
      <Overview data={data} />
      {bots.length ? (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {bots.map((b) => (
            <div key={b.botId} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{data.botNames[b.botId] ?? "Gelöschter Bot"}</span>
              <span className="text-muted tabular-nums">{formatSize(b.bytes)}</span>
            </div>
          ))}
        </div>
      ) : null}
      {top.length ? (
        <>
          <h3 className="px-1 pt-2 text-[13px] font-medium">Größte Ordner und Dateien</h3>
          <div className="divide-y divide-border rounded-2xl border border-border">
            {top.map((t) => (
              <div key={t.path} className="group flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]" title={t.path}>
                  {homePath(t.path)}
                </span>
                <span className="text-[12.5px] text-muted tabular-nums">{formatSize(t.bytes)}</span>
                <IconButton label="Im Dateibrowser öffnen" size="sm" asChild>
                  <Link href={`/box?path=${encodeURIComponent(browsePath(t.path, t.dir))}`}>
                    <FolderOpen />
                  </Link>
                </IconButton>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <h3 className="px-1 pt-2 text-[13px] font-medium">Aufräumen</h3>
      <p className="px-1 text-[12.5px] text-muted">Bot-Erinnerungen, Anmeldungen und deine eigenen Dateien werden dabei nie gelöscht.</p>
      <div className="divide-y divide-border rounded-2xl border border-border">
        {CLEAN.map((c) => (
          <CleanRow key={c.id} cat={c} bytes={data.cleanable[c.id] ?? 0} onDone={refresh} />
        ))}
      </div>
      <Attachments data={data} onDone={refresh} />
    </>
  );
}
