import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildManifest, targetForArtifact } from "./make-latest-json.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("./make-latest-json.mjs", import.meta.url));

function withTempDir(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "segno-latest-json-"));
  try {
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeArtifact(dir, name, sig) {
  fs.writeFileSync(path.join(dir, name), `payload:${name}`, "utf8");
  if (sig !== undefined) {
    fs.writeFileSync(path.join(dir, `${name}.sig`), `${sig}\n`, "utf8");
  }
}

test("targetForArtifact maps all 4 release platform targets and arch aliases", () => {
  assert.equal(targetForArtifact("Segno_0.1.0_x64-setup.exe"), "windows-x86_64");
  assert.equal(targetForArtifact("Segno-setup.exe"), "windows-x86_64");

  assert.equal(targetForArtifact("Segno_macos-arm64.app.tar.gz"), "darwin-aarch64");
  assert.equal(targetForArtifact("Segno_aarch64.app.tar.gz"), "darwin-aarch64");
  assert.equal(targetForArtifact("Segno_arm64.app.tar.gz"), "darwin-aarch64");

  assert.equal(targetForArtifact("Segno_macos-x64.app.tar.gz"), "darwin-x86_64");
  assert.equal(targetForArtifact("Segno_x64.app.tar.gz"), "darwin-x86_64");
  assert.equal(targetForArtifact("Segno_x86_64.app.tar.gz"), "darwin-x86_64");

  assert.equal(targetForArtifact("Segno_0.1.0_amd64.AppImage"), "linux-x86_64");
  assert.equal(targetForArtifact("Segno_0.1.0_aarch64.AppImage"), "linux-aarch64");

  assert.equal(targetForArtifact("Segno_0.1.0_aarch64.dmg"), null);
  assert.equal(targetForArtifact("Segno_0.1.0_amd64.deb"), null);
  assert.equal(targetForArtifact("SHA256SUMS.txt"), null);

  assert.throws(() => targetForArtifact("Segno.app.tar.gz"), /Cannot determine macOS architecture/);
});

test("buildManifest emits all 4 platform targets with signatures and URLs", () => {
  withTempDir((dir) => {
    writeArtifact(dir, "Segno_0.1.0_x64-setup.exe", "sig-win");
    writeArtifact(dir, "Segno_macos-arm64.app.tar.gz", "sig-mac-arm64");
    writeArtifact(dir, "Segno_macos-x64.app.tar.gz", "sig-mac-x64");
    writeArtifact(dir, "Segno_0.1.0_amd64.AppImage", "sig-linux");
    writeArtifact(dir, "Segno_0.1.0_aarch64.dmg");
    writeArtifact(dir, "Segno_0.1.0_amd64.deb");

    const manifest = buildManifest({
      version: "v0.1.0",
      baseUrl: "https://releases.example.com/v0.1.0/",
      dir,
      pubDate: "2026-01-01T00:00:00.000Z",
    });

    assert.equal(manifest.version, "0.1.0");
    assert.equal(manifest.notes, "Segno 0.1.0");
    assert.equal(manifest.pub_date, "2026-01-01T00:00:00.000Z");
    assert.deepEqual(manifest.platforms, {
      "windows-x86_64": {
        signature: "sig-win",
        url: "https://releases.example.com/v0.1.0/Segno_0.1.0_x64-setup.exe",
      },
      "darwin-aarch64": {
        signature: "sig-mac-arm64",
        url: "https://releases.example.com/v0.1.0/Segno_macos-arm64.app.tar.gz",
      },
      "darwin-x86_64": {
        signature: "sig-mac-x64",
        url: "https://releases.example.com/v0.1.0/Segno_macos-x64.app.tar.gz",
      },
      "linux-x86_64": {
        signature: "sig-linux",
        url: "https://releases.example.com/v0.1.0/Segno_0.1.0_amd64.AppImage",
      },
    });
  });
});

test("buildManifest throws when two artifacts map to the same platform target", () => {
  withTempDir((dir) => {
    writeArtifact(dir, "Segno_macos-arm64.app.tar.gz", "sig-1");
    writeArtifact(dir, "Segno_aarch64.app.tar.gz", "sig-2");

    assert.throws(
      () =>
        buildManifest({
          version: "0.1.0",
          baseUrl: "https://releases.example.com/v0.1.0",
          dir,
        }),
      /Duplicate updater artifact for target "darwin-aarch64"/,
    );
  });
});

test("CLI writes latest.json and exits non-zero on duplicate targets", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "latest.json");
    writeArtifact(dir, "Segno_0.2.0_x64-setup.exe", "sig-win");
    writeArtifact(dir, "Segno_macos-arm64.app.tar.gz", "sig-arm");
    writeArtifact(dir, "Segno_macos-x64.app.tar.gz", "sig-x64");
    writeArtifact(dir, "Segno_0.2.0_amd64.AppImage", "sig-lin");

    execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        "--version",
        "0.2.0",
        "--base-url",
        "https://releases.example.com/v0.2.0",
        "--dir",
        dir,
        "--out",
        out,
      ],
      { encoding: "utf8" },
    );

    const written = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(Object.keys(written.platforms).sort(), [
      "darwin-aarch64",
      "darwin-x86_64",
      "linux-x86_64",
      "windows-x86_64",
    ]);

    writeArtifact(dir, "Segno_x86_64.app.tar.gz", "sig-dup");
    assert.throws(() =>
      execFileSync(
        process.execPath,
        [
          SCRIPT_PATH,
          "--version",
          "0.2.0",
          "--base-url",
          "https://releases.example.com/v0.2.0",
          "--dir",
          dir,
          "--out",
          out,
        ],
        { encoding: "utf8", stdio: "pipe" },
      ),
    );
  });
});
