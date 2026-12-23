// FORMULADOTA Overlay: a transparent, click-through, always-on-top window over the game.
// It starts the companion (which receives Dota's Game State Integration feed) and shows its /overlay page.
// The window is an ordinary desktop window; nothing is injected into Dota. Dota must run in borderless-windowed mode.
//
// Safety properties:
//  - The window can never take keyboard focus (focusable: false), so a click on it cannot pull you out of the game.
//  - It ignores the mouse entirely unless interact mode is on (Ctrl+Alt+Space) or "buttons always clickable" is set.
//  - It cannot be closed by accident: closing is refused except when the user explicitly exits the app.
//  - The only thing it ever reads besides the companion is a screenshot of the top bar, to recognise the hero portraits.
//  - If the companion process, the page or the renderer dies, it is restarted; the window stays on top.
const { app, dialog, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, screen, shell, desktopCapturer, safeStorage, session } = require("electron");
const fs = require("node:fs");
const scan = require("./scan");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");
const { pathToFileURL } = require("node:url");
const { createAPI, createStorage, createSession } = require("./license");

const { createUpdater, updateRequestAllowed } = require("./overlay-updater");
const { overlayUpdatePublisher, overlayUpdatePublicKey } = require("./package.json");
app.setName("FORMULADOTA Overlay"); // same Roaming profile and DPAPI binding as the portable 0.2.1
app.setAppUserModelId("br.com.formuladota.overlay");
let releaseUpdater, updateInterval, firstUpdateCheck;

const PORT = 4700;
const URL = `http://127.0.0.1:${PORT}`;
let win, tray, companion, licenseWindow, licenseSession, visible = true, interact = false, quitting = false;
let activeRuntime = null, registerRuntimeHotkeys = () => {}, warnedNoDota = false;
const licenseFile = path.join(__dirname, "license.html");
const licensePage = pathToFileURL(licenseFile).href;

process.on("uncaughtException", (e) => console.error("overlay error:", e));   // never show a crash dialog over the game
process.on("unhandledRejection", (e) => console.error("overlay error:", e));

// quiet: opened by the app and not by the player, who may be in a match: it must not take the keyboard from the game.
function createLicenseWindow(quiet = false) {
  if (quitting) return;
  if (licenseWindow && !licenseWindow.isDestroyed()) {
    if (quiet) licenseWindow.showInactive(); else { licenseWindow.show(); licenseWindow.focus(); }
    return;
  }
  const view = new BrowserWindow({
    width: 560, height: 444, minWidth: 475, minHeight: 400, title: "Ativação · FORMULADOTA Overlay",
    autoHideMenuBar: true, show: false, backgroundColor: "#171314", icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "license-preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  licenseWindow = view;
  view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  view.webContents.on("will-navigate", (e) => e.preventDefault());
  view.once("ready-to-show", () => { if (licenseWindow === view) { if (quiet) view.showInactive(); else view.show(); } });
  view.on("closed", () => { if (licenseWindow === view) licenseWindow = null; });
  view.loadFile(licenseFile).catch(() => {});
}

// Without the game's folder the overlay is active but never shows up, and nothing else would say why.
function warnNoDota() {
  if (warnedNoDota || quitting) return;
  warnedNoDota = true;
  dialog.showMessageBox({ type: "warning", title: "FORMULADOTA Overlay", message: "Não achei o Dota 2 neste computador",
    detail: "O Overlay está ativo, mas só aparece na partida depois de encontrar a pasta do jogo. Confira na Steam se o Dota 2 está instalado, encerre o Overlay e abra de novo." }).catch(() => {});
}

function disableRuntime() {
  clearTimeout(firstUpdateCheck); releaseUpdater?.pause();
  activeRuntime = null;
  globalShortcut.unregisterAll();
  const child = companion; companion = null;
  if (child) child.kill();
  const view = win; win = null;
  if (view && !view.isDestroyed()) view.destroy();
  interact = false;
  if (tray) tray.setContextMenu(menu());
}

function beginRuntime(token) {
  if (quitting) return;
  const run = { token, restarts: 0 };
  activeRuntime = run;
  if (releaseUpdater) {
    releaseUpdater.activate(token);
    firstUpdateCheck = setTimeout(releaseUpdater.check, 3500);
  }
  launch(run);
}

function launch(run) {
  if (activeRuntime !== run || quitting) return;
  const exe = process.platform === "win32" ? "companion.exe" : "companion";
  const file = app.isPackaged ? path.join(process.resourcesPath, exe) : path.join(__dirname, "bin", exe);
  const args = ["-no-open", "-port", String(PORT), "-overlay-ready"];
  if (!app.isPackaged && process.argv.includes("--simulate")) args.push("-simulate");
  const child = spawn(file, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  companion = child;
  let output = "", ready = false, done = false;
  const timeout = setTimeout(() => { if (!ready) child.kill(); }, 12000);
  const lost = () => {
    if (done) return;
    done = true; clearTimeout(timeout);
    if (companion === child) companion = null;
    if (activeRuntime !== run || quitting) return;
    const view = win; win = null;
    if (view && !view.isDestroyed()) view.destroy();
    globalShortcut.unregisterAll();
    // An intended child exit always came after disableRuntime, so will not reach here.
    if (ready) {
      licenseSession.verify().then(() => { if (licenseSession.state().status !== "active") createLicenseWindow(true); });
      return;
    }
    if (++run.restarts <= 2) setTimeout(() => launch(run), 1000 * run.restarts);
    else { licenseSession.runtimeError(); createLicenseWindow(); }
  };
  child.once("error", lost);
  child.once("exit", lost);
  child.stdin.on("error", () => {});
  child.stdin.end(run.token + "\n");
  child.stdout.on("data", (buf) => {
    if (ready || done || activeRuntime !== run || child !== companion) return;
    output += buf.toString("utf8");
    if (output.length > 1024) { child.kill(); return; }
    const lines = output.split(/\r?\n/);
    if (!lines.includes("FORMULADOTA_OVERLAY_READY")) return;
    clearTimeout(timeout); ready = true;
    if (lines.includes("FORMULADOTA_OVERLAY_NO_DOTA")) warnNoDota();
    registerRuntimeHotkeys();
    createWindow(run);
    tray.setContextMenu(menu());
  });
}

const js = (code) => win && !win.isDestroyed() && win.webContents.executeJavaScript(code).catch(() => {});

function setInteract(on) {
  interact = !!on;
  if (!win || win.isDestroyed()) return;
  if (!interact) win.setIgnoreMouseEvents(true, { forward: true });
  js(`setInteract(${interact})`);
  tray.setContextMenu(menu());
}

function createWindow(run) {
  if (quitting || activeRuntime !== run || win) return;
  const { bounds } = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    ...bounds, transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true,
    minimizable: false, maximizable: false, closable: false, hasShadow: false, alwaysOnTop: true, show: false, backgroundColor: "#00000000",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required", preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");   // above borderless-windowed games
  // Every click goes through to the game. Mouse moves are still forwarded to the page so it can ask to
  // become clickable while the cursor is over a button and clicking is allowed (see preload.js).
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.on("close", (e) => { if (!quitting) e.preventDefault(); });               // no accidental close
  const view = win;
  win.on("closed", () => {
    if (view !== win) return;
    win = null;
    if (!quitting && activeRuntime === run && companion) setTimeout(() => createWindow(run), 500);
  });
  win.webContents.on("render-process-gone", () => { if (!quitting) setTimeout(() => view === win && !view.isDestroyed() && view.reload(), 500); });
  win.webContents.on("did-fail-load", () => { if (!quitting) setTimeout(() => view === win && !view.isDestroyed() && view.loadURL(`${URL}/overlay`), 2000); });
  win.webContents.on("did-finish-load", () => js(`setInteract(${interact})`));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));             // the page never opens windows
  win.webContents.on("will-navigate", (e, to) => { if (to !== URL + "/overlay") e.preventDefault(); });
  win.loadURL(`${URL}/overlay`);
  win.once("ready-to-show", () => { if (activeRuntime === run && view === win && visible) view.showInactive(); });
  if (!app.isPackaged && process.env.OVERLAY_SELFTEST) setTimeout(async () => {   // CI / headless check: page loaded and talking to the companion
    if (view !== win || view.isDestroyed()) return;
    const r = await win.webContents.executeJavaScript("JSON.stringify({live: document.getElementById('hud').className, chips: document.querySelectorAll('.chip').length, skills: document.querySelectorAll('.skill').length, shell: !!window.overlayShell, locked: !document.body.classList.contains('interact') && !document.body.classList.contains('unlock'), rules: rules.length})");
    win.close();   // must be refused
    console.log("SELFTEST", r, "alwaysOnTop", win.isAlwaysOnTop(), "stillOpenAfterClose", !win.isDestroyed(), "bounds", JSON.stringify(win.getBounds()));
    requestQuit();
  }, 6000);
}

function toggle() {
  visible = !visible;
  if (win && !win.isDestroyed()) { if (visible) win.showInactive(); else win.hide(); }
  tray.setContextMenu(menu());
}

async function installUpdate() {
  const result = await releaseUpdater.install();
  if (result === "accepted") return;
  const messages = {
    "in-match": "Feche o Dota 2 antes de instalar. Nenhuma partida será interrompida pelo Overlay.",
    inactive: "Não foi possível confirmar seu Battle Pass ativo. Verifique sua assinatura e tente novamente.",
    unavailable: "Não foi possível verificar o instalador. Nenhuma atualização foi aplicada.",
  };
  if (!quitting) await dialog.showMessageBox({ type: "info", title: "Atualização do FORMULADOTA Overlay", message: messages[result] });
}

function updateMenu() {
  if (!releaseUpdater) return [];
  const { status, version } = releaseUpdater.state();
  const disabled = !activeRuntime || status === "checking" || status === "downloading";
  if (status === "ready") return [{ label: "Instalar atualização " + version + " (feche o Dota 2)", enabled: !disabled, click: installUpdate }];
  const labels = {
    idle: "Verificar atualização", checking: "Verificando atualização…", downloading: "Baixando atualização…",
    unavailable: "Atualização indisponível · tentar de novo", current: "Versão atual · verificar de novo",
  };
  return [{ label: labels[status], enabled: !disabled, click: releaseUpdater.check }];
}

function requestQuit() {
  if (!quitting) app.quit();
}

function menu() {
  const enabled = Boolean(activeRuntime && win && !win.isDestroyed());
  return Menu.buildFromTemplate([
    { label: "Ativação do Battle Pass", click: () => createLicenseWindow() },
    ...updateMenu(),
    { type: "separator" },
    { label: (interact ? "Fechar" : "Abrir") + " ajustes do overlay (Ctrl+Alt+Espaço)", enabled, click: () => setInteract(!interact) },
    { label: visible ? "Ocultar overlay (Ctrl+Shift+O)" : "Mostrar overlay (Ctrl+Shift+O)", enabled, click: toggle },
    { label: "Escolher heróis inimigos (Ctrl+Alt+E)", enabled, click: () => { setInteract(true); js("openPicker()"); } },
    { label: "Testar no navegador", enabled, click: () => shell.openExternal(URL + "/overlay?preview=1") },
    { label: "Ajustes no navegador", enabled, click: () => shell.openExternal(URL + "/#hotkeys") },
    { type: "separator" },
    { label: "Encerrar aplicativo", click: requestQuit },
  ]);
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  const icon = nativeImage.createFromPath(path.join(__dirname, "build", "tray.png"));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("FORMULADOTA Overlay");
  tray.on("double-click", () => createLicenseWindow());
  tray.setContextMenu(menu());

  const post = (pathname, body) => {
    if (!activeRuntime || !companion) return;
    const req = http.request(`${URL}${pathname}`, { method: "POST", headers: { "Content-Type": "application/json" } });
    req.on("error", () => {}); req.end(JSON.stringify(body));
  };
  // Hotkeys come from the saved settings (the page sends them whenever they change). A combination another
  // program already owns simply does not register; nothing breaks.
  let draftOpen = false;
  const actions = {
    settings: () => setInteract(!interact),                              // access the overlay: settings + clickable buttons
    toggle,
    enemies: () => { setInteract(true); js("openPicker()"); },
    draft: () => { draftOpen = !draftOpen; post("/api/draft", { open: draftOpen }); },   // manual draft panel
    guide: () => js("toggleFeed()"),                                     // the one-line coming-up notes
  };
  const registerHotkeys = (keys) => {
    globalShortcut.unregisterAll();
    const key = (accel, fn) => { try { if (accel) globalShortcut.register(accel, fn); } catch (e) { console.error("hotkey", accel, e.message); } };
    for (const [action, fn] of Object.entries(actions)) key(keys[action], fn);
    for (let n = 1; n <= 5; n++) {
      key(keys.ult && `${keys.ult}+${n}`, () => post("/api/cast", { slot: n }));                        // enemy N used their ultimate
      key(keys.buyback && `${keys.buyback}+${n}`, () => post("/api/cast", { slot: n, buyback: true })); // enemy N bought back
    }
  };
  registerRuntimeHotkeys = () => registerHotkeys({ settings: "Control+Alt+Space", toggle: "Control+Shift+O", enemies: "Control+Alt+E", draft: "Control+Alt+D",
    guide: "Control+Alt+G", ult: "Control+Alt", buyback: "Control+Alt+Shift" });   // defaults until the page reports the saved ones
  const fromOverlay = (e) => Boolean(activeRuntime && win && !win.isDestroyed() && e.sender === win.webContents &&
    e.senderFrame && e.senderFrame === win.webContents.mainFrame && e.senderFrame.url === URL + "/overlay");
  ipcMain.on("hotkeys", (e, keys) => { if (fromOverlay(e) && keys && typeof keys === "object") registerHotkeys(keys); });
  ipcMain.on("request-quit", (e) => { if (fromOverlay(e) && interact) requestQuit(); });
  ipcMain.on("open-settings", (e) => { if (fromOverlay(e)) shell.openExternal(URL + "/#hotkeys"); });

  // Read the hero lineups from a picture of the screen (see scan.js). Nothing is read from the game itself.
  let templates = null, scanning = false;
  const getJSON = (pathname) => new Promise((resolve, reject) => http.get(`${URL}${pathname}`, (res) => {
    let body = ""; res.setEncoding("utf8"); res.on("data", (d) => { body += d; }); res.on("end", () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
  }).on("error", reject));
  ipcMain.handle("scan", async (e, own) => {
    if (!fromOverlay(e)) return { ok: false, reason: "inativo", slots: [] };
    if (scanning) return { ok: false, reason: "busy", slots: [] };
    scanning = true;
    try {
      if (!templates) templates = scan.load(await getJSON("/api/scan"));
      if (!fromOverlay(e)) return { ok: false, reason: "inativo", slots: [] };
      const display = screen.getPrimaryDisplay(), { width, height } = display.size, w = Math.min(1600, width);
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: w, height: Math.round((height * w) / width) } });
      if (!fromOverlay(e)) return { ok: false, reason: "inativo", slots: [] };
      const src = sources.find((x) => String(x.display_id) === String(display.id)) || sources[0];
      if (!src || src.thumbnail.isEmpty()) return { ok: false, reason: "no screenshot", slots: [] };
      const size = src.thumbnail.getSize(), result = await scan.detect(src.thumbnail.toBitmap(), size.width, size.height, templates, String(own || ""));
      try {   // keep the last top-bar picture and result next to the settings, to send along when detection goes wrong
        const dir = app.getPath("userData");
        fs.writeFileSync(path.join(dir, "last-scan.png"), src.thumbnail.crop({ x: 0, y: 0, width: size.width, height: Math.ceil(size.height * 0.1) }).toPNG());
        fs.writeFileSync(path.join(dir, "last-scan.json"), JSON.stringify({ own, size, result }, null, 1));
      } catch { /* not important */ }
      return result;
    } catch (e) { return { ok: false, reason: String(e && e.message || e), slots: [] }; } finally { scanning = false; }
  });

  ipcMain.on("clickable", (e, on) => { if (fromOverlay(e)) win.setIgnoreMouseEvents(!on, { forward: true }); });
  ipcMain.on("interact", (e, on) => { if (fromOverlay(e)) setInteract(on); });
  // Some games re-assert their own topmost state; put the overlay back on top regularly.
  setInterval(() => { if (win && !win.isDestroyed() && visible) win.setAlwaysOnTop(true, "screen-saver"); }, 5000);

  const licenseAPI = createAPI();
  if (app.isPackaged && process.platform === "win32" && (overlayUpdatePublicKey || overlayUpdatePublisher)) {
    const { autoUpdater } = require("electron-updater");
    // electron-updater 6 uses this dedicated partition. Block off-scope requests/redirects
    // before Chromium can send the device credential.
    session.fromPartition("electron-updater", { cache: false }).webRequest.onBeforeRequest(
      ({ url, method }, done) => done({ cancel: !updateRequestAllowed(url, method) }),
    );
    releaseUpdater = createUpdater({
      updater: autoUpdater, publisher: overlayUpdatePublisher, publicKey: overlayUpdatePublicKey, checkLicense: licenseAPI.check,
      onState: () => { if (tray && !quitting) tray.setContextMenu(menu()); },
    });
    if (releaseUpdater) updateInterval = setInterval(releaseUpdater.check, 30 * 60 * 1000);
  }
  let last = "checking";
  licenseSession = createSession({
    api: licenseAPI, storage: createStorage(app.getPath("userData"), safeStorage),
    enable: beginRuntime, disable: disableRuntime,
    setStatus: (state) => {
      if (state.status === "active" && last !== "active" && licenseWindow && !licenseWindow.isDestroyed()) licenseWindow.close();
      if (last === "active" && state.status !== "active" && state.status !== "checking" && !quitting) createLicenseWindow(true);
      last = state.status;
      if (licenseWindow && !licenseWindow.isDestroyed()) licenseWindow.webContents.send("license:state", state);
      if (tray) tray.setContextMenu(menu());
    },
  });
  const fromLicense = (e) => Boolean(licenseWindow && !licenseWindow.isDestroyed() && e.sender === licenseWindow.webContents &&
    e.senderFrame && e.senderFrame === licenseWindow.webContents.mainFrame && e.senderFrame.url === licensePage);
  const secured = (channel, fn) => ipcMain.handle("license:" + channel, (e) => { if (!fromLicense(e)) return; return fn(); });
  secured("status", licenseSession.state);
  secured("pair", licenseSession.pair);
  secured("verify", licenseSession.verify);
  secured("signout", licenseSession.signOut);
  ipcMain.on("license:quit", (e) => { if (fromLicense(e)) requestQuit(); });
  secured("approval", () => { const url = licenseSession.approval(); if (url) return shell.openExternal(url); });
  await licenseSession.init();
  if (licenseSession.state().status !== "active") createLicenseWindow();
});

app.on("second-instance", () => { if (app.isReady() && tray) createLicenseWindow(); });
app.on("window-all-closed", () => {});       // keep running in the tray
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => {
  clearInterval(updateInterval);
  if (tray && !tray.isDestroyed()) tray.destroy();
  tray = null;
  if (licenseSession) licenseSession.dispose(); else disableRuntime();
});
