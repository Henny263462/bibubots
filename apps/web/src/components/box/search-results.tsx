"use client";

import type { BoxSearchMode } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, SearchX } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { displayPath, parentOf } from "@/lib/box-files";
import { FileIcon } from "./file-items";

/** Highlight the first case-insensitive occurrence of `q` in `text`. */
function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0 || !q) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[4px] bg-fg/15 px-0.5 text-fg">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** Name or content search below `root` (find / ripgrep in the box). */
export function SearchResults({
  root,
  query,
  mode,
  hidden,
  onOpenFolder,
  onPreview,
}: {
  root: string;
  query: string;
  mode: BoxSearchMode;
  hidden: boolean;
  onOpenFolder: (path: string) => void;
  onPreview: (path: string) => void;
}) {
  const q = useQuery({
    queryKey: ["box", "search", root, query, mode, hidden],
    queryFn: () => api.call("GET /api/box/files/search", { query: { path: root, q: query, mode, hidden: hidden ? "1" : "0" } }),
    enabled: query.length > 0,
    staleTime: 15_000,
  });

  if (q.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted">
        <Spinner className="size-4" /> Suche in {displayPath(root)} …
      </div>
    );
  }
  if (q.error) return <p className="py-16 text-center text-[13px] text-muted">{q.error.message}</p>;
  const hits = q.data?.hits ?? [];
  if (hits.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-16 text-center text-[13px] text-muted">
        <SearchX className="size-5" />
        Nichts gefunden in {displayPath(root)}.
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      <p className="px-3 pb-2 text-[12px] text-muted">
        {hits.length} Treffer in {displayPath(root)}
        {q.data?.truncated ? " – es gibt mehr, bitte genauer suchen." : ""}
      </p>
      {hits.map((h, i) => (
        <div
          key={`${h.path}:${h.line ?? 0}:${i}`}
          onClick={() => (h.dir ? onOpenFolder(h.path) : onPreview(h.path))}
          className="group flex cursor-default items-start gap-2.5 rounded-xl px-3 py-2 transition-colors duration-[120ms] hover:bg-hover"
        >
          <FileIcon entry={h} className="mt-0.5 size-4 shrink-0 text-muted" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px]">{mode === "name" ? <Highlight text={h.name} q={query} /> : h.name}</div>
            <div className="truncate text-[12px] text-muted">
              {displayPath(parentOf(h.path))}
              {h.line ? ` · Zeile ${h.line}` : ""}
            </div>
            {h.text ? (
              <div className="mt-1 truncate rounded-lg bg-surface px-2 py-1 font-mono text-[12px]">
                <Highlight text={h.text} q={query} />
              </div>
            ) : null}
          </div>
          <IconButton
            label="Im Ordner zeigen"
            size="sm"
            className="opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onOpenFolder(h.dir ? h.path : parentOf(h.path));
            }}
          >
            <FolderOpen />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
