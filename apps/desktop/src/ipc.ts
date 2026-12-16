/** IPC channel names shared by main and preload. All prefixed with "bibu:". */
export const IPC = {
  minimize: "bibu:window:minimize",
  toggleMaximize: "bibu:window:toggle-maximize",
  close: "bibu:window:close",
  isMaximized: "bibu:window:is-maximized",
  maximizedChanged: "bibu:window:maximized-changed",
  setBadgeCount: "bibu:badge",
  openExternal: "bibu:open-external",
  changeServer: "bibu:change-server",
  getAutostart: "bibu:autostart:get",
  setAutostart: "bibu:autostart:set",
  // Local pages (file://) only
  localState: "bibu:local:state",
  checkServer: "bibu:local:check-server",
  saveServer: "bibu:local:save-server",
  retry: "bibu:local:retry",
  cancelPicker: "bibu:local:cancel-picker",
} as const;

export interface LocalState {
  serverUrl: string | null;
  platform: NodeJS.Platform;
}

export interface CheckServerResult {
  ok: boolean;
  /** Normalized URL when ok. */
  url?: string;
  version?: string;
  error?: string;
}

/** API for the bundled offline/server pages, exposed as `window.bibuLocal` on file:// only. */
export interface BibuLocal {
  state(): Promise<LocalState>;
  checkServer(url: string): Promise<CheckServerResult>;
  saveServer(url: string): Promise<CheckServerResult>;
  retry(): void;
  cancelPicker(): void;
  changeServer(): void;
}

export const VERSION_ARG = "--bibu-version=";
