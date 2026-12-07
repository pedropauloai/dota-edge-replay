"use strict";
const { createHash, createPrivateKey, sign } = require("node:crypto");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { canonicalUpdate, publicUpdateKey } = require("../overlay-update-signature");
const { installerName } = require("../overlay-updater");
const { version } = require("../package.json");

async function main() {
  const [installer, keyFile] = process.argv.slice(2);
  if (!installer || !keyFile || path.basename(installer) !== installerName(version)) throw Error("Informe o instalador desta versão e o arquivo da chave privada.");
  const publicKey = publicUpdateKey(process.env.FD_OVERLAY_UPDATE_PUBLIC_KEY);
  if (!publicKey) throw Error("Informe a chave pública usada no pacote.");
  const key = createPrivateKey(await fs.readFile(keyFile));
  if (key.asymmetricKeyType !== "ed25519") throw Error("Chave privada inválida.");
  const { createPublicKey } = require("node:crypto");
  if (!createPublicKey(key).equals(publicKey)) throw Error("A chave privada não corresponde à chave pública do pacote.");
  const fd = await fs.open(installer, "r");
  try {
    const before = await fd.stat();
    const hash = createHash("sha512");
    let size = 0;
    for await (const part of createReadStream(installer, { fd: fd.fd, autoClose: false })) { hash.update(part); size += part.length; }
    const after = await fd.stat();
    if (before.size !== size || after.size !== size || before.mtimeMs !== after.mtimeMs) throw Error("O arquivo mudou durante a leitura.");
    const digest = hash.digest("base64");
    const payload = canonicalUpdate({ version, hash: digest, size });
    if (!payload) throw Error("Metadados inválidos.");
    const signature = sign(null, payload, key).toString("base64");
    // Release selector; contains public metadata only. Never print the private key.
    console.log([version, digest, signature].join(":"));
  } finally { await fd.close(); }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
