"use strict";
const path = require("node:path");
const { execFile } = require("node:child_process");
const { createReadStream } = require("node:fs");
const { createHash } = require("node:crypto");
const { publicUpdateKey, verifyUpdateManifest } = require("./overlay-update-signature");
const { promisify } = require("node:util");
const run = promisify(execFile);
const FEED = "https://www.formuladota.com.br/api/overlay/updates/win-x64/";
const validVersion = /^\d+\.\d+\.\d+$/;
const validPublisher = (value) => typeof value === "string" && /^CN=.+/i.test(value) && !/[\r\n\0]/.test(value);
const installerName = (version) => "FORMULADOTA-Overlay-Setup-" + version + ".exe";
const windows = (name) => path.join(process.env.SystemRoot || "C:\\Windows", "System32", name);

function updateRequestAllowed(url, method) {
  try {
    const feed = new URL(FEED), req = new URL(url);
    if (!["GET", "HEAD"].includes(method) || req.origin !== feed.origin ||
        req.username || req.password || !req.pathname.startsWith(feed.pathname)) return false;
    const asset = req.pathname.slice(feed.pathname.length);
    return asset === "latest.yml" || /^FORMULADOTA-Overlay-Setup-\d+\.\d+\.\d+\.exe$/.test(asset);
  } catch { return false; }
}

function validateManifest(info) {
  const ver = info?.version;
  if (typeof ver !== "string" || !validVersion.test(ver) || info.packages != null ||
      !Array.isArray(info.files) || info.files.length !== 1) return null;
  const entry = info.files[0], name = installerName(ver);
  if (entry.url !== name || (info.path != null && info.path !== name) ||
      !/^[A-Za-z0-9+/]{86}==$/.test(entry.sha512) ||
      !Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > 600 * 1024 * 1024) return null;
  return { version: ver, hash: entry.sha512, size: entry.size, signature: info.releaseSignature };
}

async function outsideDota() {
  // No GSI packets can mean a disconnected match, not proof that Dota is closed.
  // Refuse even at the menu; a non-zero exit, timeout or malformed result also refuses.
  try {
    const { stdout } = await run(windows("tasklist.exe"), ["/FO", "CSV", "/NH"], {
      windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024,
    });
    return /^(?:"[^"]+","\d+",)/m.test(stdout) && !/^"dota2(?:_win64)?\.exe",/im.test(stdout);
  } catch { return false; }
}

async function signedPublisher(file, publisher, expectedVersion) {
  if (!validPublisher(publisher) || !validVersion.test(expectedVersion) || !path.isAbsolute(file || "")) return false;
  try {
    const script = [
      '$ErrorActionPreference = "Stop"',
      '$file = $env:FD_UPDATER_EXE',
      '$s = Get-AuthenticodeSignature -LiteralPath $file',
      'if ($s.Status -ne "Valid" -or $s.SignatureType -ne "Authenticode") { exit 2 }',
      '$v = (Get-Item -LiteralPath $file).VersionInfo.ProductVersion',
      'if ($s.SignerCertificate.Subject -ine $env:FD_UPDATER_PUBLISHER -or ($v -ne $env:FD_UPDATER_VERSION -and $v -ne ($env:FD_UPDATER_VERSION + ".0"))) { exit 3 }',
    ].join("; ");
    await run(windows("WindowsPowerShell\\v1.0\\powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", script], {
        windowsHide: true, timeout: 12000,
        env: { ...process.env, FD_UPDATER_EXE: file, FD_UPDATER_PUBLISHER: publisher, FD_UPDATER_VERSION: expectedVersion },
      });
    return true;
  } catch { return false; }
}

async function fileMatches(file, expected) {
  try {
    const h = createHash("sha512");
    for await (const buf of createReadStream(file)) h.update(buf);
    return h.digest("base64") === expected;
  } catch { return false; }
}

function createUpdater({ updater, publisher, publicKey, checkLicense, onState, outsideMatch = outsideDota, verify = signedPublisher,
  hashMatches = fileMatches }) {
  const updateKey = publicUpdateKey(publicKey);
  if (publicKey != null ? !updateKey : !validPublisher(publisher)) return null;
  const trusted = (file, manifest) => updateKey ? verifyUpdateManifest(updateKey, manifest) : verify(file, publisher, manifest.version);
  let token, epoch = 0, cancellation, candidate, expected, busy = false, installing = false, state = { status: "idle" };
  const set = (status, version) => { state = { status, version }; onState(state); };
  const current = (id) => id === epoch && !!token;
  updater.logger = null; // do not expose native device headers or request exceptions in logs
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.autoRunAppAfterInstall = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableDifferentialDownload = true;
  updater.disableWebInstaller = true;
  updater.setFeedURL({ provider: "generic", url: FEED, useMultipleRangeRequest: false });
  updater.on("error", () => {}); // report only fixed, non-sensitive status labels
  if (!updateKey) updater.verifyUpdateCodeSignature = async (names, file) => (expected && Array.isArray(names) && names.length === 1 &&
    names[0] === publisher && await trusted(file, expected)) ? null : "Assinatura do instalador não confirmada";

  function pause() {
    token = undefined; epoch++; expected = candidate = undefined;
    cancellation?.cancel(); cancellation = undefined; updater.requestHeaders = null;
    set("idle");
  }

  async function check() {
    if (!token || busy || installing || candidate) return;
    const id = epoch, credential = token;
    busy = true;
    set("checking");
    try {
      if (await checkLicense(credential) !== "active" || !current(id)) return;
      updater.requestHeaders = { Authorization: "Bearer " + credential };
      const update = await updater.checkForUpdates();
      if (!current(id)) return;
      if (!update?.isUpdateAvailable) { set("current"); return; }
      expected = validateManifest(update.updateInfo);
      if (!expected || (updateKey && !verifyUpdateManifest(updateKey, expected))) { set("unavailable"); return; }
      cancellation = update.cancellationToken;
      set("downloading", expected.version);
      const files = await updater.downloadUpdate(cancellation);
      if (!current(id) || !expected) return;
      const file = updater.installerPath;
      if (!files?.includes(file) || !await trusted(file, expected) ||
          !await hashMatches(file, expected.hash) || !current(id)) { if (current(id)) set("unavailable"); return; }
      candidate = { ...expected, file };
      set("ready", candidate.version);
    } catch (e) {
      if (current(id)) set((/^ERR_UPDATER_CHANNEL_FILE_NOT_FOUND$|^ERR_UPDATER_LATEST_VERSION_NOT_FOUND$/.test(e?.code) ||
          e?.statusCode === 404) ? "current" : "unavailable");
    } finally {
      cancellation = undefined; expected = undefined; updater.requestHeaders = null;
      busy = false;
      if (current(id) && state.status === "checking") set("unavailable");
    }
  }

  async function install() {
    if (!token || !candidate || busy || installing) return "unavailable";
    const id = epoch, credential = token, chosen = candidate;
    installing = true;
    try {
      if (await checkLicense(credential) !== "active" || !current(id)) return "inactive";
      if (!await outsideMatch() || !current(id)) return "in-match";
      if (updater.installerPath !== chosen.file || !await trusted(chosen.file, chosen) ||
          !await hashMatches(chosen.file, chosen.hash)) {
        if (current(id)) { candidate = undefined; set("unavailable"); }
        return "unavailable";
      }
      if (!current(id)) return "unavailable";
      if (!await outsideMatch() || !current(id)) return "in-match";
      updater.quitAndInstall(false, false); // explicit only; no forced restart
      return "accepted";
    } catch { return "unavailable"; } finally { installing = false; }
  }
  return {
    state: () => state, check, install, pause,
    activate(value) { if (token !== value) { pause(); token = value; } },
  };
}

module.exports = { createUpdater, validateManifest, validPublisher, signedPublisher, outsideDota, installerName, updateRequestAllowed, FEED };
