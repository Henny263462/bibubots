"use client";

import { BOX_HOME, type BoxFileEntry, type BoxSearchMode } from "@bibubots/shared";
import { ArrowDown, ArrowUp, ChevronRight, Eye, EyeOff, FolderOpen, FolderPlus, LayoutGrid, List, RefreshCw, Search, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { crumbs, displayPath, downloadFile, sortEntries, type SortKey } from "@/lib/box-files";
import { cn, copyText, errorMessage } from "@/lib/utils";
import { MoveDialog, NameDialog } from "./file-dialogs";
import { DRAG_TYPE, FileRow, FileTile, type ItemActions } from "./file-items";
import { FilePreview } from "./file-preview";
import { SearchResults } from "./search-results";
import { useBoxFiles } from "./use-box-files";

const VIEW_KEY = "bibu-box-view";

/** File browser of the whole box home: breadcrumbs, list/grid, sort, search, upload, preview. */
export function FileBrowser({ target }: { target?: { path?: string; key: number } | null }) {
  const [path, setPath] = useState(target?.path ?? BOX_HOME);
  const [hidden, setHidden] = useState(false);
  const [view, setView] = useState<"list" | "grid">(() => (typeof window !== "undefined" && localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list"));
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mode, setMode] = useState<BoxSearchMode>("name");
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [preview, setPreview] = useState<BoxFileEntry | null>(null);
  const [naming, setNaming] = useState<{ kind: "mkdir" } | { kind: "rename"; entry: BoxFileEntry } | null>(null);
  const [moving, setMoving] = useState<BoxFileEntry[] | null>(null);
  const [deleting, setDeleting] = useState<BoxFileEntry[] | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const files = useBoxFiles(path, hidden);

  // Jump requests from elsewhere ("Im Dateibrowser öffnen" in Speicher).
  const [seenKey, setSeenKey] = useState(target?.key);
  if (target && target.key !== seenKey) {
    setSeenKey(target.key);
    if (target.path) {
      setPath(target.path);
      setSelected([]);
      setSearch("");
    }
  }

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const entries = useMemo(() => sortEntries(files.list.data?.entries ?? [], sort.key, sort.dir), [files.list.data, sort]);
  const selectedEntries = entries.filter((e) => selected.includes(e.path));

  const go = (p: string) => {
    setPath(p);
    setSelected([]);
    setSearch("");
  };

  const select = (entry: BoxFileEntry, how: "single" | "toggle" | "range") => {
    if (how === "toggle") setSelected((s) => (s.includes(entry.path) ? s.filter((p) => p !== entry.path) : [...s, entry.path]));
    else if (how === "range" && anchor) {
      const a = entries.findIndex((e) => e.path === anchor);
      const b = entries.findIndex((e) => e.path === entry.path);
      setSelected(entries.slice(Math.min(a, b), Math.max(a, b) + 1).map((e) => e.path));
      return;
    } else setSelected([entry.path]);
    setAnchor(entry.path);
  };

  const previewPath = async (p: string) => {
    try {
      setPreview(await api.call("GET /api/box/files/stat", { query: { path: p } }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const actions: ItemActions = {
    open: (e) => (e.dir ? go(e.path) : setPreview(e)),
    preview: (e) => setPreview(e),
    download: (e) => downloadFile(e.path),
    rename: (e) => setNaming({ kind: "rename", entry: e }),
    move: (list) => setMoving(list),
    remove: (list) => setDeleting(list),
    copyPath: (e) => void copyText(e.path).then(() => toast.success("Pfad kopiert")),
    dropOn: (folder, paths) => void files.move(paths, folder.path),
  };

  // Keyboard: Delete removes the selection, Escape clears it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea")) return;
      // Ignore keys in other dialogs (the browser itself may live in the settings dialog).
      const dialog = el?.closest("[role=dialog]");
      if (dialog && !dialog.contains(rootRef.current)) return;
      if (e.key === "Escape") setSelected([]);
      if ((e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) && selectedEntries.length) setDeleting(selectedEntries);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedEntries]);

  const onDrop = (e: DragEvent) => {
    setDragOver(false);
    if (e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    const list = [...e.dataTransfer.files];
    if (list.length) void files.upload(list);
  };

  const sortHeader = (key: SortKey, label: string, className?: string) => (
    <button
      className={cn("inline-flex items-center gap-1 hover:text-fg", sort.key === key && "text-fg", className)}
      onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }))}
    >
      {label}
      {sort.key === key ? sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : null}
    </button>
  );

  const searching = debounced.length > 0;

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <nav className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto text-[13.5px]">
          {crumbs(path).map((c, i, all) => (
            <span key={c.path} className="flex shrink-0 items-center gap-0.5">
              <button
                className={cn("rounded-lg px-1.5 py-1 transition-colors duration-[120ms] hover:bg-hover", i === all.length - 1 ? "font-semibold" : "text-muted")}
                onClick={() => go(c.path)}
              >
                {c.label}
              </button>
              {i < all.length - 1 ? <ChevronRight className="size-3.5 text-muted" /> : null}
            </span>
          ))}
        </nav>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={mode === "name" ? "Dateien suchen …" : "In Dateien suchen …"} className="h-9 pr-8 pl-9 text-[13.5px]" />
          {search ? (
            <button aria-label="Suche leeren" className="absolute top-1/2 right-2 -translate-y-1/2 text-muted hover:text-fg" onClick={() => setSearch("")}>
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <Segmented value={mode} onChange={setMode} options={[{ value: "name", label: "Name" }, { value: "content", label: "Inhalt" }]} />
        <div className="flex items-center">
          <IconButton label="Neuer Ordner" size="sm" onClick={() => setNaming({ kind: "mkdir" })}>
            <FolderPlus />
          </IconButton>
          <IconButton label="Hochladen" size="sm" onClick={() => fileInput.current?.click()}>
            <Upload />
          </IconButton>
          <IconButton label={hidden ? "Versteckte ausblenden" : "Versteckte zeigen"} size="sm" onClick={() => setHidden((h) => !h)}>
            {hidden ? <EyeOff /> : <Eye />}
          </IconButton>
          <IconButton label="Aktualisieren" size="sm" onClick={() => void files.refresh()}>
            <RefreshCw />
          </IconButton>
          <IconButton
            label={view === "list" ? "Kacheln" : "Liste"}
            size="sm"
            onClick={() => {
              const v = view === "list" ? "grid" : "list";
              setView(v);
              localStorage.setItem(VIEW_KEY, v);
            }}
          >
            {view === "list" ? <LayoutGrid /> : <List />}
          </IconButton>
        </div>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            e.target.value = "";
            if (list.length) void files.upload(list);
          }}
        />
      </div>

      {files.uploads.length ? (
        <div className="shrink-0 space-y-1 border-b border-border px-4 py-2">
          {files.uploads.map((u) => (
            <div key={u.id} className="flex items-center gap-3 text-[12.5px]">
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className="h-1 w-40 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full bg-fg transition-[width] duration-150 ease-out" style={{ width: `${Math.round(u.progress * 100)}%` }} />
              </span>
              <span className="w-9 text-right text-muted tabular-nums">{Math.round(u.progress * 100)}%</span>
            </div>
          ))}
        </div>
      ) : null}

      <div
        data-dropzone
        className={cn("scroll-area relative min-h-0 flex-1 px-2 py-2", dragOver && "bg-hover")}
        onClick={(e) => e.target === e.currentTarget && setSelected([])}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(false);
        }}
        onDrop={onDrop}
      >
        {searching ? (
          <SearchResults root={path} query={debounced} mode={mode} hidden={hidden} onOpenFolder={go} onPreview={(p) => void previewPath(p)} />
        ) : files.list.isLoading ? (
          <div className="flex justify-center py-16 text-muted">
            <Spinner className="size-5" />
          </div>
        ) : files.list.error ? (
          <p className="py-16 text-center text-[13px] text-muted">{errorMessage(files.list.error)}</p>
        ) : entries.length === 0 ? (
          <div className="pointer-events-none flex flex-col items-center gap-2 py-20 text-center text-[13px] text-muted">
            <FolderOpen className="size-6" />
            Dieser Ordner ist leer. Zieh Dateien hierher, um sie hochzuladen.
          </div>
        ) : view === "list" ? (
          <div role="grid">
            <div className="grid h-8 grid-cols-[minmax(0,1fr)_88px_150px] items-center gap-3 px-3 text-[12px] text-muted">
              {sortHeader("name", "Name")}
              {sortHeader("size", "Größe", "justify-end")}
              {sortHeader("mtime", "Geändert", "justify-end")}
            </div>
            {entries.map((e) => (
              <FileRow key={e.path} entry={e} selected={selectedEntries} isSelected={selected.includes(e.path)} actions={actions} onSelect={select} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-1">
            {entries.map((e) => (
              <FileTile key={e.path} entry={e} selected={selectedEntries} isSelected={selected.includes(e.path)} actions={actions} onSelect={select} />
            ))}
          </div>
        )}
        {dragOver ? (
          <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-2xl border-2 border-dashed border-fg/30 text-[13px] font-medium">
            In {displayPath(path)} hochladen
          </div>
        ) : null}
      </div>

      <FilePreview entry={preview} onClose={() => setPreview(null)} />
      <NameDialog
        open={naming !== null}
        onOpenChange={(o) => !o && setNaming(null)}
        title={naming?.kind === "rename" ? "Umbenennen" : "Neuer Ordner"}
        initial={naming?.kind === "rename" ? naming.entry.name : "Neuer Ordner"}
        confirmLabel={naming?.kind === "rename" ? "Umbenennen" : "Anlegen"}
        onSubmit={async (name) => {
          if (naming?.kind === "rename") await files.rename(naming.entry, name);
          else await files.mkdir(name);
        }}
      />
      <MoveDialog
        open={moving !== null}
        count={moving?.length ?? 0}
        start={path}
        onOpenChange={(o) => !o && setMoving(null)}
        onSubmit={async (toDir) => {
          if (moving) await files.move(moving.map((m) => m.path), toDir);
        }}
      />
      <Confirm
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        danger
        title={deleting && deleting.length > 1 ? `${deleting.length} Einträge löschen?` : `„${deleting?.[0]?.name ?? ""}“ löschen?`}
        description={deleting?.some((d) => d.dir) ? "Ordner werden mit ihrem ganzen Inhalt gelöscht. Das lässt sich nicht rückgängig machen." : "Das lässt sich nicht rückgängig machen."}
        confirmLabel="Löschen"
        onConfirm={() => {
          const list = deleting ?? [];
          setDeleting(null);
          setSelected([]);
          void files.remove(list.map((d) => d.path));
        }}
      />
      <Confirm
        open={files.conflict !== null}
        onOpenChange={(o) => !o && files.conflict?.resolve(false)}
        title={`„${files.conflict?.name ?? ""}“ ersetzen?`}
        description="Eine Datei mit diesem Namen gibt es hier schon."
        confirmLabel="Ersetzen"
        onConfirm={() => files.conflict?.resolve(true)}
      />
    </div>
  );
}
