const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { packager } = require("@electron/packager");

const dir = path.resolve(__dirname, "..");
const bin = path.join(dir, "bin");
const name = "FORMULADOTA Overlay";
fs.mkdirSync(bin, { recursive: true });

async function main() {
  const companion = path.join(bin, "companion.exe");
  const build = spawnSync("go", ["build", "-ldflags", "-s -w -X main.requireOverlayLicense=1", "-o", companion, "."], {
    cwd: path.resolve(dir, ".."),
    env: { ...process.env, GOOS: "windows", GOARCH: "amd64", CGO_ENABLED: "0" },
    stdio: "inherit",
  });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error("Falha ao construir o companion Windows.");

  const copies = await packager({
    dir, name, platform: "win32", arch: "x64",
    out: path.join(dir, "dist"),
    overwrite: true,
    icon: path.join(dir, "build", "icon.ico"),
    appCopyright: "FORMULADOTA",
    win32metadata: { CompanyName: "FORMULADOTA", FileDescription: name, ProductName: name },
    extraResource: [companion, path.resolve(dir, "../..", "LICENSE")],
    ignore: /^\/(?:dist|bin)(?:\/|$)/,
  });
  if (copies.length !== 1 || !fs.existsSync(path.join(copies[0], name + ".exe"))) {
    throw new Error("Executável do FORMULADOTA não foi encontrado.");
  }
  console.log(copies[0]);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
