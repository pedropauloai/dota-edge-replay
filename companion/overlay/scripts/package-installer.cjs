"use strict";
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { Arch, build, Platform } = require("electron-builder");
const { FEED, signedPublisher, installerName, validPublisher } = require("../overlay-updater");
const { publicUpdateKey } = require("../overlay-update-signature");
const { version } = require("../package.json");
const dir = path.resolve(__dirname, "..");
const publisher = process.env.FD_OVERLAY_UPDATE_PUBLISHER;
const updatePublicKey = process.env.FD_OVERLAY_UPDATE_PUBLIC_KEY;
const ownSignature = updatePublicKey != null;
const out = path.join(dir, "dist-installer");
const companion = path.join(dir, "bin", "companion.exe");

async function main() {
  if (process.platform !== "win32") throw Error("O instalador de lançamento é gerado e verificado no Windows.");
  if (ownSignature ? !publicUpdateKey(updatePublicKey) : !validPublisher(publisher)) throw Error("Configure a chave pública Ed25519 ou o certificado Authenticode autorizado. Nenhum instalador foi gerado.");
  fs.mkdirSync(path.dirname(companion), { recursive: true });
  const go = spawnSync("go", ["build", "-ldflags", "-s -w -X main.requireOverlayLicense=1", "-o", companion, "."], {
    cwd: path.resolve(dir, ".."), env: { ...process.env, GOOS: "windows", GOARCH: "amd64", CGO_ENABLED: "0" }, stdio: "inherit",
  });
  if (go.error || go.status !== 0) throw Error("Não foi possível construir o companion com a verificação do Battle Pass.");
  const outputs = await build({ projectDir: dir, publish: "never", targets: Platform.WINDOWS.createTarget(["nsis"], Arch.x64),
    config: {
      appId: "br.com.formuladota.overlay", executableName: "FORMULADOTA Overlay",
      artifactName: "FORMULADOTA-Overlay-Setup-${version}.${ext}", forceCodeSigning: !ownSignature,
      extraMetadata: ownSignature ? { overlayUpdatePublicKey: updatePublicKey } : { overlayUpdatePublisher: publisher },
      directories: { output: out, buildResources: "build" },
      files: ["**/*", "!bin/**", "!scripts/**", "!test/**", "!dist*/**"],
      extraResources: [{ from: companion, to: "companion.exe" }, { from: path.resolve(dir, "../..", "LICENSE"), to: "LICENSE" }],
      publish: [{ provider: "generic", url: FEED, useMultipleRangeRequest: false }],
      win: { icon: "build/icon.ico", verifyUpdateCodeSignature: !ownSignature, ...(!ownSignature && { signtoolOptions: { publisherName: [publisher] } }) },
      nsis: { oneClick: true, perMachine: false, allowElevation: false, runAfterFinish: false, deleteAppDataOnUninstall: false },
    },
  });
  const file = path.join(out, installerName(version));
  if (!outputs.includes(file) && !fs.existsSync(file)) throw Error("Instalador de produção ausente.");
  if (!fs.existsSync(path.join(out, "latest.yml")) || (!ownSignature && !await signedPublisher(file, publisher, version)))
    throw Error("Não publicar: assinatura Authenticode/versão do instalador ou manifesto não confirmados.");
  console.log(file);
  console.log(path.join(out, "latest.yml"));
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
