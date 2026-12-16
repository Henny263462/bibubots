import { nativeImage, type NativeImage } from "electron";
import { join } from "node:path";

/**
 * Icons generated from assets/icon.svg by scripts/icons.mjs (apps/desktop/build/),
 * copied to dist/icons by build.mjs. `@2x` variants are picked up automatically by Electron.
 */
const ICONS_DIR = join(__dirname, "icons");
const load = (file: string) => nativeImage.createFromPath(join(ICONS_DIR, file));

/** Tray icon: macOS template image (system-tinted), elsewhere the ink figure on a white disc. */
export function trayIcon(): NativeImage {
  if (process.platform === "darwin") {
    const img = load("trayTemplate.png");
    img.setTemplateImage(true);
    return img;
  }
  return load("tray.png");
}

/** Window icon (Windows/Linux; packaged builds also get the electron-builder icon). */
export function windowIcon(): NativeImage {
  return load("icon.png").resize({ width: 256, height: 256, quality: "best" });
}

/** Small red dot for the Windows taskbar overlay badge. */
export function badgeOverlay(): NativeImage {
  return load("badge.png");
}
