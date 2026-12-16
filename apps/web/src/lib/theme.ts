export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "bibu-theme";

/** Inline script for <head>: applies theme + desktop flags before first paint (no flash). */
export const themeScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("${THEME_KEY}")||"system";var dark=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(dark)d.classList.add("dark");if(window.bibuDesktop){d.classList.add("is-desktop");d.dataset.platform=window.bibuDesktop.platform;}}catch(e){}})();`;

function resolve(pref: ThemePref) {
  return pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {}
  const dark = resolve(pref);
  if (root.classList.contains("dark") === dark) return;
  root.classList.add("no-transitions");
  root.classList.toggle("dark", dark);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("no-transitions")));
  const meta = document.querySelector('meta[name="theme-color"]:not([media])');
  meta?.setAttribute("content", dark ? "#0A0A0A" : "#FFFFFF");
}

export function getStoredTheme(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {}
  return "system";
}
