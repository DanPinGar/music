// Audits third-party licences across assets, UI runtime dependencies, Python engine
// production dependencies, and Rust workspace crates. Segno itself is proprietary, so
// every shipped dependency must carry a permissive licence (no GPL, AGPL, or NC).
//
// Usage:
//   node scripts/check-licenses.mjs
//   node scripts/check-licenses.mjs --only=assets,ui

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALLOWED_SPDX = new Set([
  "0BSD",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "BlueOak-1.0.0",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "CC0-1.0",
  "CDLA-Permissive-2.0",
  "ISC",
  "MIT",
  "MIT-0",
  "MPL-2.0",
  "OFL-1.1",
  "OpenSSL",
  "PSF-2.0",
  "Python-2.0",
  "Unicode-3.0",
  "Unicode-DFS-2016",
  "Unlicense",
  "Zlib",
]);

const REQUIRED_LICENCE_FILES = [
  "LICENSE",
  "apps/ui/public/piano/LICENSE.txt",
  "apps/ui/public/musicians/LICENSE.txt",
  "engine/src/segno_engine/audio/LICENSE-transkun.txt",
  "engine/src/segno_engine/audio/LICENSE-beat-this.txt",
];

/** Evaluates an SPDX expression (supporting OR, AND, `/`, `WITH`, and parentheses). */
function isSpdxAllowed(expression) {
  if (!expression || typeof expression !== "string") return false;
  const tokens = tokenizeSpdx(expression);
  if (tokens.length === 0) return false;
  let cursor = 0;

  function peek() {
    return tokens[cursor];
  }
  function consume() {
    const token = tokens[cursor];
    cursor += 1;
    return token;
  }

  function parseOr() {
    let value = parseAnd();
    while (peek() === "OR" || peek() === "/") {
      consume();
      const right = parseAnd();
      value = value || right;
    }
    return value;
  }

  function parseAnd() {
    let value = parseAtom();
    while (peek() === "AND") {
      consume();
      const right = parseAtom();
      value = value && right;
    }
    return value;
  }

  function parseAtom() {
    const token = consume();
    if (!token) return false;
    if (token === "(") {
      const value = parseOr();
      if (peek() === ")") consume();
      return value;
    }
    if (peek() === "WITH") {
      consume();
      const exception = consume();
      return Boolean(exception && ALLOWED_SPDX.has(`${token} WITH ${exception}`));
    }
    return ALLOWED_SPDX.has(token);
  }

  const ok = parseOr();
  return ok && cursor === tokens.length;
}

function tokenizeSpdx(raw) {
  const spaced = raw.replaceAll("(", " ( ").replaceAll(")", " ) ").replaceAll("/", " / ").trim();
  return spaced ? spaced.split(/\s+/) : [];
}

function checkAssets() {
  const missing = [];
  for (const rel of REQUIRED_LICENCE_FILES) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs) || fs.readFileSync(abs, "utf8").trim().length === 0) {
      missing.push(rel);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Missing or empty licence files:\n  - ${missing.join("\n  - ")}`);
  }
  return REQUIRED_LICENCE_FILES.length;
}

/** Walks runtime `dependencies` of UI workspace packages directly through local `node_modules`. */
function checkUi() {
  const entries = [
    path.join(root, "apps", "ui", "package.json"),
    path.join(root, "packages", "api-client", "package.json"),
  ];
  const visited = new Map();
  const failures = [];

  function visitPackage(pkgJsonPath) {
    const realPkgPath = fs.realpathSync(pkgJsonPath);
    if (visited.has(realPkgPath)) return;
    const pkg = JSON.parse(fs.readFileSync(realPkgPath, "utf8"));
    visited.set(realPkgPath, pkg);

    const isWorkspace = pkg.name?.startsWith("@segno/");
    if (!isWorkspace) {
      const license =
        typeof pkg.license === "string"
          ? pkg.license
          : typeof pkg.license === "object" && pkg.license?.type
            ? pkg.license.type
            : Array.isArray(pkg.licenses)
              ? pkg.licenses.map((entry) => entry.type).join(" OR ")
              : "";
      if (!isSpdxAllowed(license)) {
        failures.push(`${pkg.name}@${pkg.version}: ${license || "UNKNOWN"}`);
      }
    }

    const req = createRequire(realPkgPath);
    const deps = { ...pkg.dependencies };
    for (const depName of Object.keys(deps)) {
      const depPkgPath = resolvePackageJson(req, depName, path.dirname(realPkgPath));
      if (depPkgPath) visitPackage(depPkgPath);
    }
  }

  for (const entry of entries) visitPackage(entry);

  if (failures.length > 0) {
    throw new Error(`Disallowed UI dependency licences:\n  - ${failures.join("\n  - ")}`);
  }
  return visited.size - entries.length;
}

function resolvePackageJson(req, depName, fromDir) {
  try {
    return req.resolve(`${depName}/package.json`);
  } catch {
    // Some ESM packages do not export `./package.json`; walk up from the resolved entry or folder.
    let dir = fromDir;
    while (true) {
      const candidate = path.join(dir, "node_modules", depName, "package.json");
      if (fs.existsSync(candidate)) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  }
}

function checkPython() {
  const engineDir = path.join(root, "engine");
  const exported = execFileSync(
    "uv",
    [
      "export",
      "--directory",
      engineDir,
      "--frozen",
      "--no-dev",
      "--no-emit-project",
      "--no-header",
      "--no-hashes",
    ],
    { encoding: "utf8" },
  );
  const packages = [];
  for (const line of exported.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([A-Za-z0-9_.-]+)==/.exec(trimmed);
    if (match) packages.push(match[1].toLowerCase().replaceAll("_", "-"));
  }

  const pyScript = [
    "import importlib.metadata as m, json, sys",
    "wanted = set(json.loads(sys.argv[1]))",
    "out = []",
    "for dist in m.distributions():",
    "    name = (dist.metadata['Name'] or '').lower().replace('_', '-')",
    "    if name not in wanted:",
    "        continue",
    "    out.append({",
    "        'name': dist.metadata['Name'],",
    "        'version': dist.version,",
    "        'expr': dist.metadata.get('License-Expression') or '',",
    "        'license': dist.metadata.get('License') or '',",
    "        'classifiers': [c for c in dist.metadata.get_all('Classifier', []) if c.startswith('License ::')],",
    "    })",
    "print(json.dumps(out))",
  ].join("\n");

  const raw = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      engineDir,
      "--no-sync",
      "python",
      "-c",
      pyScript,
      JSON.stringify(packages),
    ],
    { encoding: "utf8" },
  );
  const dists = JSON.parse(raw);
  const found = new Set(dists.map((d) => d.name.toLowerCase().replaceAll("_", "-")));
  const failures = [];

  for (const pkg of packages) {
    if (!found.has(pkg)) failures.push(`${pkg}: not installed in engine/.venv`);
  }
  for (const dist of dists) {
    if (!isPythonLicenceAllowed(dist)) {
      failures.push(
        `${dist.name}@${dist.version}: expr=${dist.expr || "-"} license=${(dist.license.split(/\r?\n/)[0] || "-").slice(0, 60)} classifiers=${dist.classifiers.join(", ") || "-"}`,
      );
    }
  }

  if (failures.length > 0) {
    throw new Error(`Disallowed Python engine licences:\n  - ${failures.join("\n  - ")}`);
  }
  return dists.length;
}

function isPythonLicenceAllowed(dist) {
  if (dist.expr) return isSpdxAllowed(dist.expr);
  const combined = `${dist.license}\n${dist.classifiers.join("\n")}`;
  if (/\b(AGPL|GPL|LGPL|NonCommercial|CC-BY-NC)\b/i.test(combined)) return false;
  const permissiveHints = [
    /\bMIT\b/i,
    /\bApache(\s+Software)?\s+(License|2\.0)\b/i,
    /\bBSD\b/i,
    /\bISC\b/i,
    /\bPSF\b/i,
    /\bPython Software Foundation\b/i,
    /\bMPL[- ]2\.0\b/i,
    /\bUnlicense\b/i,
    /\bPublic Domain\b/i,
    /\bZlib\b/i,
  ];
  return permissiveHints.some((pattern) => pattern.test(combined));
}

function checkRust() {
  const versionInfo = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
  const hostMatch = /^host:\s+(\S+)/m.exec(versionInfo);
  if (!hostMatch) throw new Error("Could not determine rustc host target");
  const host = hostMatch[1];

  let raw;
  try {
    raw = execFileSync(
      "cargo",
      ["metadata", "--filter-platform", host, "--format-version", "1", "--locked", "--offline"],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  } catch {
    raw = execFileSync(
      "cargo",
      ["metadata", "--filter-platform", host, "--format-version", "1", "--locked"],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  }

  const metadata = JSON.parse(raw);
  const failures = [];
  let count = 0;
  for (const pkg of metadata.packages) {
    if (!pkg.source) continue; // Workspace crate.
    count += 1;
    if (!isSpdxAllowed(pkg.license)) {
      failures.push(`${pkg.name}@${pkg.version}: ${pkg.license || pkg.license_file || "UNKNOWN"}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Disallowed Rust crate licences:\n  - ${failures.join("\n  - ")}`);
  }
  return count;
}

const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const selected = new Set(
  onlyArg
    ? onlyArg.slice("--only=".length).split(",").filter(Boolean)
    : ["assets", "ui", "python", "rust"],
);

const checks = [
  ["assets", checkAssets],
  ["ui", checkUi],
  ["python", checkPython],
  ["rust", checkRust],
];

for (const [name, run] of checks) {
  if (!selected.has(name)) continue;
  const count = run();
  console.log(`licenses (${name}): ok (${count} checked)`);
}
