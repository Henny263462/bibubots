import { BOX_HOME, type BoxFileEntry } from "@bibubots/shared";

/** Kind of preview a file gets in the box file browser. */
export type PreviewKind = "image" | "pdf" | "markdown" | "text" | "none";

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const TEXT =
  /\.(txt|log|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|env|xml|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|fish|sql|lua|swift|r|pl|diff|patch|gitignore|dockerfile|makefile|lock)$/i;
const TEXT_NAMES = /^(readme|license|makefile|dockerfile|\.bashrc|\.profile|\.bash_profile|\.gitconfig|\.npmrc)$/i;

export function previewKind(name: string): PreviewKind {
  if (IMAGE.test(name)) return "image";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.(md|markdown|mdx)$/i.test(name)) return "markdown";
  if (TEXT.test(name) || TEXT_NAMES.test(name)) return "text";
  return "none";
}

/** Max size for text/markdown previews. */
export const TEXT_PREVIEW_MAX = 1024 * 1024;

export function downloadUrl(path: string, inline = false): string {
  const q = new URLSearchParams({ path });
  if (inline) q.set("inline", "1");
  return `/api/box/files/download?${q.toString()}`;
}

/** Breadcrumb segments of a box path, starting with the home ("Box"). */
export function crumbs(path: string): { label: string; path: string }[] {
  const out = [{ label: "Box", path: BOX_HOME }];
  const rest = path.startsWith(BOX_HOME) ? path.slice(BOX_HOME.length) : "";
  let cur = BOX_HOME;
  for (const seg of rest.split("/").filter(Boolean)) {
    cur = `${cur}/${seg}`;
    out.push({ label: seg, path: cur });
  }
  return out;
}

export const parentOf = (path: string) => (path === BOX_HOME ? BOX_HOME : path.slice(0, path.lastIndexOf("/")) || BOX_HOME);
export const joinPath = (dir: string, name: string) => `${dir.replace(/\/+$/, "")}/${name}`;
/** Path relative to the home for display ("~/docs/a.txt"). */
export const displayPath = (path: string) => (path === BOX_HOME ? "~" : path.startsWith(`${BOX_HOME}/`) ? `~/${path.slice(BOX_HOME.length + 1)}` : path);

export type SortKey = "name" | "mtime" | "size";

export function sortEntries(entries: BoxFileEntry[], key: SortKey, dir: "asc" | "desc"): BoxFileEntry[] {
  const f = dir === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    const v = key === "name" ? a.name.localeCompare(b.name, "de", { numeric: true }) : key === "mtime" ? a.mtime - b.mtime : a.size - b.size;
    return (v || a.name.localeCompare(b.name, "de")) * f;
  });
}

/** Upload one file with progress (XHR: fetch has no upload progress). Rejects with the server's German error. */
export function uploadFile(dirPath: string, file: File, onProgress: (fraction: number) => void, overwrite = false): Promise<BoxFileEntry> {
  return new Promise((resolve, reject) => {
    const q = new URLSearchParams({ path: joinPath(dirPath, file.name) });
    if (overwrite) q.set("overwrite", "1");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/box/files/upload?${q.toString()}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as BoxFileEntry);
      else {
        const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `Upload fehlgeschlagen (${xhr.status})`;
        reject(Object.assign(new Error(msg), { status: xhr.status }));
      }
    };
    xhr.onerror = () => reject(new Error("Upload fehlgeschlagen. Verbindung prüfen."));
    xhr.send(file);
  });
}

/** Trigger a browser download of a box file. */
export function downloadFile(path: string) {
  const a = document.createElement("a");
  a.href = downloadUrl(path);
  a.download = path.split("/").pop() ?? "datei";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
