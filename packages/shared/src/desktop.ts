/**
 * API the Electron preload exposes to the web app as `window.bibuDesktop`.
 * The web app checks for it to render a custom title bar and use desktop features.
 */
export interface BibuDesktop {
  platform: "win32" | "darwin" | "linux";
  appVersion: string;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    isMaximized(): Promise<boolean>;
    /** Returns an unsubscribe function. */
    onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  };
  /** Unread/approval count on the dock/taskbar icon. 0 clears it. */
  setBadgeCount(count: number): void;
  openExternal(url: string): void;
  /** Lets the user switch to another BibuBots server (opens the local server picker). */
  changeServer(): void;
  /** Start the app with the system (Windows/macOS). */
  getAutostart(): Promise<boolean>;
  setAutostart(on: boolean): Promise<void>;
}

/** Height of the custom title bar drag region in px (web app reserves this space when bibuDesktop exists). */
export const DESKTOP_TITLEBAR_HEIGHT = 40;
