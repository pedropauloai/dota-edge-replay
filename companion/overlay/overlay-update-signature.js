"use strict";
const { createPublicKey, verify } = require("node:crypto");

const versionPattern = /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/;
const digestPattern = /^[A-Za-z0-9+/]{85}[AQgw]==$/;

function canonicalUpdate({ version, hash, size }) {
  if (!versionPattern.test(version) || !digestPattern.test(hash) ||
      !Number.isSafeInteger(size) || size < 1 || size > 600 * 1024 * 1024) return null;
  return Buffer.from("FORMULADOTA-OVERLAY-WIN-X64-V1\n" + version + "\n" + hash + "\n" + size + "\n", "ascii");
}

function publicUpdateKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{59}=$/.test(value)) return null;
  try {
    const der = Buffer.from(value, "base64");
    if (der.toString("base64") !== value) return null;
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch { return null; }
}

function verifyUpdateManifest(key, manifest) {
  if (!key || !manifest || typeof manifest.signature !== "string" ||
      !/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(manifest.signature)) return false;
  const data = canonicalUpdate(manifest);
  if (!data) return false;
  try { return verify(null, data, key, Buffer.from(manifest.signature, "base64")); }
  catch { return false; }
}

module.exports = { canonicalUpdate, publicUpdateKey, verifyUpdateManifest };
