// Generates a Tauri v2 updater manifest (`latest.json`) from built release artifacts and their
// `.sig` minisign signatures.
//
// Usage:
//   node scripts/make-latest-json.mjs --version 0.1.0 --base-url https://.../v0.1.0 --dir artifacts --out latest.json

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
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

function targetForArtifact(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith("-setup.exe") || lower.endsWith("_x64-setup.exe")) {
    return "windows-x86_64";
  }
  if (lower.endsWith(".appimage")) {
    return lower.includes("aarch64") || lower.includes("arm64") ? "linux-aarch64" : "linux-x86_64";
  }
  if (lower.endsWith(".app.tar.gz")) {
    return lower.includes("aarch64") || lower.includes("arm64")
      ? "darwin-aarch64"
      : "darwin-x86_64";
  }
  return null;
}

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

const files = collectFiles(dir);
const byName = new Map(files.map((file) => [path.basename(file), file]));
const platforms = {};

for (const [name, fullPath] of byName) {
  if (!name.endsWith(".sig")) continue;
  const artifactName = name.slice(0, -4);
  if (!byName.has(artifactName)) continue;
  const target = targetForArtifact(artifactName);
  if (!target) continue;
  const signature = fs.readFileSync(fullPath, "utf8").trim();
  if (!signature) continue;
  platforms[target] = {
    signature,
    url: `${baseUrl}/${encodeURIComponent(artifactName)}`,
  };
}

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms,
};

fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(
  `wrote ${out} for v${version} (${Object.keys(platforms).length} platform(s): ${Object.keys(platforms).join(", ") || "none"})`,
);
