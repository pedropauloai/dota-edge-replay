"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createUpdater, validateManifest, updateRequestAllowed, FEED, outsideDota, signedPublisher } = require("../overlay-updater");

const publisher = "CN=TEST ONLY";
const token = "fixture_device_token";
const hash = Buffer.alloc(64).toString("base64");
const file = "fixture.exe";
const manifest = () => ({ isUpdateAvailable: true, updateInfo: { version: "0.3.1",
  files: [{ url: "FORMULADOTA-Overlay-Setup-0.3.1.exe", sha512: hash, size: 8 }] } });
function stub({ license = "active", safe = true, signed = true, outcome, intact = true } = {}) {
  let calls = [], nextLicense = license, nextSafe = safe, nextSigned = signed;
  const updater = { installerPath: file, on() {},
    setFeedURL(options) { calls.push(["feed", options.url]); },
    async checkForUpdates() { calls.push(["fetch", this.requestHeaders]); if (outcome) throw outcome; return manifest(); },
    async downloadUpdate() { calls.push(["download", this.requestHeaders]);
      if (await this.verifyUpdateCodeSignature([publisher], file)) throw Error("unsigned");
      return [file];
    },
    quitAndInstall(...args) { calls.push(["install", ...args]); },
  };
  const client = createUpdater({ updater, publisher, checkLicense: async () => nextLicense, onState() {},
    outsideMatch: async () => nextSafe, verify: async () => nextSigned, hashMatches: async () => intact });
  client.activate(token);
  return { client, updater, calls, revoke() { nextLicense = "invalid"; }, safe(value) { nextSafe = value; }, corrupt() { nextSigned = false; } };
}

test("only official manifest and versioned installer GET/HEAD requests are allowed", () => {
  assert(updateRequestAllowed(FEED + "latest.yml?noCache=1", "GET"));
  assert(updateRequestAllowed(FEED + "FORMULADOTA-Overlay-Setup-0.3.1.exe", "HEAD"));
  for (const url of ["http://www.formuladota.com.br/api/overlay/updates/win-x64/latest.yml",
    "https://example.com/latest.yml", FEED + "../license/check", FEED + "index.html", FEED + "setup.exe"])
    assert(!updateRequestAllowed(url, "GET"));
  assert(!updateRequestAllowed(FEED + "latest.yml", "POST"));
  assert.equal(validateManifest(manifest().updateInfo).version, "0.3.1");
  const external = manifest().updateInfo;
  external.files[0].url = "https://example.com/setup.exe";
  assert.equal(validateManifest(external), null);
});

test("entitled device downloads quietly, and only explicit install outside Dota can launch installer", async () => {
  const { client, updater, calls, safe } = stub({ safe: false });
  await client.check();
  assert.equal(client.state().status, "ready");
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.autoRunAppAfterInstall, false);
  assert.deepEqual(calls, [["feed", FEED], ["fetch", { Authorization: "Bearer " + token }], ["download", { Authorization: "Bearer " + token }]]);
  assert.equal(updater.requestHeaders, null);
  assert.equal(await client.install(), "in-match");
  safe(true);
  assert.equal(await client.install(), "accepted");
  assert.deepEqual(calls.at(-1), ["install", false, false]);
});

test("401 or revoked device never downloads/installs; cached candidate revalidates", async () => {
  const blocked = stub({ license: "invalid" });
  await blocked.client.check();
  assert(!blocked.calls.some(c => c[0] === "fetch"));
  const expired = stub();
  await expired.client.check();
  expired.revoke();
  assert.equal(await expired.client.install(), "inactive");
  expired.client.pause();
  assert.equal(await expired.client.install(), "unavailable");
  assert(!expired.calls.some(c => c[0] === "install"));
});

test("unsigned or tampered data is rejected, including a changed cached installer", async () => {
  for (const opts of [{ signed: false }, { intact: false }]) {
    const { client } = stub(opts);
    await client.check();
    assert.equal(client.state().status, "unavailable");
    assert.equal(await client.install(), "unavailable");
  }
  const cached = stub();
  await cached.client.check();
  cached.corrupt();
  assert.equal(await cached.client.install(), "unavailable");
});

test("missing publisher disables updates, 404 is interpreted as no published release", async () => {
  assert.equal(createUpdater({ publisher: "" }), null);
  const { client } = stub({ outcome: Object.assign(new Error(), { statusCode: 404 }) });
  await client.check();
  assert.equal(client.state().status, "current");
});

test("Windows trust checks reject a real unsigned executable", { skip: process.platform !== "win32" }, async () => {
  assert.equal(await signedPublisher(require("node:path").resolve(__dirname, "../node_modules/electron/dist/electron.exe"),
    publisher, "0.3.1"), false);
  assert.equal(typeof await outsideDota(), "boolean");
});
