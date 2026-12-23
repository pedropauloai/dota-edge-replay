"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const ORIGIN = "https://www.formuladota.com.br";
const APPROVAL_PATH = "/overlay/ativar";
const opaque = (x) => typeof x === "string" && /^[A-Za-z0-9_.~-]{16,512}$/.test(x);
const verifyURL = (value) => {
  if (typeof value !== "string") throw new Error("URL de ativação inválida");
  const u = new URL(value);
  if (u.origin !== ORIGIN || u.pathname !== APPROVAL_PATH || u.username || u.password || u.search || u.hash)
    throw new Error("URL de ativação inválida");
  return u.href;
};

function createAPI(fetchImpl = fetch) {
  async function req(route, params = {}, token) {
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetchImpl(ORIGIN + "/api/overlay/license/" + route, {
      method: "POST", headers, body: JSON.stringify(params), redirect: "error", signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) return { status: response.status };
    if (response.status !== 200) return { status: response.status };
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 16384) { await reader.cancel(); throw new Error("Resposta de licença inválida"); }
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock(); }
    return { status: 200, data: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  }
  function delaySecs(value, lo, hi) {
    if (!Number.isSafeInteger(value) || value < lo || value > hi) throw new Error("Prazo de ativação inválido");
    return value * 1000;
  }
  return {
    async start() {
      const r = await req("start");
      const d = r.data;
      if (r.status !== 200 || !d || !opaque(d.deviceCode) || typeof d.userCode !== "string" ||
          !/^[A-Z0-9-]{4,16}$/i.test(d.userCode)) throw new Error("Ativação indisponível no momento");
      return { deviceCode: d.deviceCode, userCode: d.userCode, url: verifyURL(d.verificationUrl),
        expires: delaySecs(d.expiresIn, 30, 1800), interval: delaySecs(d.pollInterval, 3, 60) };
    },
    async poll(deviceCode) {
      if (!opaque(deviceCode)) throw new Error("Código de dispositivo inválido");
      const r = await req("poll", { deviceCode });
      const p = r.data;
      if (r.status === 429) return { status: "slow" };
      if (r.status !== 200 || !p) throw new Error("Ativação indisponível no momento");
      if (p.status === "pending" || p.status === "expired") return { status: p.status };
      if (p.status === "approved" && opaque(p.token)) return { status: "approved", token: p.token };
      throw new Error("Resposta de ativação inválida");
    },
    async check(token) {
      if (!opaque(token)) return "invalid";
      const r = await req("check", {}, token);
      if (r.status === 401) return "invalid";
      if (r.status === 403) return "inactive";
      if (r.status === 200 && r.data?.active === true) return "active";
      throw new Error("Verificação de assinatura indisponível");
    },
  };
}

function createStorage(dir, safeStorage) {
  const target = path.join(dir, "overlay-license.bin");
  async function clear() { await fs.rm(target, { force: true }); }
  return {
    clear,
    async read() {
      if (!safeStorage.isEncryptionAvailable()) return null;
      try {
        const encrypted = await fs.readFile(target);
        if (encrypted.length > 8192) return null;
        const token = safeStorage.decryptString(encrypted);
        return opaque(token) ? token : null;
      } catch { return null; }
    },
    async write(token) {
      if (!opaque(token) || !safeStorage.isEncryptionAvailable()) throw new Error("Proteção local indisponível");
      await fs.mkdir(dir, { recursive: true });
      const tmp = target + "." + randomUUID();
      try {
        await fs.writeFile(tmp, safeStorage.encryptString(token), { flag: "wx", mode: 0o600 });
        await fs.rename(tmp, target);
      } finally { await fs.rm(tmp, { force: true }); }
    }
  };
}

// graceMs: quanto tempo quem o site já confirmou continua jogando sem resposta dele, para uma queda do site não
// derrubar o overlay no meio da partida. Abrir o overlay continua exigindo resposta, e recusa desliga na hora.
function createSession({ api, storage, setStatus, enable, disable, now = Date.now,
  later = setTimeout, cancel = clearTimeout, checkMs = 60000, graceMs = 60 * 60000 }) {
  let token = null, sessionActive = false, confirmed = 0, flow = null, timer, epoch = 0;
  let state = { status: "checking" };
  let operation = Promise.resolve();
  const status = (name, extra) => { state = { status: name, ...extra }; setStatus(state); };
  const schedule = (fn, delay) => { cancel(timer); timer = later(fn, delay); };
  const stop = () => { sessionActive = false; disable(); };
  function reset() { epoch++; cancel(timer); flow = null; return epoch; }
  function serial(fn) {
    operation = operation.catch(() => {}).then(fn);
    return operation;
  }
  async function check(id) {
    if (id !== epoch) return;
    if (!token) { stop(); status("unpaired"); return; }
    try {
      const result = await api.check(token);
      if (id !== epoch) return;
      if (result === "active") {
        confirmed = now();
        if (!sessionActive) { enable(token); sessionActive = true; }
        status("active");
        schedule(() => serial(() => check(id)), checkMs);
      } else {
        cancel(timer); timer = undefined; stop();
        if (result === "invalid") { token = null; await storage.clear().catch(() => {}); }
        if (id === epoch) status(result === "inactive" ? "inactive" : "unpaired");
      }
    } catch {
      if (id !== epoch) return;
      if (!sessionActive || now() - confirmed >= graceMs) { stop(); status("offline", { paired: true }); }
      schedule(() => serial(() => check(id)), checkMs); // volta sozinho quando o site responder
    }
  }
  async function poll(id) {
    if (id !== epoch || !flow) return;
    if (now() >= flow.until) { flow = null; status("expired"); return; }
    let result;
    try { result = await api.poll(flow.deviceCode); }
    catch {
      if (id !== epoch) return;
      schedule(() => serial(() => poll(id)), Math.min(15000, flow.interval * 2));
      return;
    }
    if (id !== epoch) return;
    if (result.status === "expired") { flow = null; status("expired"); return; }
    if (result.status === "approved") {
      flow = null;
      try { await storage.write(result.token); }
      catch { status("storage"); return; }
      if (id !== epoch) { await storage.clear().catch(() => {}); return; }
      token = result.token;
      await check(id);
      return;
    }
    if (result.status === "slow") flow.interval = Math.min(30000, flow.interval + 5000);
    schedule(() => serial(() => poll(id)), flow.interval);
  }
  return {
    state: () => state,
    approval: () => flow ? flow.url : null,
    init() {
      const id = reset();
      return serial(async () => {
        if (id !== epoch) return;
        token = await storage.read().catch(() => null);
        await check(id);
      });
    },
    verify() {
      const id = reset(); stop(); status("checking");
      return serial(() => check(id));
    },
    pair() {
      const id = reset(); stop(); status("connecting");
      return serial(async () => {
        if (id !== epoch) return;
        try {
          const d = await api.start();
          if (id !== epoch) return;
          flow = { deviceCode: d.deviceCode, url: d.url, interval: d.interval, until: now() + d.expires };
          status("pairing", { userCode: d.userCode });
          schedule(() => serial(() => poll(id)), d.interval);
        } catch {
          if (id === epoch) status("offline");
        }
      });
    },
    signOut() {
      const id = reset();
      token = null; stop();
      return serial(async () => {
        try { await storage.clear(); }
        catch { if (id === epoch) status("storage"); return; }
        if (id === epoch) status("unpaired");
      });
    },
    runtimeError() { reset(); stop(); status("runtime"); },
    dispose() { reset(); stop(); },
  };
}

module.exports = { createAPI, createStorage, createSession };
