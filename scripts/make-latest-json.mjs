// Generates a Tauri v2 updater manifest (`latest.json`) from built release artifacts and their
// `.sig` minisign signatures.
//
// Usage:
//   node scripts/make-latest-json.mjs --version 0.1.0 --base-url https://.../v0.1.0 --dir artifacts --out latest.json

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key.startsWith("--") && i + 1 < argv.length) {
      args[key.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function collectFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full));
    else results.push(full);
  }
  return results;
}

export function targetForArtifact(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith("-setup.exe") || lower.endsWith("_x64-setup.exe")) {
    return "windows-x86_64";
  }
  if (lower.endsWith(".appimage")) {
    return lower.includes("aarch64") || lower.includes("arm64") ? "linux-aarch64" : "linux-x86_64";
  }
  if (lower.endsWith(".app.tar.gz")) {
    const isArm64 =
      lower.includes("macos-arm64") || lower.includes("aarch64") || lower.includes("arm64");
    const isX64 = lower.includes("macos-x64") || lower.includes("x86_64") || lower.includes("x64");
    if (isArm64 && !isX64) return "darwin-aarch64";
    if (isX64 && !isArm64) return "darwin-x86_64";
    throw new Error(
      `Cannot determine macOS architecture for "${fileName}": expected macos-arm64/aarch64/arm64 or macos-x64/x64/x86_64`,
    );
  }
  return null;
}

export function buildManifest({ version, baseUrl, dir, notes, pubDate }) {
  const normalizedVersion = (version ?? "").replace(/^v/, "");
  const normalizedBaseUrl = (baseUrl ?? "").replace(/\/$/, "");
  if (!normalizedVersion || !normalizedBaseUrl || !dir) {
    throw new Error("version, baseUrl, and dir are required");
  }

  const files = collectFiles(dir);
  const byName = new Map();
  for (const file of files) {
    const name = path.basename(file);
    if (byName.has(name)) {
      throw new Error(`Duplicate artifact filename in "${dir}": "${name}"`);
    }
    byName.set(name, file);
  }

  const seenTargets = new Map();
  const platforms = {};

  for (const [name, fullPath] of [...byName.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!name.endsWith(".sig")) continue;
    const artifactName = name.slice(0, -4);
    if (!byName.has(artifactName)) continue;
    const target = targetForArtifact(artifactName);
    if (!target) continue;
    const signature = fs.readFileSync(fullPath, "utf8").trim();
    if (!signature) continue;
    if (seenTargets.has(target)) {
      throw new Error(
        `Duplicate updater artifact for target "${target}": "${seenTargets.get(target)}" and "${artifactName}"`,
      );
    }
    seenTargets.set(target, artifactName);
    platforms[target] = {
      signature,
      url: `${normalizedBaseUrl}/${encodeURIComponent(artifactName)}`,
    };
  }

  return {
    version: normalizedVersion,
    notes: notes ?? `Segno ${normalizedVersion}`,
    pub_date: pubDate ?? new Date().toISOString(),
    platforms,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const version = (args.version ?? "").replace(/^v/, "");
  const baseUrl = (args["base-url"] ?? "").replace(/\/$/, "");
  const dir = args.dir;
  const out = args.out ?? "latest.json";
  const notes = args.notes ?? `Segno ${version}`;

  if (!version || !baseUrl || !dir) {
    console.error(
      "Usage: node scripts/make-latest-json.mjs --version <semver> --base-url <url> --dir <dir> [--out latest.json]",
    );
    process.exit(1);
  }

  const manifest = buildManifest({ version, baseUrl, dir, notes });
  fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(
    `wrote ${out} for v${version} (${Object.keys(manifest.platforms).length} platform(s): ${Object.keys(manifest.platforms).join(", ") || "none"})`,
  );
}
