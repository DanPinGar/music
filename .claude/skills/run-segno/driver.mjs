#!/usr/bin/env node
// Driver for the Segno desktop app (Tauri 2 + WebView2) on Windows.
//
// Launches the real app with WebView2's DevTools port open, attaches Playwright to the
// webview over CDP and runs commands read from stdin, typed or piped as a script.
//
//   node .claude/skills/run-segno/driver.mjs               REPL (launch, ss, press, get, quit…)
//   node .claude/skills/run-segno/driver.mjs --smoke       launch in dev mode, smoke flow, quit
//   node .claude/skills/run-segno/driver.mjs --smoke prod  the same against the built app
//   node .claude/skills/run-segno/driver.mjs --cleanup     stop leftovers of earlier runs
//
// Paths are resolved from this file, so it runs from any directory.
// Logs and screenshots go to target/run-segno/ (ignored by git).

// biome-ignore-all lint/performance/useDomNodeTextContent: innerText keeps the breaks between flex items, which the printed text needs.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import { chromium } from "playwright-core";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const CDP_PORT = Number(process.env.SEGNO_CDP_PORT ?? 9222);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;
const VITE_PORT = 5173;
const OUT_DIR = path.join(ROOT, "target", "run-segno");
const SHOT_DIR = process.env.SCREENSHOT_DIR ?? path.join(OUT_DIR, "shots");
const APP_LOG = path.join(OUT_DIR, "app.log");
const BUILD_LOG = path.join(OUT_DIR, "build.log");
const DESKTOP_EXE = path.join(ROOT, "target", "debug", "segno-desktop.exe");
/** What `pnpm build` makes: the installed app's program, with its resources next to it. */
const RELEASE_EXE = path.join(ROOT, "target", "release", "segno-desktop.exe");
// Unless SEGNO_LIBRARY_DIR says otherwise, every launch gets a fresh library here, so agents
// never touch the user's own library.
const TEST_LIBRARY = path.join(OUT_DIR, "library");
const FFMPEG = path.join(ROOT, ".tools", "ffmpeg", "bin", "ffmpeg.exe");
// The name changes with the recipe, so an old cached clip is never reused.
const TEST_CLIP = path.join(OUT_DIR, "test-clip-v2.mp4");
/** A one-page PDF standing in for a song's sheet music. */
const TEST_SCORE = path.join(OUT_DIR, "smoke-score.pdf");
/** A four-bar harmonic analysis for the smoke test's clip. */
const TEST_HARMONY = {
  // A word of the glossary (vamp) and a chord (Si♭7) in the text, to follow and to play.
  summary:
    "Una frase en **Mi♭ mayor**, sin *vamp*: Si♭7 lleva a la tónica en una cadencia perfecta.",
  time_signature: "4/4",
  sources: [{ title: "Smoke", url: "https://example.org/score" }],
  sections: [
    {
      label: "A",
      first_bar: 1,
      last_bar: 4,
      key: "Eb major",
      page: 1,
      summary: "Tónica, dominante de la dominante y cadencia: I – IV – V65/V – V7 – I.",
      chords: [
        { bar: 1, beat: 1, symbol: "Eb", numeral: "I", function: "tonic" },
        { bar: 2, beat: 1, symbol: "Ab", numeral: "IV", function: "subdominant" },
        {
          bar: 2,
          beat: 3,
          symbol: "F7/A",
          numeral: "V65/V",
          function: "dominant",
          note: "Dominante secundaria.",
        },
        { bar: 3, beat: 1, symbol: "Bb7", numeral: "V7", function: "dominant" },
        { bar: 4, beat: 1, symbol: "Eb", numeral: "I", function: "tonic" },
      ],
      cadences: [{ bar: 4, kind: "perfect_authentic", note: "Cierra la frase." }],
      modulations: [],
      non_chord_tones: [{ bar: 3, beat: 2, kind: "passing", pitch: "C", voice: "soprano" }],
      voice_leading: [{ bar: 4, kind: "leading_tone", note: "Re sube a Mi♭." }],
    },
  ],
};
/** When the test clip's notes start: every half second. */
const TEST_NOTES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5];
// The first `pnpm dev` compiles the whole Rust workspace (about 4 minutes on a laptop).
const LAUNCH_TIMEOUT_MS = 10 * 60_000;
const APP_PAGE = /localhost:5173|tauri\.localhost/;
const ANSI_ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

fs.mkdirSync(SHOT_DIR, { recursive: true });

let child = null; // the process tree we started: `pnpm dev` or the built exe
let launchedHere = false; // only a driver that launched the app cleans up on exit
let browser = null; // Playwright's CDP connection to WebView2
let page = null; // the app's page inside the webview
const problems = []; // console errors and warnings, page errors and failed requests

const log = (...parts) => console.log(...parts);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rel = (file) => path.relative(ROOT, file);
const squash = (text) => text.replace(/\s+/g, " ").trim();

function need() {
  if (!page) throw new Error('no app attached: run "launch" first');
  return page;
}

function tail(file, lines) {
  try {
    const text = fs.readFileSync(file, "utf8").replace(ANSI_ESCAPES, "");
    return text.split(/\r?\n/).slice(-lines).join("\n");
  } catch {
    return "(no log yet)";
  }
}

/** Child environment with the tools installed in the user profile on PATH, even if this
 *  shell started before they were installed. */
function toolEnv(extra) {
  const toolDirs = [
    path.join(process.env.USERPROFILE ?? "", ".cargo", "bin"),
    path.join(
      process.env.LOCALAPPDATA ?? "",
      "Microsoft",
      "WinGet",
      "Packages",
      "astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe",
    ),
  ].filter((dir) => fs.existsSync(dir));
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "Path";
  const current = env[pathKey] ?? "";
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  env[pathKey] = [...toolDirs, current].join(path.delimiter);
  return { ...env, ...extra };
}

function powershell(script) {
  return spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
}

/**
 * Stops processes left by earlier runs. Ending `pnpm dev` from outside (closing its shell,
 * stopping a background task) leaves segno-desktop.exe, its WebView2 and Vite running, holding
 * ports 9222 and 5173. Only processes started from this repository are touched.
 */
function cleanupLeftovers() {
  const root = ROOT.replace(/'/g, "''");
  const result = powershell(`
    $root = '${root}'
    $stopped = @()
    foreach ($p in @(Get-Process segno-desktop -ErrorAction SilentlyContinue)) {
      if ($p.Path -like "$root*") { Stop-Process -Id $p.Id -Force; $stopped += "segno-desktop ($($p.Id))" }
    }
    $vite = Get-NetTCPConnection -LocalPort ${VITE_PORT} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($vite) {
      $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($vite.OwningProcess)"
      if ($proc.CommandLine -like "*$root*") { Stop-Process -Id $vite.OwningProcess -Force; $stopped += "vite ($($vite.OwningProcess))" }
    }
    if ($stopped.Count -gt 0) { "cleanup: stopped " + ($stopped -join ", ") } else { "cleanup: nothing left running" }
  `);
  log((result.stdout || result.stderr || "").trim());
}

function killTree(pid) {
  spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
}

function start(commandLine, env) {
  const out = fs.openSync(APP_LOG, "w");
  // A single command line with shell: true runs `pnpm` (a .cmd file) or the exe alike.
  const proc = spawn(commandLine, {
    cwd: ROOT,
    env,
    shell: true,
    stdio: ["ignore", out, out],
    windowsHide: true,
  });
  proc.on("exit", (code) => {
    fs.closeSync(out);
    if (child === proc) child = null;
    if (page) log(`the app process exited (code ${code})`);
  });
  return proc;
}

function buildForProduction(env) {
  const out = fs.openSync(BUILD_LOG, "w");
  const result = spawnSync("pnpm --filter @segno/desktop tauri build --debug --no-bundle", {
    cwd: ROOT,
    env,
    shell: true,
    stdio: ["ignore", out, out],
    windowsHide: true,
  });
  fs.closeSync(out);
  if (result.status !== 0) {
    throw new Error(`build failed; last lines of ${rel(BUILD_LOG)}:\n${tail(BUILD_LOG, 25)}`);
  }
}

async function devToolsUp() {
  try {
    const response = await fetch(`${CDP_URL}/json/version`, { signal: AbortSignal.timeout(1_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForDevTools() {
  const deadline = Date.now() + LAUNCH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await devToolsUp()) return;
    if (!child) {
      throw new Error(
        `the app exited before opening its window; last lines of ${rel(APP_LOG)}:\n${tail(APP_LOG, 25)}`,
      );
    }
    await sleep(500);
  }
  throw new Error(
    `no DevTools endpoint after ${LAUNCH_TIMEOUT_MS / 60_000} min; see ${rel(APP_LOG)}`,
  );
}

async function attach() {
  browser = await chromium.connectOverCDP(CDP_URL);
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    const pages = browser.contexts().flatMap((context) => context.pages());
    page = pages.find((candidate) => APP_PAGE.test(candidate.url())) ?? null;
    if (!page) await sleep(250);
  }
  if (!page) throw new Error("attached to WebView2 but the app page never appeared");
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  // Console 404 messages carry no URL; the response does.
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // Chromium cancels in-flight range requests of a <video> whenever it seeks: not a failure.
    if (request.resourceType() === "media" && reason.includes("ERR_ABORTED")) return;
    problems.push(`request failed: ${request.url()} ${reason}`);
  });
  await page.waitForSelector("[data-testid=app-bar]", { timeout: 30_000 });
}

async function launch(mode) {
  if (page) return log("already launched");
  if (mode !== "dev" && mode !== "prod" && mode !== "release") {
    throw new Error(`unknown mode "${mode}": use dev, prod or release`);
  }
  // The release build installs tools and the engine where it is told: never the user's folder.
  if (mode === "release" && !process.env.SEGNO_TOOLS_DIR) {
    throw new Error("launch release needs SEGNO_TOOLS_DIR (a throwaway tools folder)");
  }
  if (await devToolsUp()) {
    throw new Error(`port ${CDP_PORT} already serves DevTools (an earlier run?): run "cleanup"`);
  }
  launchedHere = true;
  const library = process.env.SEGNO_LIBRARY_DIR ?? TEST_LIBRARY;
  if (!process.env.SEGNO_LIBRARY_DIR) fs.rmSync(TEST_LIBRARY, { recursive: true, force: true });
  log(`library: ${library}${process.env.SEGNO_LIBRARY_DIR ? "" : " (fresh test library)"}`);
  const logsDir = path.join(OUT_DIR, "logs");
  fs.rmSync(logsDir, { recursive: true, force: true });
  const env = toolEnv({
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}`,
    SEGNO_LIBRARY_DIR: library,
    SEGNO_LOGS_DIR: logsDir,
    SEGNO_NO_UPDATES: "1",
  });
  if (mode === "prod") {
    log(`building the app with the UI embedded (log: ${rel(BUILD_LOG)})...`);
    buildForProduction(env);
    child = start(`"${DESKTOP_EXE}"`, env);
  } else if (mode === "release") {
    if (!fs.existsSync(RELEASE_EXE)) throw new Error("no release build: run pnpm build first");
    child = start(`"${RELEASE_EXE}"`, env);
  } else {
    log(`starting pnpm dev (log: ${rel(APP_LOG)}); a first run compiles Rust for minutes...`);
    child = start("pnpm dev", env);
  }
  await waitForDevTools();
  await attach();
  log(`launched (${mode}): ${page.url()}`);
}

/** Asks our app windows to close, as a user would, so WebView2 can flush its storage. */
function closeAppWindows() {
  const root = ROOT.replace(/'/g, "''");
  powershell(`
    $root = '${root}'
    foreach ($p in @(Get-Process segno-desktop -ErrorAction SilentlyContinue)) {
      if ($p.Path -like "$root*") { [void]$p.CloseMainWindow() }
    }
  `);
}

async function quit() {
  await browser?.close().catch(() => {});
  browser = null;
  page = null;
  if (child) {
    // Close the window first: killing WebView2 outright loses its latest localStorage writes.
    closeAppWindows();
    for (let waited = 0; child && waited < 8_000; waited += 200) await sleep(200);
    if (child?.pid) {
      log("the app did not exit after closing its window: killing its process tree");
      killTree(child.pid);
    } else {
      log("app closed");
    }
  }
  child = null;
  // Another driver's app may be running: only sweep up after our own launch.
  if (launchedHere) cleanupLeftovers();
}

async function apiConfig() {
  // Same IPC call the UI makes at start-up (apps/ui/src/platform/platform.ts).
  return need().evaluate(() => window.__TAURI_INTERNALS__.invoke("api_config"));
}

/** Writes a one-page PDF saying "Smoke score" (its cross-reference table is exact). */
function makeTestScore() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length 42 >>\nstream\nBT /F1 48 Tf 72 700 Td (Smoke score) Tj ET\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  fs.writeFileSync(TEST_SCORE, pdf, "latin1");
  return TEST_SCORE;
}

/**
 * A 5-second 1280×720 clip at 60 fps with a plucked note every half second (`TEST_NOTES`),
 * made once with the repo's ffmpeg.
 */
function makeTestClip() {
  if (fs.existsSync(TEST_CLIP)) return TEST_CLIP;
  if (!fs.existsSync(FFMPEG)) throw new Error("ffmpeg is missing: run `pnpm tools`");
  const notes = TEST_NOTES.map((start, index) => {
    const phase = `PI*${440 + 55 * index}*(t-${start})`;
    return `gte(t,${start})*exp(-(t-${start})*6)*(sin(2*${phase})+0.5*sin(4*${phase}))`;
  }).join("+");
  const result = spawnSync(
    FFMPEG,
    [
      ...["-v", "error", "-y"],
      ...["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=60:duration=5"],
      ...["-f", "lavfi", "-i", `aevalsrc='0.3*(${notes})':s=48000:d=5`],
      ...["-c:v", "libopenh264", "-c:a", "aac", "-shortest", TEST_CLIP],
    ],
    { encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg could not make the test clip: ${result.stderr}`);
  return TEST_CLIP;
}

/** A falling-notes clip drawn by the engine from 32 known notes (`synth-notes.json`). */
const NOTES_CLIP = path.join(OUT_DIR, "synth-notes.mp4");

function makeNotesClip() {
  if (fs.existsSync(NOTES_CLIP)) return NOTES_CLIP;
  const result = spawnSync(
    "uv",
    [
      ...["run", "--project", "engine", "--no-sync", "segno-engine", "synthetic", NOTES_CLIP],
      ...["--seconds", "8", "--seed", "3"],
    ],
    { cwd: ROOT, encoding: "utf8", windowsHide: true, env: toolEnv() },
  );
  if (result.status !== 0) throw new Error(`the engine could not draw a clip: ${result.stderr}`);
  return NOTES_CLIP;
}

/** State of the player's video element. */
function videoState(app) {
  return app.evaluate(() => {
    const video = document.querySelector("[data-testid=player-video]");
    return video
      ? {
          time: video.currentTime,
          paused: video.paused,
          rate: video.playbackRate,
          duration: video.duration,
          ready: video.readyState,
        }
      : null;
  });
}

/** GETs a path of the embedded API as JSON; null on an HTTP error. */
async function apiJson(apiPath) {
  const { base_url: baseUrl, token } = await apiConfig();
  const response = await fetch(`${baseUrl}${apiPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.ok ? response.json() : null;
}

/** A video as the embedded API describes it, or null. */
function fetchVideo(id) {
  return apiJson(`/videos/${id}`);
}

/**
 * Serves one file on 127.0.0.1 (a random port) with Range requests. The app's CSP allows media
 * from there, so the player can load files the API does not serve.
 */
function serveFile(file) {
  const size = fs.statSync(file).size;
  const types = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/mp4",
    ".webm": "video/webm",
  };
  const server = http.createServer((request, response) => {
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    let [start, end] = [0, size - 1];
    if (range?.[1]) [start, end] = [Number(range[1]), Math.min(Number(range[2] || end), end)];
    else if (range?.[2]) start = size - Number(range[2]);
    response.writeHead(range ? 206 : 200, {
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Type": types[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      ...(range && { "Content-Range": `bytes ${start}-${end}/${size}` }),
    });
    fs.createReadStream(file, { start, end }).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** Points the player's video at `url` until it can play through; returns the previous source. */
function swapSource(app, url) {
  return app.evaluate(async (source) => {
    const video = document.querySelector("[data-testid=player-video]");
    const previous = video.currentSrc;
    const ready = new Promise((resolve) =>
      video.addEventListener("canplaythrough", resolve, { once: true }),
    );
    video.src = source;
    await ready;
    return previous;
  }, url);
}

/**
 * The same timings on the open video's original file, which the API stops serving once the
 * seek proxy exists: the driver serves it, and the player gets its source back afterwards.
 */
async function benchOriginal(app, id, fps) {
  const system = await apiJson("/system");
  const folder = path.join(system.library_path, "media", id);
  const name = fs.readdirSync(folder).find((file) => file.startsWith("original."));
  if (!name) throw new Error(`no original file in ${folder}`);
  const server = await serveFile(path.join(folder, name));
  const previous = await swapSource(app, `http://127.0.0.1:${server.address().port}/${name}`);
  try {
    return await bench(app, fps);
  } finally {
    await swapSource(app, previous);
    server.close();
    server.closeAllConnections();
  }
}

/** Waits until the API has prepared the video for navigation; returns it, or null. */
async function waitForPreparation(id, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastReport = Date.now();
  while (Date.now() < deadline) {
    const video = await fetchVideo(id);
    if (!video?.preparation) return video;
    if (Date.now() - lastReport > 5_000) {
      const { stage, progress } = video.preparation;
      log(`  preparing ${video.title}: ${stage} ${Math.round(progress * 100)} %`);
      lastReport = Date.now();
    }
    await sleep(500);
  }
  return null;
}

/**
 * Times what the navigation budget measures, on the open video: jumps to ten points spread
 * over it, then 30 frame steps back and 30 forward from the middle, enough to cross a whole
 * keyframe interval (milliseconds from setting `currentTime` to the `seeked` event: the new
 * frame is ready to show), then three play starts after a jump (from `play()` to the first
 * new frame on screen).
 */
function bench(app, fps) {
  return app.evaluate(async (framesPerSecond) => {
    const video = document.querySelector("[data-testid=player-video]");
    const seeked = () =>
      new Promise((resolve) => video.addEventListener("seeked", resolve, { once: true }));
    const timed = async (time) => {
      const start = performance.now();
      video.currentTime = time;
      await seeked();
      return Math.round(performance.now() - start);
    };
    const summary = (values) => {
      const sorted = [...values].sort((a, b) => a - b);
      const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
      return { median: sorted[Math.floor(sorted.length / 2)], p95, max: sorted.at(-1) };
    };
    video.pause();
    const fractions = [0.71, 0.14, 0.53, 0.04, 0.92, 0.42, 0.24, 0.64, 0.09, 0.84];
    const jumps = [];
    for (const fraction of fractions) jumps.push(await timed(fraction * video.duration));
    await timed(video.duration / 2);
    const back = [];
    for (let i = 0; i < 30; i += 1) back.push(await timed(video.currentTime - 1 / framesPerSecond));
    const forward = [];
    for (let i = 0; i < 30; i += 1)
      forward.push(await timed(video.currentTime + 1 / framesPerSecond));
    const nextFrameShown = () =>
      new Promise((resolve) => {
        const from = video.currentTime;
        const onFrame = (_now, frame) => {
          if (frame.mediaTime > from + 0.001) resolve();
          else video.requestVideoFrameCallback(onFrame);
        };
        video.requestVideoFrameCallback(onFrame);
      });
    const playStarts = [];
    for (const fraction of [0.33, 0.61, 0.87]) {
      await timed(fraction * video.duration);
      const start = performance.now();
      const shown = nextFrameShown();
      await video.play();
      await shown;
      playStarts.push(Math.round(performance.now() - start));
      video.pause();
    }
    return {
      source: video.currentSrc.includes("copy=seek-proxy") ? "seek proxy" : "original",
      jumps: summary(jumps),
      frameBack: summary(back),
      frameForward: summary(forward),
      playStart: summary(playStarts),
    };
  }, fps);
}

/** Id of the video open in the player, from the URL. */
function openVideoId(app) {
  return /#\/videos\/([0-9a-f-]+)/.exec(app.url())?.[1] ?? null;
}

/** The end-to-end flow verified when this skill was written. Returns true when all pass. */
async function smoke() {
  const app = need();
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push(ok);
    log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
  };
  const appears = (selector, timeout = 5_000) =>
    app.waitForSelector(selector, { timeout }).then(
      () => true,
      () => false,
    );

  await app.reload();
  const connected = await appears("[data-testid=app-name][data-core-version]", 30_000);
  const version = connected
    ? await app.getAttribute("[data-testid=app-name]", "data-core-version")
    : "";
  check(
    "the app bar knows the core's version (the UI reached the API with its token)",
    connected && /\d/.test(version ?? ""),
    `Segno ${version}`,
  );
  const language = await app.evaluate(() => document.documentElement.lang);
  check(
    "library screen renders",
    await appears("h1"),
    `${language}: ${await app.locator("h1").innerText()}`,
  );
  await COMMANDS.ss("smoke-1-library");

  await app.keyboard.press("Control+k");
  check("Ctrl+K opens the command palette", await appears("[data-slot=command-input]"));
  await app.keyboard.type(language === "es" ? "atajo" : "shortcut", { delay: 20 });
  await COMMANDS.ss("smoke-2-palette");
  await app.keyboard.press("Enter");
  check(
    "Enter runs the selected command (shortcuts dialog)",
    await appears("[data-slot=dialog-content]"),
  );
  await COMMANDS.ss("smoke-3-shortcuts");
  await app.keyboard.press("Escape");
  await sleep(300);

  await app.keyboard.press("?");
  check('"?" opens the shortcuts dialog', await appears("[data-slot=dialog-content]"));
  // MIDI learn waits on the core's MIDI socket: it opens (the CSP allows it), then closes.
  const learn = app.locator("[data-testid^=midi-learn-]").first();
  await learn.click();
  const listening = await appears("[data-testid=midi-status][data-access=ready]");
  const inputs = squash(await app.locator("[data-testid=midi-status]").innerText());
  await learn.click();
  check(
    "MIDI learn reaches the core's MIDI inputs, and lets them go",
    listening && (await appears("[data-testid=midi-status][data-access=off]")),
    inputs,
  );
  await app.keyboard.press("Escape");
  await sleep(300);

  await app.keyboard.press("Control+2");
  await sleep(300);
  // The Player tab reopens the last video of this library, if any.
  check("Ctrl+2 opens the player", /#\/(player|videos\/)/.test(app.url()), app.url());
  await app.keyboard.press("Control+1");
  await sleep(300);
  check("Ctrl+1 returns to the library", app.url().endsWith("#/"), app.url());

  const toggle = app.getByRole("button", { name: /^(Idioma|Language)$/ });
  await toggle.click();
  await sleep(300);
  const switched = await app.evaluate(() => document.documentElement.lang);
  check(
    "the language button switches language",
    switched !== language,
    `${language} -> ${switched}`,
  );
  await toggle.click();
  await sleep(300);

  const videos = await COMMANDS.get("/videos", { quiet: true });
  check(
    "the embedded API answers GET /videos with the session token",
    videos === 200,
    `HTTP ${videos}`,
  );

  // Import a generated clip through the API and study it in the player.
  const imported = await COMMANDS.import("test-clip", { quiet: true });
  check(
    "POST /videos/import adds a clip made with ffmpeg",
    imported?.status === "ready",
    imported ? `${imported.width}×${imported.height} @ ${imported.fps} fps` : "import failed",
  );
  if (imported) {
    const prepared = await waitForPreparation(imported.id, 120_000);
    check(
      "the core prepares it for instant navigation (seek proxy, thumbnails, waveform)",
      prepared?.seek_proxy === true &&
        prepared.has_peaks === true &&
        prepared.thumbnails !== null &&
        !prepared.preparation_error,
      prepared?.preparation_error ??
        (prepared ? `${prepared.thumbnails?.count} thumbnails` : "not found or timed out"),
    );
    const sprite = await COMMANDS.get(`/videos/${imported.id}/thumbnails`, { quiet: true });
    const peaks = await COMMANDS.get(`/videos/${imported.id}/peaks`, { quiet: true });
    check(
      "the API serves its thumbnails and waveform",
      sprite === 200 && peaks === 200,
      `HTTP ${sprite} / ${peaks}`,
    );
    const switched = await app
      .waitForFunction(
        () =>
          document
            .querySelector("[data-testid=player-video]")
            ?.currentSrc.includes("copy=seek-proxy") === true,
        null,
        { timeout: 10_000 },
      )
      .then(
        () => true,
        () => false,
      );
    check("the player switches to the seek proxy", switched);
    const loaded = await app
      // HAVE_ENOUGH_DATA: playable through. With only the first frame (2), the first play
      // stalls for a moment while the decoder starts.
      .waitForFunction(
        () => (document.querySelector("[data-testid=player-video]")?.readyState ?? 0) >= 4,
        null,
        {
          timeout: 15_000,
        },
      )
      .then(
        () => true,
        () => false,
      );
    const state = await videoState(app);
    check(
      "the player loads the media from the API",
      loaded,
      state ? `${state.duration.toFixed(2)} s` : "",
    );

    await app.keyboard.press("Space");
    const started = Date.now();
    const playing = await app
      .waitForFunction(
        () => {
          const video = document.querySelector("[data-testid=player-video]");
          return video !== null && !video.paused && video.currentTime > 0.3;
        },
        null,
        { timeout: 3_000 },
      )
      .then(
        () => true,
        () => false,
      );
    let now = await videoState(app);
    check("Space plays", playing, `t = ${now?.time.toFixed(3)} after ${Date.now() - started} ms`);
    await app.keyboard.press("Space");
    await sleep(200);
    now = await videoState(app);
    check("Space pauses", now?.paused === true);

    await app.keyboard.press("Home");
    await app.keyboard.press(".");
    await sleep(200);
    now = await videoState(app);
    check(
      '"." steps exactly one frame at 60 fps',
      Math.abs((now?.time ?? 0) - 1.5 / 60) < 0.001,
      `t = ${now?.time.toFixed(4)}`,
    );
    // The arrows' step is remembered per video and in this webview: choose 2 s in its menu.
    await app.click("[data-testid=step-unit]");
    await app.click("[data-testid=step-2]", { timeout: 3_000 }).catch(() => {});
    await app.keyboard.press("Escape");
    await sleep(200);
    const step = squash(await app.locator("[data-testid=step-unit]").innerText());
    await app.keyboard.press("ArrowRight");
    await sleep(200);
    now = await videoState(app);
    check(
      '"→" jumps the step chosen in its menu: 2 seconds',
      Math.abs((now?.time ?? 0) - (2 + 1.5 / 60)) < 0.001,
      `${step}, t = ${now?.time.toFixed(4)}`,
    );
    await app.keyboard.press("-");
    await sleep(100);
    now = await videoState(app);
    const marked = await app.getAttribute("[data-testid=player-rate]", "data-changed");
    await app.keyboard.press("=");
    await sleep(100);
    const normal = await videoState(app);
    check(
      '"-" slows down to 95 %, which stands out, and "=" brings back 100 %',
      now?.rate === 0.95 && marked === "true" && normal?.rate === 1,
      `rate = ${now?.rate} (marked ${marked}), then ${normal?.rate}`,
    );

    // The timeline: waveform and attacks, stepping by attack, jumps, zoom and the preview.
    const detail = app.locator("[data-testid=timeline-detail]");
    const drawn = await app
      .waitForFunction(
        () => {
          const canvas = document.querySelector("[data-testid=timeline-detail]");
          return canvas?.getAttribute("data-waveform") === "ready" &&
            Number(canvas.getAttribute("data-attacks")) > 0
            ? canvas.getAttribute("data-attacks")
            : null;
        },
        null,
        { timeout: 10_000 },
      )
      .then(
        (handle) => handle.jsonValue(),
        () => null,
      );
    check(
      "the timeline draws the waveform and the attacks found in the audio",
      Number(drawn) === TEST_NOTES.length,
      `${drawn ?? 0} attacks for ${TEST_NOTES.length} notes`,
    );

    await app.keyboard.press("Home");
    await app.keyboard.press("Shift+ArrowRight");
    await app.keyboard.press("Shift+ArrowRight");
    await sleep(200);
    const second = (await videoState(app))?.time ?? 0;
    await app.keyboard.press("Shift+ArrowLeft");
    await sleep(200);
    const first = (await videoState(app))?.time ?? 0;
    check(
      '"Shift+→" and "Shift+←" step from attack to attack',
      Math.abs(second - TEST_NOTES[1]) <= 0.02 && Math.abs(first - TEST_NOTES[0]) <= 0.02,
      `t = ${second.toFixed(3)}, then ${first.toFixed(3)}`,
    );

    const area = await detail.boundingBox();
    // The zoom outlives the test library (localStorage): start from the whole clip.
    await app.keyboard.press("Control+0");
    await sleep(100);
    if (area) await app.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    await sleep(200);
    now = await videoState(app);
    check(
      "a click on the timeline, showing the whole clip, jumps there",
      Math.abs((now?.time ?? 0) - (now?.duration ?? 0) / 2) < 0.1,
      `t = ${now?.time.toFixed(3)}`,
    );

    const span = async () => Number(await detail.getAttribute("data-span"));
    const before = await span();
    if (area) {
      await app.mouse.move(area.x + area.width * 0.3, area.y + area.height / 2);
      await app.keyboard.down("Control");
      await app.mouse.wheel(0, -300);
      await app.keyboard.up("Control");
    }
    await sleep(200);
    const zoomed = await span();
    await app.keyboard.press("Control+0");
    await sleep(100);
    const fitted = await span();
    check(
      "Ctrl + wheel zooms the detail view and Ctrl+0 shows the whole song",
      zoomed < before && Math.abs(fitted - (now?.duration ?? 0)) < 0.1,
      `${before} s -> ${zoomed} s -> ${fitted} s`,
    );

    if (area) await app.mouse.move(area.x + area.width * 0.7, area.y + area.height / 2);
    const exact = await app
      .waitForSelector("[data-testid=timeline-preview][data-exact=true]", { timeout: 5_000 })
      .then(
        () => true,
        () => false,
      );
    check("hovering the detail view previews the exact frame", exact);
    await COMMANDS.ss("smoke-4-player");
    await app.mouse.move(0, 0);

    // Beat grid by tap tempo, stepping by beat, go-to, history, markers, loops, memory.
    const seekTo = (time) =>
      app.evaluate((t) => {
        document.querySelector("[data-testid=player-video]").currentTime = t;
      }, time);
    const timeNow = async () => (await videoState(app))?.time ?? -1;
    const goTo = async (text) => {
      await app.keyboard.press("G");
      await app.waitForSelector("[cmdk-input]:focus", { timeout: 3_000 });
      await app.keyboard.type(text, { delay: 20 });
      await sleep(150);
      await app.keyboard.press("Enter");
      // Until the dialog has gone, keys belong to it.
      await app.waitForSelector("[data-slot=dialog-content]", {
        state: "detached",
        timeout: 3_000,
      });
      await sleep(100);
    };

    await seekTo(0.3);
    await app.evaluate(() => document.querySelector("[data-testid=player-video]").play());
    await sleep(150);
    for (let tap = 0; tap < 4; tap++) {
      await app.keyboard.press("T");
      await sleep(500);
    }
    await app.keyboard.press("Space");
    await sleep(300);
    const beats = ((await detail.getAttribute("data-grid")) ?? "")
      .split(",")
      .filter(Boolean)
      .map(Number);
    const position = squash(await app.locator("[data-testid=grid-position]").innerText());
    check(
      '"T" taps a beat grid while playing',
      beats.length >= 3 && /\d+\.\d/.test(position),
      `${beats.length} beats: ${position}`,
    );

    await app.keyboard.press("S");
    await app.keyboard.press("Home");
    await app.keyboard.press("ArrowRight");
    await sleep(250);
    // The first beat after 0: tapped, or extrapolated before the first tap.
    const period =
      beats.length > 1
        ? (beats[Math.min(4, beats.length - 1)] - beats[0]) / Math.min(4, beats.length - 1)
        : 0.5;
    let firstBeat = beats[0] ?? 0;
    while (firstBeat - period > 0.001) firstBeat -= period;
    const onBeat = await timeNow();
    const unit = squash(await app.locator("[data-testid=step-unit]").innerText());
    check(
      '"S" steps by beat: "→" lands on the first beat',
      Math.abs(onBeat - firstBeat) < 0.002,
      `${unit}, t = ${onBeat.toFixed(3)} for ${firstBeat.toFixed(3)}`,
    );
    await app.keyboard.press("S");
    await app.keyboard.press("S");

    await goTo("3.5");
    const went = await timeNow();
    check('"G" goes to a typed time', Math.abs(went - 3.5) < 0.01, `t = ${went.toFixed(3)}`);

    await goTo("4.5");
    await sleep(1000);
    await app.keyboard.press("Home");
    await sleep(1000);
    await app.keyboard.press("Alt+ArrowLeft");
    await sleep(300);
    const back = await timeNow();
    await app.keyboard.press("Alt+ArrowRight");
    await sleep(300);
    const forward = await timeNow();
    check(
      '"Alt+←" goes back to before the last jump and "Alt+→" returns',
      Math.abs(back - 4.5) < 0.01 && forward < 0.01,
      `t = ${back.toFixed(3)}, then ${forward.toFixed(3)}`,
    );

    await seekTo(1.25);
    await sleep(200);
    await app.keyboard.press("M");
    await app
      .waitForFunction(
        () => document.querySelector("[data-testid=markers-toggle]")?.textContent?.endsWith("1"),
        null,
        { timeout: 5_000 },
      )
      .catch(() => {});
    await app.keyboard.press("Home");
    await app.keyboard.press("1");
    await sleep(250);
    const atMarker = await timeNow();
    check(
      '"M" adds a marker and "1" jumps to it',
      Math.abs(atMarker - 1.25) < 0.01,
      `t = ${atMarker.toFixed(3)}`,
    );

    await seekTo(1);
    await sleep(150);
    await app.keyboard.press("A");
    await seekTo(2);
    await sleep(150);
    await app.keyboard.press("B");
    await sleep(150);
    const loopRange = await detail.getAttribute("data-loop");
    await app.keyboard.press("Home");
    await sleep(200);
    await app.keyboard.press("Space");
    await sleep(2_600);
    const looping = await videoState(app);
    await app.keyboard.press("Space");
    const loopText = squash(await app.locator("[data-testid=loop-state]").innerText());
    const gaps = ((await app.getAttribute("[data-testid=player-video]", "data-loop-gaps")) ?? "")
      .split(",")
      .filter(Boolean)
      .map(Number);
    check(
      '"A" and "B" set a loop that plays round and round',
      loopRange === "1.000-2.000" &&
        /×[3-9]/.test(loopText) &&
        (looping?.time ?? 0) >= 1 &&
        (looping?.time ?? 0) < 2.05,
      `${loopText}, gaps ${gaps.join("/")} ms`,
    );

    await sleep(1_500); // the state is saved a second after the last change
    await app.reload();
    const restored = await app
      .waitForFunction(
        () =>
          document.querySelector("[data-testid=timeline-detail]")?.getAttribute("data-loop") ===
          "1.000-2.000",
        null,
        { timeout: 15_000 },
      )
      .then(
        () => true,
        () => false,
      );
    await sleep(500);
    const reopened = squash(await app.locator("[data-testid=grid-position]").innerText());
    const markersAfter = squash(await app.locator("[data-testid=markers-toggle]").innerText());
    check(
      "the video reopens with its loop, beat grid and markers",
      restored && /\d+\.\d/.test(reopened) && markersAfter.endsWith("1"),
      `${reopened}; ${markersAfter}`,
    );
    await COMMANDS.ss("smoke-5-study");

    // Timeline gestures: Shift + drag, edges that snap (Alt: free), double-click.
    await app.keyboard.press("Shift+R"); // no loop
    // No beat grid either: its tapped beats would compete with the attacks for snapping.
    await app.keyboard.press("Control+k");
    await app.waitForSelector("[cmdk-input]:focus", { timeout: 3_000 });
    await app.keyboard.type("grid.clear", { delay: 10 });
    await app.keyboard.press("Enter");
    await app.waitForSelector("[data-slot=dialog-content]", { state: "detached", timeout: 3_000 });
    await app.keyboard.press("Control+0");
    await sleep(150);
    const loopAttr = () => detail.getAttribute("data-loop");
    // From 0.975 s, 15 ms before an attack: within snapping reach (8 px) at any timeline width.
    await COMMANDS.drag("[data-testid=timeline-detail] 0.195 0.41 Shift");
    const drawn2 = await loopAttr();
    await COMMANDS.drag("[data-testid=timeline-detail] 0.41 0.495");
    const snapped = await loopAttr();
    await COMMANDS.drag("[data-testid=timeline-detail] 0.498 0.495 Alt");
    const free = await loopAttr();
    check(
      "Shift + drag makes a loop whose edges drag and snap to the attacks (Alt: no snapping)",
      drawn2 === "0.990-2.050" && snapped === "0.990-2.490" && free === "0.990-2.475",
      `${drawn2}, ${snapped}, ${free}`,
    );

    const count = async () =>
      Number(
        squash(await app.locator("[data-testid=markers-toggle]").innerText()).match(/\d+$/)?.[0],
      );
    const markersBefore = await count();
    await COMMANDS["dblclick-at"]("[data-testid=timeline-detail] 0.8 0.7");
    await sleep(600);
    check(
      "a double-click on the timeline adds a marker",
      (await count()) === markersBefore + 1,
      `${markersBefore} -> ${await count()}`,
    );

    await app.click("[data-testid=return-on-pause]");
    await seekTo(3);
    await sleep(200);
    await app.keyboard.press("Space");
    await sleep(700);
    await app.keyboard.press("Space");
    await sleep(300);
    const returned = await timeNow();
    await app.click("[data-testid=return-on-pause]");
    check(
      "with return-on-pause, pausing goes back to where playback started",
      Math.abs(returned - 3) < 0.01,
      `t = ${returned.toFixed(3)}`,
    );

    // The trim: start and end cut off at the playhead, kept to by jumps, playback and the
    // timeline, and saved with the video.
    await app.keyboard.press("Shift+R"); // no loop
    await seekTo(1);
    await sleep(200);
    await app.keyboard.press("Shift+Home");
    await seekTo(3);
    await sleep(200);
    await app.keyboard.press("Shift+End");
    await app.keyboard.press("Control+0");
    await sleep(150);
    const trimmedView = `${await detail.getAttribute("data-start")}+${await detail.getAttribute("data-span")}`;
    await app.keyboard.press("Home");
    await sleep(200);
    const home = await timeNow();
    const clock = squash(await app.locator("[data-testid=player-time]").innerText());
    await seekTo(2.6);
    await sleep(200);
    await app.keyboard.press("Space");
    await sleep(1_000);
    const stopped = await videoState(app);
    check(
      "a trim set at the playhead keeps jumps, playback and the timeline inside it",
      trimmedView === "1.000+2.000" &&
        Math.abs(home - 1) < 0.01 &&
        clock === "0:00.0 / 0:02" &&
        stopped?.paused === true &&
        Math.abs((stopped?.time ?? 0) - 3) < 0.01,
      `view ${trimmedView}, Home -> ${home.toFixed(3)} ("${clock}"), stopped at ${stopped?.time.toFixed(3)}`,
    );
    await sleep(1_500); // saved a second after the change
    await app.reload();
    const trimKept = await app
      .waitForFunction(
        () =>
          document
            .querySelector("[data-testid=trim-state]")
            ?.textContent?.includes("0:01.0–0:03.0"),
        null,
        { timeout: 15_000 },
      )
      .then(
        () => true,
        () => false,
      );
    const listedTrim = (await apiJson("/videos"))?.find((video) => video.id === imported.id)?.trim;
    await app.keyboard.press("Control+k");
    await app.waitForSelector("[cmdk-input]:focus", { timeout: 3_000 });
    await app.keyboard.type("trim.clear", { delay: 10 });
    await app.keyboard.press("Enter");
    await app.waitForSelector("[data-slot=dialog-content]", { state: "detached", timeout: 3_000 });
    await app.keyboard.press("Control+0");
    await sleep(150);
    const untrimmed = Number(await detail.getAttribute("data-span"));
    check(
      "the trim is kept with the video (the library lists its length), and removed from the palette",
      trimKept &&
        listedTrim?.start_ms === 1000 &&
        listedTrim?.end_ms === 3000 &&
        Math.abs(untrimmed - (now?.duration ?? 0)) < 0.1,
      `listed ${JSON.stringify(listedTrim)}, span ${untrimmed} s after removing it`,
    );

    // Locators, as in Ableton Live: a jump waits for the next bar while playing, a click in the
    // ruler plays from there, and the right-click menu adds a locator, makes it the song start
    // (where Play starts) and deletes it.
    const pending = () => detail.getAttribute("data-pending");
    await seekTo(0.3);
    await app.evaluate(() => document.querySelector("[data-testid=player-video]").play());
    await sleep(150);
    for (let tap = 0; tap < 4; tap++) {
      await app.keyboard.press("T");
      await sleep(500);
    }
    const tapped = ((await detail.getAttribute("data-grid")) ?? "")
      .split(",")
      .filter(Boolean)
      .map(Number);
    await app.keyboard.press("Space");
    await app.click("[data-testid=quantize]");
    await app.click("[data-testid=quantize-bar]");
    await app.waitForSelector("[data-testid=quantize-bar]", { state: "detached", timeout: 3_000 });
    await sleep(200);
    await seekTo(0.3);
    await app.evaluate(() => document.querySelector("[data-testid=player-video]").play());
    await app.waitForFunction(
      () => document.querySelector("[data-testid=player-video]").currentTime > 0.6,
      null,
      { timeout: 5_000 },
    );
    const pressedAt = await timeNow();
    await app.keyboard.press("1");
    const waiting = await pending();
    await app
      .waitForFunction(
        () =>
          !document.querySelector("[data-testid=timeline-detail]")?.getAttribute("data-pending"),
        null,
        { timeout: 6_000 },
      )
      .catch(() => {});
    await sleep(100);
    const launchedAt = Number(
      await app.getAttribute("[data-testid=player-video]", "data-launched-at"),
    );
    const landed = await timeNow();
    await app.keyboard.press("Space");
    // Bar lines: every 4 beats from the first tap.
    const beat = tapped.length > 1 ? (tapped.at(-1) - tapped[0]) / (tapped.length - 1) : 0.5;
    let barLine = tapped[0] ?? 0;
    while (barLine <= pressedAt + 0.001) barLine += 4 * beat;
    check(
      'while playing, "1" jumps to its locator on the next bar (launch quantization)',
      Boolean(waiting) &&
        Math.abs(launchedAt - barLine) < 0.06 &&
        landed >= 1.25 &&
        landed < 1.25 + 0.5,
      `pressed at ${pressedAt.toFixed(3)}, waited for ${launchedAt.toFixed(3)} (bar at ${barLine.toFixed(3)}), landed ${landed.toFixed(3)}`,
    );

    await app.click("[data-testid=quantize]");
    await app.click("[data-testid=quantize-none]");
    await app.waitForSelector("[data-testid=quantize-none]", { state: "detached", timeout: 3_000 });
    await app.keyboard.press("Control+0");
    await sleep(200);
    await COMMANDS["click-at"]("[data-testid=timeline-detail] 0.5 0.1");
    await sleep(400);
    const fromRuler = await videoState(app);
    await app.keyboard.press("Space");
    check(
      "a click in the timeline's ruler plays from there",
      fromRuler?.paused === false && fromRuler.time >= 2.5 && fromRuler.time < 3.2,
      `playing ${!fromRuler?.paused} at ${fromRuler?.time.toFixed(3)}`,
    );

    const rightClick = async (fx, fy) => {
      const box = await detail.boundingBox();
      await app.mouse.click(box.x + fx * box.width, box.y + fy * box.height, { button: "right" });
      await app.waitForSelector("[data-testid=timeline-menu]", { timeout: 3_000 });
    };
    const locatorsBefore = await count();
    await rightClick(0.6, 0.7);
    await app.click("[data-testid=menu-add-locator]");
    await app
      .waitForFunction(
        (before) =>
          Number(
            document.querySelector("[data-testid=markers-toggle]")?.textContent?.match(/\d+$/)?.[0],
          ) ===
          before + 1,
        locatorsBefore,
        { timeout: 5_000 },
      )
      .catch(() => {});
    const locatorsAdded = await count();
    // Its flag, in the ruler at 3 s (60 % of the clip), a few pixels right of its line.
    const flag = async () => {
      const box = await detail.boundingBox();
      return [0.6 + 6 / box.width, 0.15];
    };
    await rightClick(...(await flag()));
    await app.click("[data-testid=menu-song-start]");
    await sleep(300);
    const songStart = await detail.getAttribute("data-song-start");
    await seekTo(4.5);
    await sleep(200);
    await app.keyboard.press("Space");
    await sleep(400);
    const fromStart = await videoState(app);
    await app.keyboard.press("Space");
    await seekTo(4);
    await sleep(200);
    await app.keyboard.press("Shift+Space");
    await sleep(300);
    const fromHere = await videoState(app);
    await app.keyboard.press("Space");
    await rightClick(...(await flag()));
    await app.click("[data-testid=menu-delete]");
    await sleep(600);
    check(
      "the right-click menu adds a locator, makes it the song start (Shift+Space: from here) and deletes it",
      locatorsAdded === locatorsBefore + 1 &&
        Boolean(songStart) &&
        fromStart !== null &&
        fromStart.time >= 3 &&
        fromStart.time < 3.6 &&
        fromHere !== null &&
        fromHere.time >= 4 &&
        (await count()) === locatorsBefore &&
        !(await detail.getAttribute("data-song-start")),
      `${locatorsBefore} -> ${locatorsAdded} -> ${await count()} locators, Play from 4.5 -> ${fromStart?.time.toFixed(3)}, Shift+Space from 4 -> ${fromHere?.time.toFixed(3)}`,
    );

    // "F" leaves only the video, and brings the bars back.
    const barHeights = () =>
      app.evaluate(() =>
        ["app-bar", "player-header", "timeline-detail", "transport"].map(
          (id) => document.querySelector(`[data-testid=${id}]`)?.offsetHeight ?? 0,
        ),
      );
    await app.keyboard.press("f");
    await sleep(200);
    const hiddenBars = await barHeights();
    await app.keyboard.press("f");
    await sleep(200);
    const shownBars = await barHeights();
    check(
      '"F" hides every bar for only the video, and brings them back',
      hiddenBars.every((height) => height === 0) && shownBars.every((height) => height > 0),
      `${hiddenBars.join("/")} -> ${shownBars.join("/")} px`,
    );

    // Comments: C at the playhead, Markdown, a time that jumps, the keys back after saving.
    await app.keyboard.press("Shift+R");
    await seekTo(2);
    await sleep(200);
    await app.keyboard.press("C");
    const composing = await app
      .waitForSelector("[data-testid=comment-composer] textarea:focus", { timeout: 3_000 })
      .then(
        () => true,
        () => false,
      );
    await app.keyboard.type("Pedal **aquí**; repite desde 0:01.5", { delay: 10 });
    await app.keyboard.press("Control+Enter");
    await app
      .waitForSelector("[data-testid=comment-row] strong", { timeout: 5_000 })
      .catch(() => {});
    await app.keyboard.press("Home");
    await sleep(200);
    const keysBack = (await timeNow()) < 0.01;
    const row = app.locator("[data-testid=comment-row]").first();
    const bold = await row
      .locator("strong")
      .innerText()
      .catch(() => "");
    await row
      .locator("[data-testid=comment-time]")
      .click()
      .catch(() => {});
    await sleep(250);
    const jumped = await timeNow();
    check(
      '"C" writes a Markdown comment whose times jump there; saving gives the keys back',
      composing && bold === "aquí" && Math.abs(jumped - 1.5) < 0.01 && keysBack,
      `bold "${bold}", t = ${jumped.toFixed(3)}, keys back: ${keysBack}`,
    );

    await app.keyboard.press("Control+0");
    await sleep(150);
    await COMMANDS.move("[data-testid=timeline-detail] 0.5 0.7"); // 2.5 s
    const said = await app
      .waitForSelector("[data-testid=timeline-preview-comment]", { timeout: 3_000 })
      .then((handle) => handle.innerText())
      .catch(() => "");
    check("hovering the timeline shows the comment there", said.includes("Pedal aquí"), said);
    await COMMANDS.ss("smoke-6-comments");
    await app.mouse.move(0, 0);

    // The library: the clip's row, renaming and tagging it, searching, the download dialog
    // refusing other links, and deleting it with its files.
    await app.keyboard.press("Control+1");
    const videoRow = "[data-testid=video-row]";
    const listed = await appears(videoRow);
    const layout = await app
      .locator(videoRow)
      .evaluate((element) => {
        const name = element.querySelector("[data-testid=video-name]");
        const box = name.getBoundingClientRect();
        const picture = element
          .querySelector("[data-testid=video-thumbnail]")
          .getBoundingClientRect();
        return {
          lines: Math.round(box.height / Number.parseFloat(getComputedStyle(name).lineHeight)),
          pictureAtEnd: picture.left >= box.right,
          pictureWidth: Math.round(picture.width),
          duration: element.querySelector("[data-testid=video-duration]")?.textContent ?? "",
        };
      })
      .catch(() => null);
    check(
      "the library lists the clip as a row: its name on one line, its duration, a small picture at the end",
      listed &&
        layout?.lines === 1 &&
        layout.pictureAtEnd &&
        layout.pictureWidth <= 128 &&
        /^\d+:\d\d$/.test(layout.duration),
      JSON.stringify(layout),
    );

    await app.click(`${videoRow} [data-testid=video-menu]`).catch(() => {});
    await app.click("[data-testid=video-edit]", { timeout: 3_000 }).catch(() => {});
    await app.waitForSelector("[data-testid=edit-title]:focus", { timeout: 3_000 }).catch(() => {});
    await app.keyboard.press("Control+a");
    await app.keyboard.type("Smoke clip", { delay: 10 });
    for (const field of ["Smoke Quartet", "1959", "Jazz", "Cool"]) {
      await app.keyboard.press("Tab");
      await app.keyboard.press("Control+a");
      await app.keyboard.type(field, { delay: 10 });
    }
    await app.selectOption("[data-testid=edit-key]", "Eb major").catch(() => {});
    await app.selectOption("[data-testid=edit-other-keys]", "C minor").catch(() => {});
    await app.fill("[data-testid=edit-tags]", "Smoke, jazz, Smoke").catch(() => {});
    await app.focus("[data-testid=edit-tags]").catch(() => {});
    await app.keyboard.press("Enter");
    await app
      .waitForSelector(`${videoRow} >> text=Smoke Quartet`, { timeout: 5_000 })
      .catch(() => {});
    const edited = await fetchVideo(imported.id);
    const name = squash(
      await app
        .locator(`${videoRow} [data-testid=video-name]`)
        .innerText()
        .catch(() => ""),
    );
    check(
      "the row's menu edits the song (title, artist, year, movement, style) and tags, shown as song · artist · year · movement · style",
      edited?.title === "Smoke clip" &&
        edited?.artist === "Smoke Quartet" &&
        edited?.year === 1959 &&
        edited?.movement === "Jazz" &&
        edited?.style === "Cool" &&
        edited?.tags.join(",") === "Smoke,jazz" &&
        name === "Smoke clip · Smoke Quartet · 1959 · Jazz · Cool",
      `"${name}" [${edited?.tags.join(", ")}]`,
    );

    // The key, typed in the same dialog, shows under the name; a click shows the details.
    const keyChip = `${videoRow} [data-testid=video-key]`;
    await app.waitForSelector(keyChip, { timeout: 3_000 }).catch(() => {});
    const chip = squash(
      await app
        .locator(keyChip)
        .innerText()
        .catch(() => ""),
    );
    await app.click(keyChip).catch(() => {});
    const details = await appears("[data-testid=key-details]", 3_000);
    const keyDrawn = await app
      .locator("[data-testid=key-details] [data-testid=key-signature]")
      .evaluateAll((svgs) => svgs.map((svg) => svg.dataset.signature).join(","))
      .catch(() => "");
    const scale = squash(
      await app
        .locator("[data-testid=key-details] [data-testid=key-scale]")
        .first()
        .innerText()
        .catch(() => ""),
    );
    if (details) await COMMANDS.ss("smoke-key");
    await app.keyboard.press("Escape");
    check(
      "the edit dialog notes the key and the keys it passes through; the row shows the key and its accidentals, and a click its signature drawn and its scales",
      edited?.key === "Eb major" &&
        edited?.other_keys.join(",") === "C minor" &&
        /3♭: (Si♭ Mi♭ La♭|B♭ E♭ A♭)/.test(chip) &&
        details &&
        keyDrawn === "-3,-3" &&
        /^(Mi♭ Fa Sol La♭ Si♭ Do Re|E♭ F G A♭ B♭ C D)$/.test(scale),
      `"${chip}", signatures ${keyDrawn}, scale "${scale}"`,
    );

    // Sheet music given through the API opens from the row, in the web view's PDF viewer.
    const { base_url: baseUrl, token } = await apiConfig();
    const attached = await fetch(`${baseUrl}/videos/${imported.id}/sheet-music`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ path: makeTestScore(), source_url: "https://example.org/score" }),
    })
      .then((response) => response.json())
      .catch(() => null);
    // The library reloads its videos on every visit.
    await app.keyboard.press("Control+2");
    await sleep(300);
    await app.keyboard.press("Control+1");
    await app
      .click(`${videoRow} [data-testid=sheet-music-open]`, { timeout: 5_000 })
      .catch(() => {});
    const frame = "[data-testid=sheet-music-dialog] [data-testid=sheet-music-frame]";
    await app.waitForSelector(frame, { timeout: 5_000 }).catch(() => {});
    const served = await app
      .locator(frame)
      .evaluate(async (element) => {
        const response = await fetch(element.src);
        return `${response.status} ${response.headers.get("content-type")}`;
      })
      .catch((error) => String(error));
    await sleep(1_500);
    const frameLoaded = app
      .frames()
      .some((child) => child.url().includes(`/videos/${imported.id}/sheet-music`));
    await COMMANDS.ss("smoke-sheet-music");
    await app.keyboard.press("Escape");
    await app.waitForSelector("[data-slot=dialog-content]", { state: "detached" }).catch(() => {});
    check(
      "sheet music given to a video opens from its row in the PDF viewer, served with the token",
      attached?.has_sheet_music === true && served === "200 application/pdf" && frameLoaded,
      `${served}, frame loaded: ${frameLoaded}`,
    );

    // In the player, the header shows the key and the sheet music opens beside the video.
    await app.click(`${videoRow} [data-testid=video-name] a`).catch(() => {});
    await app.click("[data-testid=sheet-music-toggle]", { timeout: 5_000 }).catch(() => {});
    const pane = await appears("[data-testid=sheet-music-pane] [data-testid=sheet-music-frame]");
    const headerKey = await app
      .locator("[data-testid=player-header] [data-testid=video-key]")
      .getAttribute("data-key")
      .catch(() => null);
    if (pane) {
      // The PDF viewer draws a moment after its frame appears.
      await sleep(1_500);
      await COMMANDS.ss("smoke-sheet-music-pane");
    }
    await app.click("[data-testid=sheet-music-toggle]").catch(() => {});
    const paneClosed = await app
      .waitForSelector("[data-testid=sheet-music-pane]", { state: "detached", timeout: 2_000 })
      .then(() => true)
      .catch(() => false);
    check(
      "the player's header shows the key, and its sheet music opens and closes beside the video",
      pane && paneClosed && headerKey === "Eb major",
      `pane ${pane}, closed ${paneClosed}, key ${headerKey}`,
    );
    await app.keyboard.press("Control+1");
    await app.waitForSelector(videoRow, { timeout: 5_000 }).catch(() => {});

    // A harmonic analysis given through the API shows in the analysis tab, bar by bar.
    const analysed = await fetch(`${baseUrl}/videos/${imported.id}/harmony`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(TEST_HARMONY),
    })
      .then((response) => response.status)
      .catch((error) => String(error));
    await app.keyboard.press("Control+3");
    await app
      .click(`[data-testid=harmony-song][data-video-id="${imported.id}"]`, { timeout: 5_000 })
      .catch(() => {});
    // The tab opens on the view used last time (kept in this origin's storage): the analysis.
    await app
      .click('[data-testid=harmony-tab][data-tab="harmony"]', { timeout: 5_000 })
      .catch(() => {});
    const view = await appears("[data-testid=harmony-view]");
    const harmonyBars = await app.locator("[data-testid=harmony-bar]").count();
    const numerals = await app
      .locator("[data-testid=harmony-chord]")
      .evaluateAll((chords) => chords.map((chord) => chord.textContent).join(" "));
    // A corner of the bar, clear of its chords' buttons to hear them.
    await app
      .click('[data-testid=harmony-bar][data-bar="4"]', { position: { x: 4, y: 4 } })
      .catch(() => {});
    const remarks = await app.locator("[data-testid=harmony-remark]").count();
    if (view) await COMMANDS.ss("smoke-harmony");
    await app.click('[data-testid=harmony-layer][data-layer="numerals"]').catch(() => {});
    const withoutNumerals = await app
      .locator("[data-testid=harmony-chord]")
      .evaluateAll((chords) => chords.map((chord) => chord.textContent).join(" "));
    await app.click('[data-testid=harmony-layer][data-layer="numerals"]').catch(() => {});

    // Hearing the analysis: a section's chords in turn, each lit while it sounds, a chord on its
    // own (its button shows once its bar is selected), and the chords its text names.
    const sectionPlay = "[data-testid=harmony-section-play]";
    await app.click(sectionPlay).catch(() => {});
    const sectionPlaying = await appears(`${sectionPlay}[data-state=playing]`, 20_000);
    const chordLit = await appears("[data-testid=harmony-chord][data-sounding=true]", 3_000);
    await app.click(sectionPlay).catch(() => {});
    const sectionStopped = await appears(`${sectionPlay}[data-state=idle]`, 2_000);
    await app
      .click('[data-testid=harmony-bar][data-bar="2"]', { position: { x: 4, y: 4 } })
      .catch(() => {});
    const chordPlay =
      '[data-testid=harmony-chord][data-symbol="F7/A"] [data-testid=harmony-chord-play]';
    await app.click(chordPlay, { timeout: 3_000 }).catch(() => {});
    const chordPlaying = await appears(`${chordPlay}[data-state=playing]`, 5_000);
    const prosePlays = await app.locator("[data-testid=prose-play]").count();
    const progression = "[data-testid=harmony-section] [data-testid=prose-play]";
    await app
      .locator(progression)
      .first()
      .click()
      .catch(() => {});
    const progressionPlaying = await appears(`${progression}[data-state=playing]`, 5_000);
    if (progressionPlaying) await COMMANDS.ss("smoke-harmony-play");
    await app
      .locator(progression)
      .first()
      .click()
      .catch(() => {});
    check(
      "the analysis plays: a section's chords in turn, each lit while it sounds, a chord on its own, and the chords and progressions its text names",
      sectionPlaying &&
        chordLit &&
        sectionStopped &&
        chordPlaying &&
        prosePlays >= 2 &&
        progressionPlaying,
      `section playing ${sectionPlaying}, a chord lit ${chordLit}, stopped ${sectionStopped}, chord ${chordPlaying}, ${prosePlays} in the text, progression playing ${progressionPlaying}`,
    );

    // The scales tab: the scales of the song's keys with Hanon's fingering, played on the piano.
    const ebScale = '[data-testid=scale][data-key="Eb major"]';
    await app.click('[data-testid=harmony-tab][data-tab="scales"]').catch(() => {});
    const scalesShown = await appears(ebScale);
    const scaleCount = await app.locator("[data-testid=scale]").count();
    const ebRight = await app
      .locator(ebScale)
      .getAttribute("data-right")
      .catch(() => null);
    await app.click(`${ebScale} [data-testid=scale-play]`).catch(() => {});
    const scalePlaying = await appears(
      `${ebScale} [data-testid=scale-play][data-state=playing]`,
      20_000,
    );
    await sleep(1_200);
    const litNote = Number(
      await app
        .locator(`${ebScale} [data-testid=scale-staff]`)
        .getAttribute("data-step")
        .catch(() => "-1"),
    );
    if (scalesShown) await COMMANDS.ss("smoke-scales");
    await app.click(`${ebScale} [data-testid=scale-play]`).catch(() => {});
    const scaleStopped = await appears(
      `${ebScale} [data-testid=scale-play][data-state=idle]`,
      2_000,
    );
    await app.click('[data-testid=harmony-tab][data-tab="harmony"]').catch(() => {});

    await app.keyboard.press("Control+1");
    const rowLink = await appears(`${videoRow} [data-testid=harmony-open]`);
    check(
      "a harmonic analysis given to a video shows in the analysis tab, bar by bar, its layers shown or hidden",
      analysed === 200 &&
        view &&
        harmonyBars === 4 &&
        /E♭.*V65\/V/.test(numerals) &&
        !withoutNumerals.includes("V") &&
        remarks === 4 &&
        rowLink,
      `PUT ${analysed}, ${harmonyBars} bars, chords "${numerals}", without numerals "${withoutNumerals}", ${remarks} remarks, row link ${rowLink}`,
    );
    check(
      "the scales tab shows the scales of the song's keys with Hanon's fingering, and plays one on the piano, lighting its notes",
      scalesShown &&
        scaleCount === 3 &&
        ebRight === "2 1 2 3 4 1 2 3 2 1 4 3 2 1 2" &&
        scalePlaying &&
        litNote >= 2 &&
        scaleStopped,
      `${scaleCount} scales, E♭ major right hand "${ebRight}", playing ${scalePlaying}, note ${litNote} lit, stopped ${scaleStopped}`,
    );

    // The theory tab: a remark of the analysis opens its topic, whose examples play on the
    // piano and which lists the places in the songs where it shows up, each back to its bar.
    await app.keyboard.press("Control+3");
    await app.waitForSelector("[data-testid=harmony-view]", { timeout: 5_000 }).catch(() => {});
    await app
      .click(
        '[data-testid=harmony-remark][data-layer="cadences"] [data-testid=harmony-theory-link]',
        {
          timeout: 5_000,
        },
      )
      .catch(() => {});
    const authentic = '[data-testid=theory-topic][data-topic="cadences.authentic"]';
    const inSong = `${authentic} [data-testid=theory-occurrence][data-video-id="${imported.id}"][data-bar="4"]`;
    const topicShown = await appears(authentic);
    const occurrence = await appears(inSong);
    await app.click(`${authentic} [data-testid=example-play]`).catch(() => {});
    const examplePlaying = await appears(
      `${authentic} [data-testid=example-play][data-state=playing]`,
      20_000,
    );
    await sleep(1_500);
    const exampleStep = Number(
      await app
        .locator(`${authentic} [data-testid=grand-staff]`)
        .first()
        .getAttribute("data-step")
        .catch(() => "-1"),
    );
    if (topicShown) await COMMANDS.ss("smoke-theory");
    await app.click(`${authentic} [data-testid=example-play]`).catch(() => {});
    await app.click(inSong).catch(() => {});
    const barFocused = await appears('[data-testid=harmony-bar][data-bar="4"][aria-pressed=true]');
    await app.keyboard.press("Control+4");
    const theoryOpened = await appears("[data-testid=theory-page] [data-testid=theory-section]");
    check(
      "a remark of the analysis opens its theory topic, which plays its examples on the piano and lists where it shows up in the songs, back to the bar; Ctrl+4 opens the theory",
      topicShown && occurrence && examplePlaying && exampleStep >= 0 && barFocused && theoryOpened,
      `topic ${topicShown}, in the song ${occurrence}, playing ${examplePlaying} (column ${exampleStep} lit), bar focused ${barFocused}, Ctrl+4 ${theoryOpened}`,
    );

    // The glossary: a word of the analysis links to its entry, which lists the places in the
    // songs that use it, each back to its bar; Ctrl+6 opens the tab.
    await app.keyboard.press("Control+3");
    await app.waitForSelector("[data-testid=harmony-view]", { timeout: 5_000 }).catch(() => {});
    await app
      .click('[data-testid=harmony-view] [data-testid=glossary-link][data-term="vamp"]', {
        timeout: 5_000,
      })
      .catch(() => {});
    const entry = '[data-testid=glossary-entry][data-term="vamp"][data-current=true]';
    const entryShown = await appears(entry);
    const mention = `${entry} [data-testid=glossary-mention][data-video-id="${imported.id}"][data-bar="1"]`;
    const mentioned = await appears(mention);
    if (entryShown) await COMMANDS.ss("smoke-glossary");
    await app.click(mention).catch(() => {});
    const backToBar = await appears('[data-testid=harmony-bar][data-bar="1"][aria-pressed=true]');
    await app.keyboard.press("Control+6");
    const glossaryOpened = await appears(
      "[data-testid=glossary-page] [data-testid=glossary-entry]",
    );
    check(
      "a word of the analysis links to its glossary entry, which lists where the songs use it, back to the bar; Ctrl+6 opens the glossary",
      entryShown && mentioned && backToBar && glossaryOpened,
      `entry ${entryShown}, mention ${mentioned}, back to the bar ${backToBar}, Ctrl+6 ${glossaryOpened}`,
    );

    // The history tab: Ctrl+7 opens the initial index with the chronological timeline (portraits
    // and the edited clip at 1959), the sidebar collapses and reopens, and clicking Jazz opens
    // its context, songs and musician biographies with portraits.
    await app.keyboard.press("Control+7");
    const historyIndex = await appears("[data-testid=history-page] [data-testid=history-index]");
    const timelineSong = await appears(
      `[data-testid=history-timeline] [data-testid=timeline-song][data-video-id="${imported.id}"][data-year="1959"]`,
    );
    const timelinePortraits = await app
      .waitForFunction(
        () => {
          const images = [
            ...document.querySelectorAll(
              "[data-testid=history-timeline] img[data-testid=musician-portrait]",
            ),
          ];
          return images.length >= 11 && images.every((img) => img.complete && img.naturalWidth > 0)
            ? images.length
            : null;
        },
        null,
        { timeout: 10_000 },
      )
      .then(
        (handle) => handle.jsonValue(),
        () => 0,
      );
    if (historyIndex) await COMMANDS.ss("smoke-history-index");
    await app.click("[data-testid=history-page] [data-testid=sidebar-toggle]").catch(() => {});
    const sidebarClosed = await appears(
      "[data-testid=history-page] [data-testid=sidebar][data-open=false]",
    );
    await app.click("[data-testid=history-page] [data-testid=sidebar-toggle]").catch(() => {});
    const sidebarReopened = await appears(
      "[data-testid=history-page] [data-testid=sidebar][data-open=true]",
    );
    await app
      .click('[data-testid=history-period-link][data-period="jazz"]', { timeout: 5_000 })
      .catch(() => {});
    const jazzShown = await appears('[data-testid=history-period][data-period="jazz"]');
    const jazzSong = await appears(
      `[data-testid=history-context] [data-testid=history-song][data-video-id="${imported.id}"]`,
    );
    const monkBio = await appears(
      '[data-testid=history-musician][data-musician="thelonious-monk"]',
    );
    if (jazzShown) await COMMANDS.ss("smoke-history");
    check(
      "Ctrl+7 opens the history index with the timeline (portraits and dated songs), collapsible sidebar, and period/biography views",
      historyIndex &&
        timelineSong &&
        timelinePortraits >= 11 &&
        sidebarClosed &&
        sidebarReopened &&
        jazzShown &&
        jazzSong &&
        monkBio,
      `index ${historyIndex}, timeline song ${timelineSong}, ${timelinePortraits} portraits, sidebar toggle ${sidebarClosed}/${sidebarReopened}, jazz ${jazzShown}, song listed ${jazzSong}, monk bio ${monkBio}`,
    );

    // The exams tab: five questions on the basics, the glossary, history and the analysed song,
    // answered with keys.
    await app.keyboard.press("Control+5");
    const examPage = await appears("[data-testid=exam-page]");
    await app.click("[data-testid=exam-areas-none]").catch(() => {});
    await app.click('[data-testid=exam-area][data-area="basics"]').catch(() => {});
    await app
      .click('[data-testid=exam-area][data-area="songs"]', { timeout: 5_000 })
      .catch(() => {});
    await app.click('[data-testid=exam-area][data-area="glossary"]').catch(() => {});
    await app.click('[data-testid=exam-area][data-area="history"]').catch(() => {});
    await app.click('[data-testid=exam-count][data-count="5"]').catch(() => {});
    await app
      .locator("[data-testid=exam-ear]")
      .uncheck()
      .catch(() => {});
    await app.click("[data-testid=exam-start]").catch(() => {});
    const asked = [];
    let shownRight = 0;
    for (let question = 0; question < 5; question++) {
      const shown = `[data-testid=exam-question][data-index="${question}"]`;
      if (!(await appears(`${shown}[data-answered=false]`, 3_000))) break;
      asked.push(await app.locator(shown).getAttribute("data-area"));
      await app.keyboard.press("1");
      await appears(`${shown}[data-answered=true]`, 2_000);
      shownRight += await app.locator("[data-testid=exam-option][data-result=right]").count();
      if (question === 0) await COMMANDS.ss("smoke-exam");
      await app.keyboard.press("Enter");
    }
    const results = await appears("[data-testid=exam-results]");
    const total = await app
      .locator("[data-testid=exam-results]")
      .getAttribute("data-total")
      .catch(() => null);
    const correct = await app
      .locator("[data-testid=exam-results]")
      .getAttribute("data-correct")
      .catch(() => null);
    const reviewedRight = await app.locator("[data-testid=exam-review][data-correct=true]").count();
    if (results) await COMMANDS.ss("smoke-exam-results");
    await app.click("[data-testid=exam-new]").catch(() => {});
    const history = await appears("[data-testid=exam-history]");
    check(
      "Ctrl+5 opens the exams: five questions on the basics, the glossary, history and the analysed song, answered with 1 and Enter, end with the score, the review and the history",
      examPage &&
        asked.length === 5 &&
        shownRight === 5 &&
        asked.includes("basics") &&
        asked.includes("glossary") &&
        asked.includes("history") &&
        asked.includes("songs") &&
        results &&
        total === "5" &&
        String(reviewedRight) === correct &&
        history,
      `asked ${asked.join(" ")}, ${shownRight} answers marked, score ${correct}/${total}, ${reviewedRight} right in the review, history ${history}`,
    );
    await app.keyboard.press("Control+1");
    await app.waitForSelector(videoRow, { timeout: 5_000 }).catch(() => {});

    await app.waitForSelector("[data-slot=dialog-content]", { state: "detached" }).catch(() => {});
    await app.keyboard.press("/");
    const searching = await appears("[data-testid=library-search]:focus", 2_000);
    await app.keyboard.type("zzz", { delay: 10 });
    await sleep(200);
    const hidden = await app.locator(videoRow).count();
    await app.keyboard.press("Escape");
    await app.keyboard.type("JAZZ smo", { delay: 10 });
    await sleep(200);
    const found = await app.locator(videoRow).count();
    await app.keyboard.press("Escape");
    await app.keyboard.press("Escape");
    check(
      '"/" searches the library by title and tags',
      searching && hidden === 0 && found === 1,
      `"zzz": ${hidden} rows, "JAZZ smo": ${found}`,
    );

    await app.keyboard.press("Control+d");
    const dialog = await appears("[data-testid=download-url]:focus", 3_000);
    await app.keyboard.type("https://vimeo.com/123", { delay: 5 });
    const refused = await app.locator("[data-testid=download-start]").isDisabled();
    // A link from a YouTube mix (its playlist is ignored) is accepted, uv missing or not.
    await app.fill(
      "[data-testid=download-url]",
      "https://www.youtube.com/watch?v=0ogjSvqtryo&list=RD0ogjSvqtryo&start_radio=1",
    );
    await sleep(100);
    const accepted = await app.locator("[data-testid=download-start]").isEnabled();
    const toolsWaiting = await app.locator("[data-testid=download-waiting]").count();
    await app.keyboard.press("Escape");
    await app.waitForSelector("[data-slot=dialog-content]", { state: "detached" }).catch(() => {});
    check(
      "Ctrl+D takes a YouTube link, even from a mix, and refuses others",
      dialog && refused && accepted && toolsWaiting === 0,
      `vimeo refused: ${refused}, YouTube accepted: ${accepted}${toolsWaiting ? ", waiting for tools" : ""}`,
    );

    await app.click(`${videoRow} [data-testid=video-menu]`).catch(() => {});
    await app.click("[data-testid=video-delete]", { timeout: 3_000 }).catch(() => {});
    await app.click("[data-testid=delete-confirm]", { timeout: 3_000 }).catch(() => {});
    await app.waitForSelector(videoRow, { state: "detached", timeout: 5_000 }).catch(() => {});
    const system = await apiJson("/system");
    const folder = path.join(system.library_path, "media", imported.id);
    const left = await apiJson("/videos");
    check(
      "deleting the video removes it and its files",
      left?.length === 0 && !fs.existsSync(folder),
      `${left?.length} videos, folder ${fs.existsSync(folder) ? "still there" : "gone"}`,
    );
    await COMMANDS.ss("smoke-7-library");
  }

  // The external tools: the palette opens their dialog; while developing they come from the
  // repository's .tools, which the core leaves alone (it installs nothing).
  const tools = await apiJson("/tools");
  const states = (tools?.tools ?? []).map((tool) => `${tool.name}: ${tool.state}`);
  await app.keyboard.press("Control+k");
  await app.waitForSelector("[data-slot=command-input]", { timeout: 3_000 }).catch(() => {});
  await app.click('[data-value="tools.show"]', { timeout: 3_000 }).catch(() => {});
  const listed = await appears("[data-testid=tool-deno]", 3_000);
  await app.keyboard.press("Escape");
  await app.waitForSelector("[data-slot=dialog-content]", { state: "detached" }).catch(() => {});
  check(
    "the tools dialog lists ffmpeg, yt-dlp, Deno and uv, left alone while developing",
    listed &&
      tools?.managed === true &&
      // uv is installed only when the engine is: missing is fine.
      tools.tools.every(
        (tool) => tool.state === "external" || (tool.name === "uv" && tool.state === "missing"),
      ),
    states.join(", "),
  );

  // About dialog, offline bilingual user guide (F1 / button), and daily rotating log file.
  await app.click("[data-testid=app-name]").catch(() => {});
  const aboutShown = await appears("[data-testid=about-dialog]", 3_000);
  const noticesCount = aboutShown
    ? await app.locator("[data-testid=about-notices] > li").count()
    : 0;
  if (aboutShown) await COMMANDS.ss("smoke-about");
  await app.click("[data-testid=about-guide]").catch(() => {});
  const guideShown = await appears("[data-testid=guide-dialog]", 3_000);
  if (guideShown) await COMMANDS.ss("smoke-guide");
  await app.keyboard.press("Escape");
  await app.waitForSelector("[data-slot=dialog-content]", { state: "detached" }).catch(() => {});
  const logsDir = path.join(OUT_DIR, "logs");
  const logFiles = fs.existsSync(logsDir)
    ? fs.readdirSync(logsDir).filter((f) => f.startsWith("segno.") && f.endsWith(".log"))
    : [];
  check(
    "clicking Segno opens About & third-party notices, opens the offline bilingual user guide, and rotating logs are written locally",
    aboutShown && noticesCount >= 7 && guideShown && logFiles.length >= 1,
    `about ${aboutShown} (${noticesCount} notices), guide ${guideShown}, logs ${logFiles.join(", ") || "none"}`,
  );
  // Transcription: the engine draws a falling-notes clip of known notes, "Transcribe" in the
  // player reads them, the piano roll shows them and the MIDI file is served. Skipped
  // without the engine (`uv sync --all-groups` in engine/).
  const engine = (await apiJson("/system"))?.engine_version;
  if (engine) {
    const truth = JSON.parse(fs.readFileSync(makeNotesClip().replace(/\.mp4$/, ".json"), "utf8"));
    const clip = await COMMANDS.import("notes-clip", { quiet: true });
    await app.click("[data-testid=transcribe]", { timeout: 15_000 }).catch(() => {});
    // The roll is shown or hidden as it was last time, kept in this origin's storage: show it.
    await appears("[data-testid=export-midi]", 60_000);
    if (!(await appears("[data-testid=piano-roll]", 2_000))) {
      await app.click("[data-testid=piano-roll-toggle]").catch(() => {});
    }
    const shown = await appears("[data-testid=piano-roll]", 10_000);
    const count = shown
      ? Number(await app.getAttribute("[data-testid=piano-roll]", "data-notes"))
      : 0;
    await COMMANDS.ss("smoke-8-piano-roll");
    check(
      '"Transcribe" reads a falling-notes clip into the piano roll',
      count === truth.length,
      `${count} of ${truth.length} notes, engine ${engine}`,
    );
    const midi = clip ? await COMMANDS.get(`/videos/${clip.id}/notes/midi`, { quiet: true }) : 0;
    check("the notes download as a MIDI file", midi === 200, `HTTP ${midi}`);

    // The note editor: "E" edits; Ctrl+A selects every note, Delete removes them and Ctrl+Z
    // brings them back; a double click on the empty top row adds one; Shift+↑ moves them all
    // up a semitone and Ctrl+S saves them as revision 2, the user's.
    const roll = "[data-testid=piano-roll]";
    const reaches = (name, value) =>
      app
        .waitForFunction(
          ([selector, attribute, wanted]) =>
            document.querySelector(selector)?.getAttribute(attribute) === wanted,
          [roll, name, String(value)],
          { timeout: 3_000 },
        )
        .then(
          () => true,
          () => false,
        );
    await app.keyboard.press("e");
    const editing =
      (await appears("[data-testid=note-editor-bar]", 3_000)) &&
      (await reaches("data-editing", true));
    await app.keyboard.press("Control+a");
    const selected = await reaches("data-selected", count);
    await app.keyboard.press("Delete");
    const deleted = await reaches("data-notes", 0);
    await app.keyboard.press("Control+z");
    const undone = await reaches("data-notes", count);
    check(
      '"E" edits the notes: Ctrl+A selects them, Delete deletes them and Ctrl+Z undoes it',
      editing && selected && deleted && undone,
      `editing ${editing}, selected ${selected}, deleted ${deleted}, undone ${undone}`,
    );
    await app.dblclick(roll, { position: { x: 80, y: 3 } });
    const added = await reaches("data-notes", count + 1);
    await app.keyboard.press("Control+a");
    await app.keyboard.press("Shift+ArrowUp");
    await app.keyboard.press("Control+s");
    const saved = clip
      ? await app
          .waitForFunction(
            async ([id, base, token]) => {
              const response = await fetch(`${base}/videos/${id}/notes`, {
                headers: { Authorization: `Bearer ${token}` },
              });
              const notes = await response.json();
              return notes.revision?.number === 2 ? notes : null;
            },
            [clip.id, (await apiConfig()).base_url, (await apiConfig()).token],
            { timeout: 5_000, polling: 250 },
          )
          .then(
            (handle) => handle.jsonValue(),
            () => null,
          )
      : null;
    const raised = (saved?.notes ?? []).filter((note) => note.sources.includes("user")).length;
    await COMMANDS.ss("smoke-9-note-editor");
    check(
      "a double click adds a note, and Ctrl+S saves the edits as revision 2",
      added && saved?.revision.author === "user" && raised === count + 1,
      `added ${added}, revision ${saved?.revision.number} by ${saved?.revision.author}, ` +
        `${raised} of ${count + 1} notes edited`,
    );
    await app.keyboard.press("e");

    // The piano: "I" loads the samples and plays the notes (as edited) with the video.
    await app.keyboard.press("i");
    const loaded = await app
      .waitForFunction(
        () => document.querySelector("[data-testid=mixer]")?.getAttribute("data-piano") === "ready",
        null,
        { timeout: 15_000 },
      )
      .then(
        () => true,
        () => false,
      );
    await app.keyboard.press("Home");
    await app.keyboard.press("Space");
    await sleep(2_000);
    const until = await app.evaluate(
      () => document.querySelector("[data-testid=player-video]")?.currentTime ?? 0,
    );
    await app.keyboard.press("Space");
    const played = Number(
      (await app.getAttribute("[data-testid=player-video]", "data-piano-notes")) ?? 0,
    );
    const starting = (saved?.notes ?? []).filter((note) => note.onset < until).length;
    check(
      '"I" plays the notes on a sampled piano in time with the video',
      loaded && played >= starting && played <= starting + 4,
      `samples ${loaded ? "loaded" : "missing"}, ${played} notes played in ` +
        `${until.toFixed(2)} s, ${starting} start then`,
    );
    await app.keyboard.press("i");
  } else {
    log("SKIP  transcription: no analysis engine (uv sync --all-groups in engine/)");
  }

  check(
    "no console errors, warnings or failed requests",
    problems.length === 0,
    problems.join(" | "),
  );
  const passed = results.every(Boolean);
  log(passed ? "SMOKE PASSED" : "SMOKE FAILED");
  return passed;
}

const COMMANDS = {
  async launch(mode) {
    await launch(mode || "dev");
  },
  async ss(name) {
    const file = path.join(SHOT_DIR, `${name || `shot-${Date.now()}`}.png`);
    await need().screenshot({ path: file });
    log(`screenshot: ${file}`);
  },
  async press(key) {
    await need().keyboard.press(key);
    log(`pressed ${key}`);
  },
  async type(text) {
    await need().keyboard.type(text, { delay: 20 });
    log(`typed ${JSON.stringify(text)}`);
  },
  async click(selector) {
    const result = await need().evaluate((s) => {
      const element = document.querySelector(s);
      if (!(element instanceof HTMLElement)) return "NOT_FOUND";
      element.click();
      return "OK";
    }, selector);
    log(`click ${selector} -> ${result}`);
  },
  async "click-text"(text) {
    const result = await need().evaluate((t) => {
      const candidates = [
        ...document.querySelectorAll("button, a, [role=button], [role=option], [cmdk-item]"),
      ];
      const element =
        candidates.find((e) => e.textContent?.trim() === t) ??
        candidates.find((e) => e.textContent?.includes(t));
      if (!(element instanceof HTMLElement)) return "NOT_FOUND";
      element.click();
      return `OK (${element.tagName.toLowerCase()})`;
    }, text);
    log(`click-text ${JSON.stringify(text)} -> ${result}`);
  },
  /** Moves the mouse over an element, at fractions of its width and height (default: centre). */
  async move(args) {
    const [selector, fx = "0.5", fy = "0.5"] = args.split(" ");
    const box = await need().locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not visible`);
    await need().mouse.move(box.x + box.width * Number(fx), box.y + box.height * Number(fy));
    log(`mouse over ${selector} at ${fx}, ${fy}`);
  },
  /** A real mouse click on an element (it moves the focus, unlike `click`). */
  async "click-at"(args) {
    const [selector, fx = "0.5", fy = "0.5"] = args.split(" ");
    const box = await need().locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not visible`);
    await need().mouse.click(box.x + box.width * Number(fx), box.y + box.height * Number(fy));
    log(`mouse click on ${selector} at ${fx}, ${fy}`);
  },
  /** A real double-click on an element, at fractions of its size. */
  async "dblclick-at"(args) {
    const [selector, fx = "0.5", fy = "0.5"] = args.split(" ");
    const box = await need().locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not visible`);
    await need().mouse.dblclick(box.x + box.width * Number(fx), box.y + box.height * Number(fy));
    log(`double-click on ${selector} at ${fx}, ${fy}`);
  },
  /**
   * Drags across an element from one fraction of its width to another, at half its height,
   * optionally holding Shift or Alt: `drag [data-testid=timeline-detail] 0.2 0.4 Shift`.
   */
  async drag(args) {
    const [selector, from = "0.3", to = "0.6", modifier] = args.split(" ");
    const app = need();
    const box = await app.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not visible`);
    // A point is a fraction of the width (at mid height), or "fx,fy" fractions of both.
    const point = (text) => {
      const [fx, fy = "0.5"] = text.split(",");
      return [box.x + box.width * Number(fx), box.y + box.height * Number(fy)];
    };
    if (modifier) await app.keyboard.down(modifier);
    await app.mouse.move(...point(from));
    await app.mouse.down();
    await app.mouse.move(...point(to), { steps: 12 });
    await app.mouse.up();
    if (modifier) await app.keyboard.up(modifier);
    log(`dragged ${selector} from ${from} to ${to}${modifier ? ` with ${modifier}` : ""}`);
  },
  async wait(selector) {
    await need().waitForSelector(selector, { timeout: 10_000 });
    log(`found ${selector}`);
  },
  async text(selector) {
    const content = await need().evaluate(
      (s) => (s ? document.querySelector(s) : document.body)?.innerText ?? "(not found)",
      selector || null,
    );
    log(squash(content));
  },
  async eval(expression) {
    log(JSON.stringify(await need().evaluate(expression)));
  },
  async goto(route) {
    await need().evaluate((hash) => {
      window.location.hash = hash;
    }, route.replace(/^#/, "") || "/");
    await sleep(300);
    log(`at ${need().url()}`);
  },
  async api() {
    log(JSON.stringify(await apiConfig()));
  },
  /** Imports a file (or `test-clip`, generated with ffmpeg) and opens it in the player. */
  async import(filePath, options = {}) {
    const file =
      filePath === "test-clip"
        ? makeTestClip()
        : filePath === "notes-clip"
          ? makeNotesClip()
          : path.resolve(ROOT, filePath);
    const { base_url: baseUrl, token } = await apiConfig();
    const response = await fetch(`${baseUrl}/videos/import`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ path: file }),
    });
    const body = await response.json().catch(() => null);
    if (!options.quiet) log(`HTTP ${response.status} ${JSON.stringify(body)}`);
    if (!response.ok) return null;
    await need().evaluate((id) => {
      window.location.hash = `/videos/${id}`;
    }, body.id);
    return body;
  },
  async get(apiPath, options = {}) {
    const { base_url: baseUrl, token } = await apiConfig();
    const response = await fetch(`${baseUrl}${apiPath || "/system"}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.text();
    if (!options.quiet) log(`HTTP ${response.status} ${body}`);
    return response.status;
  },
  console() {
    log(problems.length ? problems.join("\n") : "no console errors, warnings or failed requests");
  },
  async sleep(ms) {
    await sleep(Number(ms) || 1_000);
  },
  async smoke() {
    await smoke();
  },
  /**
   * Navigation timings of the open video, after waiting for its preparation. `bench now`: of
   * whatever the player has loaded, without waiting. `bench original`: of the original file.
   */
  async bench(mode) {
    const id = openVideoId(need());
    if (!id) throw new Error("open a video first (e.g. import test-clip)");
    const video = mode === "now" ? await fetchVideo(id) : await waitForPreparation(id, 15 * 60_000);
    if (mode === "original") {
      log(JSON.stringify(await benchOriginal(need(), id, video?.fps ?? 30)));
      return;
    }
    if (mode !== "now" && video?.seek_proxy) {
      await need().waitForFunction(
        () =>
          document
            .querySelector("[data-testid=player-video]")
            ?.currentSrc.includes("copy=seek-proxy") === true,
        null,
        { timeout: 10_000 },
      );
    }
    await need().waitForFunction(
      () => (document.querySelector("[data-testid=player-video]")?.readyState ?? 0) >= 4,
    );
    log(JSON.stringify(await bench(need(), video?.fps ?? 30)));
  },
  cleanup() {
    cleanupLeftovers();
  },
  help() {
    log(`commands: ${Object.keys(COMMANDS).join(", ")}, quit`);
  },
};

async function repl() {
  const interactive = Boolean(process.stdin.isTTY);
  const lines = readline.createInterface({ input: process.stdin, terminal: interactive });
  const prompt = () => {
    if (interactive) process.stdout.write("segno> ");
  };
  log('Segno driver: "help" lists the commands, "launch" starts the app, "quit" stops it.');
  prompt();
  for await (const line of lines) {
    const [command, ...rest] = line.trim().split(/\s+/);
    if (command === "quit") break;
    if (command) {
      if (!interactive) log(`segno> ${line.trim()}`);
      const handler = COMMANDS[command];
      if (!handler) {
        log(`unknown command "${command}" (try "help")`);
      } else {
        try {
          await handler(rest.join(" "));
        } catch (error) {
          log(`ERROR: ${error.message}`);
        }
      }
    }
    prompt();
  }
  lines.close();
  await quit(); // "quit" or end of input: never leave the app running
}

process.on("SIGINT", () => {
  quit().finally(() => process.exit(130));
});

const [flag, argument] = process.argv.slice(2);
if (flag === "--smoke") {
  let passed = false;
  try {
    await launch(argument ?? "dev");
    passed = await smoke();
  } catch (error) {
    log(`ERROR: ${error.message}`);
  } finally {
    await quit();
  }
  process.exit(passed ? 0 : 1);
} else if (flag === "--cleanup") {
  cleanupLeftovers();
} else if (flag === undefined) {
  await repl();
  process.exit(0);
} else {
  log("usage: driver.mjs [--smoke [dev|prod] | --cleanup]");
  process.exit(2);
}
