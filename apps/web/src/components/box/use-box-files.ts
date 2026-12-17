"use client";

import type { BoxFileEntry } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { joinPath, uploadFile } from "@/lib/box-files";
import { errorMessage } from "@/lib/utils";

export interface UploadItem {
  id: string;
  name: string;
  progress: number;
}

export const filesKey = (path: string, hidden: boolean) => ["box", "files", path, hidden ? "1" : "0"] as const;

/** Listing + all mutations of the box file browser. Errors become German toasts. */
export function useBoxFiles(path: string, hidden: boolean) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: filesKey(path, hidden),
    queryFn: () => api.call("GET /api/box/files", { query: { path, hidden: hidden ? "1" : "0" } }),
    staleTime: 5_000,
    retry: 1,
  });
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  /** Pending "replace existing file?" question of an upload. */
  const [conflict, setConflict] = useState<{ name: string; resolve: (replace: boolean) => void } | null>(null);
  const askReplace = (name: string) => new Promise<boolean>((resolve) => setConflict({ name, resolve: (v) => (setConflict(null), resolve(v)) }));

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ["box", "files"] }), [qc]);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      try {
        const r = await fn();
        if (success) toast.success(success);
        return r;
      } catch (err) {
        toast.error(errorMessage(err));
        return undefined;
      } finally {
        void refresh();
      }
    },
    [refresh],
  );

  const mkdir = (name: string) => run(() => api.call("POST /api/box/files/mkdir", { body: { path: joinPath(path, name) } }));
  const rename = (entry: BoxFileEntry, name: string) => run(() => api.call("POST /api/box/files/rename", { body: { path: entry.path, name } }));
  const move = (paths: string[], toDir: string) =>
    run(() => api.call("POST /api/box/files/move", { body: { paths, toDir } }), paths.length > 1 ? `${paths.length} Einträge verschoben` : "Verschoben");
  const remove = (paths: string[]) =>
    run(() => api.call("POST /api/box/files/delete", { body: { paths } }), paths.length > 1 ? `${paths.length} Einträge gelöscht` : "Gelöscht");

  const upload = useCallback(
    async (files: File[], dir = path) => {
      for (const file of files) {
        const id = `${file.name}-${Math.random().toString(36).slice(2)}`;
        setUploads((u) => [...u, { id, name: file.name, progress: 0 }]);
        const onProgress = (p: number) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: p } : x)));
        try {
          await uploadFile(dir, file, onProgress).catch(async (err: Error & { status?: number }) => {
            if (err.status !== 409) throw err;
            if (!(await askReplace(file.name))) return;
            await uploadFile(dir, file, onProgress, true);
          });
        } catch (err) {
          toast.error(`${file.name}: ${errorMessage(err)}`);
        } finally {
          setUploads((u) => u.filter((x) => x.id !== id));
          void refresh();
        }
      }
    },
    [path, refresh],
  );

  return { list, uploads, conflict, refresh, mkdir, rename, move, remove, upload };
}
