"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, generateKeyPairSync, sign } = require("node:crypto");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createUpdater, installerName } = require("../overlay-updater");
const { canonicalUpdate } = require("../overlay-update-signature");

async function fixture(t, { offlineOnce = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "fd-overlay-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Inert local bytes and ephemeral keys; never starts an installer.
  const file = join(dir, "fixture.bin");
  const bytes = Buffer.from("FORMULADOTA update fixture");
  await writeFile(file, bytes);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const config = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const version = "0.2.4";
  const hash = createHash("sha512").update(bytes).digest("base64");
  const releaseSignature = sign(null, canonicalUpdate({ version, hash, size: bytes.length }), privateKey).toString("base64");
  const info = { version, releaseSignature, files: [{ url: installerName(version), sha512: hash, size: bytes.length }] };
  let status = "active", gameClosed = true, downloadCount = 0, installCount = 0;
  const updater = {
    installerPath: file,
    on() {}, setFeedURL() {},
    async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: info }; },
    async downloadUpdate() {
      assert.equal(this.requestHeaders.Authorization, "Bearer local_fixture");
      downloadCount++;
      if (offlineOnce && downloadCount === 1) throw Error("offline fixture");
      return [file];
    },
    quitAndInstall(...args) { assert.deepEqual(args, [false, false]); installCount++; },
  };
  const client = createUpdater({
    updater, publicKey: config, checkLicense: async () => status,
    outsideMatch: async () => gameClosed, onState() {},
  });
  client.activate("local_fixture");
  return { file, client, updater, info, downloads: () => downloadCount, installs: () => installCount,
    closeGame(value) { gameClosed = value; }, revoke() { status = "invalid"; } };
}

test("Ed25519 channel downloads in background, retries after offline and never installs during Dota", async t => {
  const f = await fixture(t, { offlineOnce: true });
  await f.client.check();
  assert.equal(f.client.state().status, "unavailable");
  assert.equal(f.updater.requestHeaders, null);
  await f.client.check();
  assert.equal(f.client.state().status, "ready");
  assert.equal(f.downloads(), 2);
  assert.equal(f.updater.autoInstallOnAppQuit, false);
  assert.equal(f.installs(), 0);
  f.closeGame(false);
  assert.equal(await f.client.install(), "in-match");
  assert.equal(f.installs(), 0);
  f.closeGame(true);
  assert.equal(await f.client.install(), "accepted");
  assert.equal(f.installs(), 1);
});

test("downloaded Ed25519 candidate still requires active license and intact cached bytes", async t => {
  const expired = await fixture(t);
  await expired.client.check();
  expired.revoke();
  assert.equal(await expired.client.install(), "inactive");
  assert.equal(expired.installs(), 0);
  const changed = await fixture(t);
  await changed.client.check();
  assert.equal(changed.client.state().status, "ready");
  await writeFile(changed.file, "different fixture content");
  assert.equal(await changed.client.install(), "unavailable");
  assert.equal(changed.installs(), 0);
});

test("Ed25519 manifest signed by a different fixture key never starts download", async t => {
  const f = await fixture(t);
  const { privateKey } = generateKeyPairSync("ed25519");
  const entry = f.info.files[0];
  f.info.releaseSignature = sign(null, canonicalUpdate({
    version: f.info.version, hash: entry.sha512, size: entry.size,
  }), privateKey).toString("base64");
  await f.client.check();
  assert.equal(f.client.state().status, "unavailable");
  assert.equal(f.downloads(), 0);
  assert.equal(f.installs(), 0);
});
