import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { BibuDesktop } from "@bibubots/shared";
import { IPC, VERSION_ARG, type BibuLocal } from "./ipc";

// Sandboxed preload: only "electron" may be required; everything else is bundled by esbuild.

const appVersion = process.argv.find((a) => a.startsWith(VERSION_ARG))?.slice(VERSION_ARG.length) ?? "0.0.0";
const platform = (["win32", "darwin", "linux"] as const).find((p) => p === process.platform) ?? "linux";

const desktop = {
  platform,
  appVersion,
  window: {
    minimize: () => ipcRenderer.send(IPC.minimize),
    toggleMaximize: () => ipcRenderer.send(IPC.toggleMaximize),
    close: () => ipcRenderer.send(IPC.close),
    isMaximized: () => ipcRenderer.invoke(IPC.isMaximized) as Promise<boolean>,
    onMaximizedChange(cb: (maximized: boolean) => void) {
      const listener = (_e: IpcRendererEvent, maximized: unknown) => cb(Boolean(maximized));
      ipcRenderer.on(IPC.maximizedChanged, listener);
      return () => {
        ipcRenderer.removeListener(IPC.maximizedChanged, listener);
      };
    },
  },
  setBadgeCount: (count: number) => ipcRenderer.send(IPC.setBadgeCount, Math.max(0, Math.floor(Number(count) || 0))),
  openExternal: (url: string) => ipcRenderer.send(IPC.openExternal, String(url)),
  changeServer: () => ipcRenderer.send(IPC.changeServer),
  getAutostart: () => ipcRenderer.invoke(IPC.getAutostart) as Promise<boolean>,
  setAutostart: async (on: boolean) => {
    await ipcRenderer.invoke(IPC.setAutostart, Boolean(on));
  },
} satisfies BibuDesktop;

contextBridge.exposeInMainWorld("bibuDesktop", desktop);

if (location.protocol === "file:") {
  const local = {
    state: () => ipcRenderer.invoke(IPC.localState),
    checkServer: (url: string) => ipcRenderer.invoke(IPC.checkServer, String(url)),
    saveServer: (url: string) => ipcRenderer.invoke(IPC.saveServer, String(url)),
    retry: () => ipcRenderer.send(IPC.retry),
    cancelPicker: () => ipcRenderer.send(IPC.cancelPicker),
    changeServer: () => ipcRenderer.send(IPC.changeServer),
  } satisfies BibuLocal;
  contextBridge.exposeInMainWorld("bibuLocal", local);
}
