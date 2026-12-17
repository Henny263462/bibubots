"use client";

import type { BoxFileEntry } from "@bibubots/shared";
import { Copy, Download, Eye, File, FileCode, FileImage, FileText, Folder, FolderInput, Link2, Pencil, Trash2 } from "lucide-react";
import type { DragEvent, MouseEvent, ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/menu";
import { previewKind } from "@/lib/box-files";
import { cn, formatBytes, formatDateTime } from "@/lib/utils";

export const DRAG_TYPE = "application/x-bibu-box-paths";

export function FileIcon({ entry, className }: { entry: Pick<BoxFileEntry, "name" | "dir">; className?: string }) {
  if (entry.dir) return <Folder className={className} />;
  const kind = previewKind(entry.name);
  if (kind === "image") return <FileImage className={className} />;
  if (kind === "markdown" || kind === "pdf") return <FileText className={className} />;
  if (kind === "text") return <FileCode className={className} />;
  return <File className={className} />;
}

export interface ItemActions {
  open: (e: BoxFileEntry) => void;
  preview: (e: BoxFileEntry) => void;
  download: (e: BoxFileEntry) => void;
  rename: (e: BoxFileEntry) => void;
  move: (entries: BoxFileEntry[]) => void;
  remove: (entries: BoxFileEntry[]) => void;
  copyPath: (e: BoxFileEntry) => void;
  /** Drop of dragged box paths onto a folder. */
  dropOn: (folder: BoxFileEntry, paths: string[]) => void;
}

function ItemMenu({ entry, selected, actions, children }: { entry: BoxFileEntry; selected: BoxFileEntry[]; actions: ItemActions; children: ReactNode }) {
  const group = selected.length > 1 && selected.some((s) => s.path === entry.path) ? selected : [entry];
  const many = group.length > 1;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {!many ? (
          <>
            <ContextMenuItem onSelect={() => actions.open(entry)}>
              {entry.dir ? <Folder /> : <Eye />} {entry.dir ? "Öffnen" : "Vorschau"}
            </ContextMenuItem>
            {!entry.dir ? (
              <ContextMenuItem onSelect={() => actions.download(entry)}>
                <Download /> Herunterladen
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem onSelect={() => actions.rename(entry)}>
              <Pencil /> Umbenennen
            </ContextMenuItem>
          </>
        ) : null}
        <ContextMenuItem onSelect={() => actions.move(group)}>
          <FolderInput /> {many ? `${group.length} Einträge verschieben …` : "Verschieben …"}
        </ContextMenuItem>
        {!many ? (
          <ContextMenuItem onSelect={() => actions.copyPath(entry)}>
            <Copy /> Pfad kopieren
          </ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem destructive onSelect={() => actions.remove(group)}>
          <Trash2 /> {many ? `${group.length} Einträge löschen` : "Löschen"}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

interface ItemProps {
  entry: BoxFileEntry;
  selected: BoxFileEntry[];
  isSelected: boolean;
  actions: ItemActions;
  onSelect: (e: BoxFileEntry, mode: "single" | "toggle" | "range") => void;
}

function dragProps(entry: BoxFileEntry, selected: BoxFileEntry[], actions: ItemActions) {
  return {
    draggable: true,
    onDragStart: (ev: DragEvent) => {
      const group = selected.some((s) => s.path === entry.path) ? selected : [entry];
      ev.dataTransfer.setData(DRAG_TYPE, JSON.stringify(group.map((g) => g.path)));
      ev.dataTransfer.effectAllowed = "move";
    },
    ...(entry.dir
      ? {
          "data-dropzone": true,
          onDragOver: (ev: DragEvent) => {
            if (ev.dataTransfer.types.includes(DRAG_TYPE)) {
              ev.preventDefault();
              ev.dataTransfer.dropEffect = "move";
            }
          },
          onDrop: (ev: DragEvent) => {
            const raw = ev.dataTransfer.getData(DRAG_TYPE);
            if (!raw) return;
            ev.preventDefault();
            ev.stopPropagation();
            const paths = (JSON.parse(raw) as string[]).filter((p) => p !== entry.path);
            if (paths.length) actions.dropOn(entry, paths);
          },
        }
      : {}),
  };
}

const clickMode = (e: MouseEvent): "single" | "toggle" | "range" => (e.shiftKey ? "range" : e.metaKey || e.ctrlKey ? "toggle" : "single");

export function FileRow({ entry, selected, isSelected, actions, onSelect }: ItemProps) {
  return (
    <ItemMenu entry={entry} selected={selected} actions={actions}>
      <div
        role="row"
        aria-selected={isSelected}
        {...dragProps(entry, selected, actions)}
        onClick={(e) => onSelect(entry, clickMode(e))}
        onDoubleClick={() => actions.open(entry)}
        onContextMenu={() => {
          if (!isSelected) onSelect(entry, "single");
        }}
        className={cn(
          "grid h-10 cursor-default grid-cols-[minmax(0,1fr)_88px_150px] items-center gap-3 rounded-xl px-3 text-[13.5px] transition-colors duration-[120ms] select-none",
          isSelected ? "bg-surface-2" : "hover:bg-hover",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <FileIcon entry={entry} className={cn("size-4 shrink-0", entry.dir ? "text-fg" : "text-muted")} />
          <span className="truncate">{entry.name}</span>
          {entry.link ? <Link2 className="size-3.5 shrink-0 text-muted" /> : null}
        </span>
        <span className="text-right text-[12.5px] text-muted tabular-nums">{entry.dir ? "–" : formatBytes(entry.size)}</span>
        <span className="truncate text-right text-[12.5px] text-muted">{formatDateTime(new Date(entry.mtime).toISOString())}</span>
      </div>
    </ItemMenu>
  );
}

export function FileTile({ entry, selected, isSelected, actions, onSelect }: ItemProps) {
  const image = !entry.dir && previewKind(entry.name) === "image" && entry.size < 8 * 1024 * 1024;
  return (
    <ItemMenu entry={entry} selected={selected} actions={actions}>
      <div
        {...dragProps(entry, selected, actions)}
        onClick={(e) => onSelect(entry, clickMode(e))}
        onDoubleClick={() => actions.open(entry)}
        onContextMenu={() => {
          if (!isSelected) onSelect(entry, "single");
        }}
        className={cn(
          "flex cursor-default flex-col items-center gap-2 rounded-2xl p-3 text-center transition-colors duration-[120ms] select-none",
          isSelected ? "bg-surface-2" : "hover:bg-hover",
        )}
      >
        <span className="flex size-16 items-center justify-center overflow-hidden rounded-xl bg-surface">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/box/files/download?inline=1&path=${encodeURIComponent(entry.path)}`} alt="" loading="lazy" className="size-full object-cover" draggable={false} />
          ) : (
            <FileIcon entry={entry} className={cn("size-7", entry.dir ? "text-fg" : "text-muted")} />
          )}
        </span>
        <span className="line-clamp-2 w-full text-[12.5px] leading-tight break-words">{entry.name}</span>
      </div>
    </ItemMenu>
  );
}
