// Makes the bundle the app ships to install the analysis engine on demand: the engine's
// wheel and its dependencies pinned with hashes (from engine/uv.lock), in
// apps/desktop/src-tauri/engine-bundle, which the installer carries as a resource.
// `pnpm build` runs it before packaging; `pnpm engine:bundle` runs it alone.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engine = path.join(root, "engine");
const out = path.join(root, "apps", "desktop", "src-tauri", "engine-bundle");

// The folder keeps its README (committed, so the installer's resources always exist).
fs.mkdirSync(out, { recursive: true });
for (const file of fs.readdirSync(out)) {
  if (file.endsWith(".whl") || file === "requirements.txt") fs.rmSync(path.join(out, file));
}
const uv = (...args) => execFileSync("uv", args, { cwd: engine, stdio: "inherit" });
uv("build", "--wheel", "--out-dir", out);
uv(
  "export",
  "--frozen",
  "--no-dev",
  "--no-emit-project",
  "--no-header",
  "--format",
  "requirements.txt",
  "--output-file",
  path.join(out, "requirements.txt"),
);
// uv build leaves a .gitignore in the folder: not part of the bundle.
fs.rmSync(path.join(out, ".gitignore"), { force: true });
console.log(`engine bundle: ${fs.readdirSync(out).join(", ")}`);
