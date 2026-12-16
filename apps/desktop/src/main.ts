import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeTheme,
  net,
  screen,
  session,
  shell,
  Tray,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type Rectangle,
  type WebContents,
} from "electron";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, normalizeServerUrl, saveConfig, type WindowBounds } from "./config";
import { badgeOverlay, trayIcon, windowIcon } from "./icons";
import { IPC, VERSION_ARG, type CheckServerResult, type LocalState } from "./ipc";

const APP_ID = "app.bibubots.desktop";
const PROTOCOL = "bibubots";
const IS_DEV = !app.isPackaged;
const IS_MAC = process.platform === "darwin";
const IS_WIN = process.platform === "win32";
const PAGES_DIR = join(__dirname, "pages");
const PAGES_URL = pathToFileURL(PAGES_DIR).href;
/** Started by the OS at login (autostart) → stay in the tray. */
const startHidden = () =>
  process.argv.includes("--hidden") || (IS_MAC && app.getLoginItemSettings().wasOpenedAtLogin);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
/** Path from a deep link that should be opened once the server is loaded, e.g. "/chat/abc". */
let pendingPath: string | null = null;
let retryAttempt = 0;
let view: "app" | "offline" | "picker" | "none" = "none";
let badgeCount = 0;

// ---------------------------------------------------------------- server

/** Dev override via BIBU_SERVER_URL, otherwise the stored server. */
function currentServer(): string | null {
  const env = process.env.BIBU_SERVER_URL;
  if (env) {
    const n = normalizeServerUrl(env);
    if (n) return n;
  }
  return loadConfig().serverUrl;
}

function serverOrigin(): string | null {
  const s = currentServer();
  if (!s) return null;
  try {
    return new URL(s).origin;
  } catch {
    return null;
  }
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const isServerUrl = (url: string) => {
  const o = serverOrigin();
  return o !== null && originOf(url) === o;
};
const isLocalPage = (url: string) => url.startsWith(PAGES_URL);

async function probeServer(url: string): Promise<CheckServerResult> {
  try {
    const res = await net.fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, error: `Server antwortet mit Status ${res.status}.` };
    let version: string | undefined;
    try {
      const body = (await res.json()) as { ok?: unknown; version?: unknown };
      if (typeof body.version === "string") version = body.version;
      if (body.ok === false) return { ok: false, error: "Der Server meldet ein Problem." };
    } catch {
      return { ok: false, error: "Das ist kein BibuBots-Server." };
    }
    return { ok: true, url, version };
  } catch (err) {
    const msg = err instanceof Error && err.name === "TimeoutError" ? "Zeitüberschreitung." : "Server nicht erreichbar.";
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------- views

async function openServer(path?: string | null): Promise<void> {
  const win = mainWindow;
  if (!win) return;
  const server = currentServer();
  if (!server) {
    showPicker();
    return;
  }
  const check = await probeServer(server);
  if (!check.ok) {
    if (path) pendingPath = path;
    showOffline(server);
    return;
  }
  retryAttempt = 0;
  view = "app";
  const target = path ?? pendingPath ?? "/";
  pendingPath = null;
  win.loadURL(server + (target.startsWith("/") ? target : `/${target}`)).catch(() => {
    // did-fail-load handles the offline page.
  });
}

function showOffline(server: string): void {
  const win = mainWindow;
  if (!win) return;
  retryAttempt++;
  // Backoff: 2, 4, 8, 16, 32, 60, 60 … seconds
  const delay = Math.min(60, 2 ** Math.min(retryAttempt, 6));
  view = "offline";
  void win.loadFile(join(PAGES_DIR, "offline.html"), { query: { server, delay: String(delay) } });
}

function showPicker(): void {
  const win = mainWindow;
  if (!win) return;
  view = "picker";
  const server = currentServer();
  void win.loadFile(join(PAGES_DIR, "server.html"), { query: server ? { current: server } : {} });
}

// ---------------------------------------------------------------- window

const themeBackground = () => (nativeTheme.shouldUseDarkColors ? "#0A0A0A" : "#FFFFFF");

function boundsVisible(b: WindowBounds): boolean {
  if (b.x === undefined || b.y === undefined) return false;
  const rect: Rectangle = { x: b.x, y: b.y, width: b.width, height: b.height };
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return rect.x < a.x + a.width - 40 && rect.x + rect.width > a.x + 40 && rect.y >= a.y - 10 && rect.y < a.y + a.height - 40;
  });
}

function createWindow(): BrowserWindow {
  const cfg = loadConfig();
  const b = cfg.bounds;
  const pos = boundsVisible(b) ? { x: b.x, y: b.y } : {};
  const win = new BrowserWindow({
    ...pos,
    width: Math.max(720, b.width),
    height: Math.max(480, b.height),
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: "BibuBots",
    backgroundColor: themeBackground(),
    ...(IS_MAC
      ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 14, y: 13 } }
      : { frame: false, icon: windowIcon() }),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: IS_DEV,
      spellcheck: true,
      additionalArguments: [`${VERSION_ARG}${app.getVersion()}`],
    },
  });

  win.once("ready-to-show", () => {
    if (cfg.bounds.maximized) win.maximize();
    if (!startHidden() || !tray) win.show();
  });

  const sendMaximized = () => win.webContents.send(IPC.maximizedChanged, win.isMaximized());
  win.on("maximize", sendMaximized);
  win.on("unmaximize", sendMaximized);
  win.on("enter-full-screen", sendMaximized);
  win.on("leave-full-screen", sendMaximized);

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const persistBounds = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const nb = win.getNormalBounds();
    saveConfig({ bounds: { x: nb.x, y: nb.y, width: nb.width, height: nb.height, maximized: win.isMaximized() } });
  };
  const schedulePersist = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistBounds, 500);
  };
  win.on("resize", schedulePersist);
  win.on("move", schedulePersist);
  win.on("maximize", schedulePersist);
  win.on("unmaximize", schedulePersist);

  win.on("close", (e) => {
    persistBounds();
    if (isQuitting) return;
    // macOS: closing hides the window (app keeps running in dock/menu bar).
    if (IS_MAC || (loadConfig().minimizeToTray && tray)) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  hardenWebContents(win.webContents);
  return win;
}

function showWindow(): void {
  if (!mainWindow) {
    mainWindow = createWindow();
    void openServer();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ---------------------------------------------------------------- web contents hardening

const ZOOM_KEYS = new Set(["+", "-", "=", "0", "Add", "Subtract", "NumpadAdd", "NumpadSubtract", "Plus", "Minus"]);

function openExternalSafe(url: string): void {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") void shell.openExternal(u.toString());
  } catch {
    // ignore invalid urls
  }
}

function hardenWebContents(wc: WebContents): void {
  // Navigation: stay on the server origin; everything else opens in the system browser.
  wc.on("will-navigate", (details) => {
    const url = details.url;
    if (isServerUrl(url) || isLocalPage(url)) return;
    details.preventDefault();
    openExternalSafe(url);
  });
  wc.on("will-redirect", (details) => {
    if (!details.isMainFrame) return;
    const url = details.url;
    if (isServerUrl(url) || isLocalPage(url)) return;
    details.preventDefault();
    openExternalSafe(url);
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (isServerUrl(url)) {
      // Same-origin popups (e.g. attachments) open in the main window; downloads are handled by the session.
      void wc.loadURL(url);
    } else {
      openExternalSafe(url);
    }
    return { action: "deny" };
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());

  wc.on("did-fail-load", (_e, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 /* ERR_ABORTED */) return;
    if (isLocalPage(validatedURL)) return;
    const server = currentServer();
    if (server) showOffline(server);
  });
  wc.on("render-process-gone", (_e, details) => {
    if (details.reason === "clean-exit") return;
    if (view === "app") void openServer();
  });

  // Zoom: disabled (fixed layout like a native app).
  wc.on("did-finish-load", () => {
    void wc.setVisualZoomLevelLimits(1, 1);
    wc.setZoomLevel(0);
  });
  wc.on("zoom-changed", () => wc.setZoomLevel(0));
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const mod = IS_MAC ? input.meta : input.control;
    if (mod && (ZOOM_KEYS.has(input.key) || ZOOM_KEYS.has(input.code))) e.preventDefault();
    if (!IS_DEV) {
      // No devtools / reload shortcuts in production.
      if (input.key === "F12") e.preventDefault();
      if (mod && input.shift && (input.key === "I" || input.key === "i" || input.key === "J" || input.key === "j")) e.preventDefault();
    }
  });

  // Context menu: only for editable fields and selected text (German labels).
  wc.on("context-menu", (_e, params) => {
    let template: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      template = [
        { label: "Ausschneiden", role: "cut", enabled: params.editFlags.canCut },
        { label: "Kopieren", role: "copy", enabled: params.editFlags.canCopy },
        { label: "Einfügen", role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { label: "Alles auswählen", role: "selectAll", enabled: params.editFlags.canSelectAll },
      ];
      if (params.misspelledWord && params.dictionarySuggestions.length > 0) {
        template = [
          ...params.dictionarySuggestions.slice(0, 4).map(
            (s): MenuItemConstructorOptions => ({ label: s, click: () => wc.replaceMisspelling(s) }),
          ),
          { type: "separator" },
          ...template,
        ];
      }
    } else if (params.selectionText.trim().length > 0) {
      template = [{ label: "Kopieren", role: "copy" }];
    }
    if (IS_DEV) {
      template.push({ type: "separator" }, { label: "Element untersuchen", click: () => wc.inspectElement(params.x, params.y) });
    }
    if (template.length === 0) return;
    Menu.buildFromTemplate(template).popup();
  });
}

// ---------------------------------------------------------------- session & permissions

const ALLOWED_PERMISSIONS = new Set<string>(["notifications", "clipboard-sanitized-write"]);

function setupSession(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = details.requestingUrl || wc.getURL();
    callback(ALLOWED_PERMISSIONS.has(permission) && isServerUrl(url));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && requestingOrigin === serverOrigin();
  });
}

// ---------------------------------------------------------------- menu & tray

function setupMenu(): void {
  if (!IS_MAC) {
    // No menu bar → also removes default reload/zoom/devtools accelerators.
    Menu.setApplicationMenu(null);
    return;
  }
  // macOS needs an app + edit menu for standard shortcuts (copy/paste, hide, quit).
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "BibuBots",
        submenu: [
          { role: "about", label: "Über BibuBots" },
          { type: "separator" },
          { label: "Server ändern …", click: () => showPickerFromAnywhere() },
          { type: "separator" },
          { role: "hide", label: "BibuBots ausblenden" },
          { role: "hideOthers", label: "Andere ausblenden" },
          { role: "unhide", label: "Alle einblenden" },
          { type: "separator" },
          { role: "quit", label: "BibuBots beenden" },
        ],
      },
      {
        label: "Bearbeiten",
        submenu: [
          { role: "undo", label: "Widerrufen" },
          { role: "redo", label: "Wiederholen" },
          { type: "separator" },
          { role: "cut", label: "Ausschneiden" },
          { role: "copy", label: "Kopieren" },
          { role: "paste", label: "Einfügen" },
          { role: "selectAll", label: "Alles auswählen" },
        ],
      },
      {
        label: "Fenster",
        submenu: [
          { role: "minimize", label: "Im Dock ablegen" },
          { role: "zoom", label: "Zoomen" },
          { role: "close", label: "Fenster schließen" },
          ...(IS_DEV ? [{ type: "separator" as const }, { role: "toggleDevTools" as const, label: "Entwicklerwerkzeuge" }, { role: "reload" as const, label: "Neu laden" }] : []),
        ],
      },
    ]),
  );
}

function setupTray(): void {
  tray = new Tray(trayIcon());
  tray.setToolTip("BibuBots");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Öffnen", click: () => showWindow() },
      { type: "separator" },
      {
        label: "Beenden",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", () => showWindow());
}

function showPickerFromAnywhere(): void {
  showWindow();
  showPicker();
}

// ---------------------------------------------------------------- badge

function setBadge(count: number): void {
  badgeCount = count;
  if (IS_WIN) {
    mainWindow?.setOverlayIcon(count > 0 ? badgeOverlay() : null, count > 0 ? `${count} ungelesen` : "");
  } else {
    app.setBadgeCount(count);
  }
  tray?.setToolTip(count > 0 ? `BibuBots · ${count} neu` : "BibuBots");
}

// ---------------------------------------------------------------- deep links

/** "bibubots://chat/abc?x=1" → "/chat/abc?x=1". */
function deepLinkToPath(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== `${PROTOCOL}:`) return null;
    const path = `${u.host ? `/${u.host}` : ""}${u.pathname === "/" ? "" : u.pathname}${u.search}${u.hash}`;
    return path || "/";
  } catch {
    return null;
  }
}

function handleDeepLink(raw: string): void {
  const path = deepLinkToPath(raw);
  if (!path) return;
  if (!app.isReady() || !mainWindow) {
    pendingPath = path;
    return;
  }
  showWindow();
  if (view === "app") {
    const server = currentServer();
    if (server) void mainWindow.loadURL(server + path);
  } else {
    pendingPath = path;
    if (view === "offline") void openServer(path);
  }
}

const findDeepLink = (argv: string[]) => argv.find((a) => a.startsWith(`${PROTOCOL}://`));

function registerProtocol(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    // Dev: `electron .` → register with the app path as argument.
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1]!)]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

// ---------------------------------------------------------------- IPC

function senderUrl(e: IpcMainEvent | IpcMainInvokeEvent): string {
  return e.senderFrame?.url ?? "";
}
const fromApp = (e: IpcMainEvent | IpcMainInvokeEvent) => {
  const url = senderUrl(e);
  return isServerUrl(url) || isLocalPage(url);
};
const fromLocal = (e: IpcMainEvent | IpcMainInvokeEvent) => isLocalPage(senderUrl(e));
const winOf = (e: IpcMainEvent | IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);

function setupIpc(): void {
  ipcMain.on(IPC.minimize, (e) => {
    if (fromApp(e)) winOf(e)?.minimize();
  });
  ipcMain.on(IPC.toggleMaximize, (e) => {
    if (!fromApp(e)) return;
    const win = winOf(e);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on(IPC.close, (e) => {
    if (fromApp(e)) winOf(e)?.close();
  });
  ipcMain.handle(IPC.isMaximized, (e) => (fromApp(e) ? (winOf(e)?.isMaximized() ?? false) : false));
  ipcMain.on(IPC.setBadgeCount, (e, count: unknown) => {
    if (!fromApp(e)) return;
    const n = Math.max(0, Math.min(9999, Math.floor(Number(count) || 0)));
    if (n !== badgeCount) setBadge(n);
  });
  ipcMain.on(IPC.openExternal, (e, url: unknown) => {
    if (fromApp(e) && typeof url === "string") openExternalSafe(url);
  });
  ipcMain.on(IPC.changeServer, (e) => {
    if (fromApp(e)) showPicker();
  });
  ipcMain.handle(IPC.getAutostart, (e) => {
    if (!fromApp(e) || process.platform === "linux") return false;
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle(IPC.setAutostart, (e, on: unknown) => {
    if (!fromApp(e) || process.platform === "linux") return;
    app.setLoginItemSettings({ openAtLogin: Boolean(on), args: ["--hidden"] });
  });

  // Local pages
  ipcMain.handle(IPC.localState, (e): LocalState | null => {
    if (!fromLocal(e)) return null;
    return { serverUrl: currentServer(), platform: process.platform };
  });
  ipcMain.handle(IPC.checkServer, async (e, input: unknown): Promise<CheckServerResult> => {
    if (!fromLocal(e) || typeof input !== "string") return { ok: false, error: "Nicht erlaubt." };
    const url = normalizeServerUrl(input);
    if (!url) return { ok: false, error: "Bitte eine gültige Adresse eingeben." };
    return probeServer(url);
  });
  ipcMain.handle(IPC.saveServer, async (e, input: unknown): Promise<CheckServerResult> => {
    if (!fromLocal(e) || typeof input !== "string") return { ok: false, error: "Nicht erlaubt." };
    const url = normalizeServerUrl(input);
    if (!url) return { ok: false, error: "Bitte eine gültige Adresse eingeben." };
    const check = await probeServer(url);
    if (!check.ok) return check;
    saveConfig({ serverUrl: url });
    if (process.env.BIBU_SERVER_URL) delete process.env.BIBU_SERVER_URL; // explicit choice wins over the dev override
    retryAttempt = 0;
    setImmediate(() => void openServer());
    return check;
  });
  ipcMain.on(IPC.retry, (e) => {
    if (fromLocal(e)) void openServer();
  });
  ipcMain.on(IPC.cancelPicker, (e) => {
    if (fromLocal(e) && currentServer()) void openServer();
  });
}

// ---------------------------------------------------------------- lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (IS_WIN) app.setAppUserModelId(APP_ID);
  registerProtocol();

  const initialLink = findDeepLink(process.argv);
  if (initialLink) pendingPath = deepLinkToPath(initialLink);

  app.on("second-instance", (_e, argv) => {
    const link = findDeepLink(argv);
    if (link) handleDeepLink(link);
    else showWindow();
  });
  // macOS delivers deep links via open-url (may fire before ready).
  app.on("open-url", (e, url) => {
    e.preventDefault();
    handleDeepLink(url);
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });
  app.on("window-all-closed", () => {
    if (!IS_MAC) app.quit();
  });
  app.on("activate", () => showWindow());

  // Block any additional web contents from doing something unexpected.
  app.on("web-contents-created", (_e, wc) => {
    wc.on("will-attach-webview", (ev) => ev.preventDefault());
  });

  void app.whenReady().then(() => {
    nativeTheme.on("updated", () => {
      mainWindow?.setBackgroundColor(themeBackground());
    });
    setupSession();
    setupMenu();
    setupIpc();
    mainWindow = createWindow();
    try {
      setupTray();
    } catch (err) {
      console.error("[tray] unavailable", err);
    }
    void openServer();
  });
}
