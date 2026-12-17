"use client";

import type { BoxFileEntry } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { CodeBlock, Markdown } from "@/components/chat/markdown";
import { Sheet } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { displayPath, downloadFile, downloadUrl, previewKind, TEXT_PREVIEW_MAX } from "@/lib/box-files";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { FileIcon } from "./file-items";

function TextPreview({ entry, markdown }: { entry: BoxFileEntry; markdown: boolean }) {
  const q = useQuery({
    queryKey: ["box", "preview", entry.path, entry.mtime],
    queryFn: async () => {
      const res = await fetch(downloadUrl(entry.path, true), { credentials: "include" });
      if (!res.ok) throw new Error("Die Datei konnte nicht geladen werden.");
      return res.text();
    },
    staleTime: 30_000,
  });
  if (q.isLoading) return <Spinner className="mx-auto my-10 size-5 text-muted" />;
  if (q.error || q.data === undefined) return <p className="py-10 text-center text-[13px] text-muted">{q.error?.message ?? "Keine Vorschau."}</p>;
  if (markdown) return <Markdown text={q.data} className="text-[14px]" />;
  const ext = entry.name.includes(".") ? entry.name.split(".").pop() : undefined;
  return <CodeBlock code={q.data} lang={ext} />;
}

function Body({ entry }: { entry: BoxFileEntry }) {
  const kind = previewKind(entry.name);
  if ((kind === "text" || kind === "markdown") && entry.size > TEXT_PREVIEW_MAX) {
    return <Empty entry={entry} text="Die Datei ist zu groß für eine Vorschau." />;
  }
  switch (kind) {
    case "image":
      return (
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={downloadUrl(entry.path, true)} alt={entry.name} className="max-h-[70vh] max-w-full rounded-xl border border-border object-contain" />
        </div>
      );
    case "pdf":
      return <iframe title={entry.name} src={downloadUrl(entry.path, true)} className="h-[calc(100vh-180px)] w-full rounded-xl border border-border bg-white" />;
    case "markdown":
      return <TextPreview entry={entry} markdown />;
    case "text":
      return <TextPreview entry={entry} markdown={false} />;
    default:
      return <Empty entry={entry} text="Für diesen Dateityp gibt es keine Vorschau." />;
  }
}

function Empty({ entry, text }: { entry: BoxFileEntry; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface">
        <FileIcon entry={entry} className="size-5 text-muted" />
      </span>
      <p className="text-[13px] text-muted">{text}</p>
    </div>
  );
}

/** Side sheet with a preview of a box file (text, markdown, images, PDF). */
export function FilePreview({ entry, onClose }: { entry: BoxFileEntry | null; onClose: () => void }) {
  return (
    <Sheet
      open={!!entry}
      onOpenChange={(o) => !o && onClose()}
      title={entry?.name ?? ""}
      className="w-[min(760px,calc(100vw-16px))]"
      headerExtra={
        entry ? (
          <IconButton label="Herunterladen" size="sm" onClick={() => downloadFile(entry.path)}>
            <Download />
          </IconButton>
        ) : null
      }
    >
      {entry ? (
        <div className="scroll-area h-full px-5 py-4">
          <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
            <span className="truncate">{displayPath(entry.path)}</span>
            <span>{formatBytes(entry.size)}</span>
            <span>{formatDateTime(new Date(entry.mtime).toISOString())}</span>
          </div>
          <Body entry={entry} />
        </div>
      ) : null}
    </Sheet>
  );
}
