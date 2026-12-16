import type { BibuDesktop } from "@bibubots/shared";

export function getDesktop(): BibuDesktop | null {
  if (typeof window === "undefined") return null;
  return window.bibuDesktop ?? null;
}

/** Open a URL outside the app (system browser in Electron, new tab on the web). */
export function openExternal(url: string) {
  const d = getDesktop();
  if (d) d.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
