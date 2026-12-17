"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { generateKeyPairSync, createHash, sign } = require("node:crypto");
const { canonicalUpdate, publicUpdateKey, verifyUpdateManifest } = require("../overlay-update-signature");
const { createUpdater } = require("../overlay-updater");
const keys = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const key = keys.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const bytes = Buffer.from("test installer");
const stamp = { version: "0.3.1", hash: createHash("sha512").update(bytes).digest("base64"), size: bytes.length };
const signature = sign(null, canonicalUpdate(stamp), keys.privateKey).toString("base64");

test("embedded release key verifies exact version, digest and size", () => {
  const valid = { ...stamp, signature };
  assert(verifyUpdateManifest(publicUpdateKey(key), valid));
  for (const variation of [{ version: "0.3.2" }, { hash: Buffer.alloc(64).toString("base64") }, { size: 123 }, { signature: undefined }]) {
    assert(!verifyUpdateManifest(publicUpdateKey(key), { ...valid, ...variation }));
  }
  assert(!verifyUpdateManifest(other.publicKey, valid));
  assert.equal(publicUpdateKey("invalid"), null);
});

function session({ signed = true, altered = false } = {}) {
  let downloads = 0, installs = 0, outside = false;
  const file = "fixture.exe";
  const updater = { installerPath: file, on() {}, setFeedURL() {},
    async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: stamp.version,
      files: [{ url: "FORMULADOTA-Overlay-Setup-" + stamp.version + ".exe", sha512: stamp.hash, size: stamp.size }],
      releaseSignature: signed ? signature : undefined } }; },
    async downloadUpdate() { downloads++; return [file]; },
    quitAndInstall() { installs++; },
  };
  const client = createUpdater({ updater, publicKey: key, checkLicense: async () => "active", onState() {},
    outsideMatch: async () => outside, hashMatches: async () => !altered });
  client.activate("fixture");
  return { client, counts: () => [downloads, installs], allow: () => { outside = true; }, tamper: () => { altered = true; } };
}

test("missing application signature blocks the download itself", async () => {
  const s = session({ signed: false }); await s.client.check(); assert.deepEqual(s.counts(), [0, 0]);
  assert.equal(s.client.state().status, "unavailable");
});
test("verified update installs only after Dota closes, rechecks bytes before launching", async () => {
  const s = session(); await s.client.check(); assert.equal(s.client.state().status, "ready");
  assert.equal(await s.client.install(), "in-match");
  s.allow(); assert.equal(await s.client.install(), "accepted"); assert.deepEqual(s.counts(), [1, 1]);
  const t = session(); await t.client.check(); t.allow(); t.tamper();
  assert.equal(await t.client.install(), "unavailable"); assert.deepEqual(t.counts(), [1, 0]);
});


test("a changed downloaded file cannot launch and the next check can recover", async (t) => {
  const fs = require("node:fs/promises");
  const os = require("node:os");
  const path = require("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fd-update-fixture-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "fixture.exe");
  let downloads = 0;
  let installs = 0;
  const updater = { installerPath: file, on() {}, setFeedURL() {},
    async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: stamp.version,
      files: [{ url: "FORMULADOTA-Overlay-Setup-" + stamp.version + ".exe", sha512: stamp.hash, size: stamp.size }],
      releaseSignature: signature } }; },
    async downloadUpdate() { downloads++; await fs.writeFile(file, bytes); return [file]; },
    quitAndInstall() { installs++; },
  };
  const client = createUpdater({ updater, publicKey: key, checkLicense: async () => "active",
    onState() {}, outsideMatch: async () => true });
  client.activate("fixture");
  await client.check();
  assert.equal(client.state().status, "ready");
  await fs.writeFile(file, Buffer.alloc(bytes.length, 7));
  assert.equal(await client.install(), "unavailable");
  assert.equal(installs, 0);
  assert.equal(client.state().status, "unavailable");
  await client.check();
  assert.equal(downloads, 2);
  assert.equal(client.state().status, "ready");
  assert.equal(await client.install(), "accepted");
  assert.equal(installs, 1);
});
