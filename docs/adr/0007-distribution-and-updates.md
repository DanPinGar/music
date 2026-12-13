# 0007. Proprietary distribution, unsigned installers, updates and local diagnostics

- Status: accepted
- Date: 2026-12-13

## Context

Segno is ready to leave development machines and be installed on Windows, macOS and Linux. Three
distribution decisions shape packaging, CI and the desktop shell:

1. **Software licence.** The repository had no licence chosen yet, while keeping every third-party
   dependency and asset strictly permissive (PLAN §7).
2. **Code signing and updates.** Paid Authenticode (Windows) and Apple Developer (macOS)
   certificates add yearly cost and hardware/cloud-HSM ceremony. Tauri 2 also has a separate,
   free **minisign** cryptographic signature for in-app updates, whose public endpoint is not yet
   chosen and must remain decoupled from a private source repository.
3. **Crash reports and diagnostics.** Desktop apps fail on users' machines in ways tests never
   see, yet sending automatic telemetry or stack traces to a hosted third-party service (such as
   Sentry) conflicts with Segno's local-first privacy posture.

## Decision

- **Proprietary licence with automated third-party audit.** Segno itself is proprietary (all rights
  reserved; root `LICENSE`). Every shipped Rust crate, UI runtime package, Python engine package
  and bundled asset remains strictly permissive (MIT, Apache-2.0, BSD, ISC, MPL-2.0, OFL-1.1,
  CC BY 3.0, Public Domain; LGPL only for external separate `ffmpeg` binaries). CI enforces this
  on every build via `scripts/check-licenses.mjs` (`pnpm check:licenses`) and `cargo-deny`
  (`deny.toml`). Mandatory third-party credits are shown in the in-app **About Segno & licences**
  dialog.
- **Unsigned OS installers plus free minisign updater signatures.** Release builds do not require
  Windows Authenticode or Apple Developer certificates. Instead:
  - `.github/workflows/release.yml` builds Windows (`.exe` NSIS), macOS Apple Silicon and Intel
    (`.dmg` / `.app`) and Linux (`.AppImage` / `.deb`) installers, publishes `SHA256SUMS.txt`,
    and creates a draft GitHub Release for manual review.
  - When `TAURI_SIGNING_PRIVATE_KEY` is configured as a repository secret, Tauri signs the updater
    bundles with minisign and the workflow generates `latest.json` via `scripts/make-latest-json.mjs`.
  - The bilingual user guide (`docs/guide/es/` and `docs/guide/en/`) explains how to open unsigned
    installers through Windows SmartScreen and macOS Gatekeeper.
- **Configurable updater endpoint.** The desktop shell integrates `tauri-plugin-updater` and
  `tauri-plugin-process`, reading its manifest endpoint and minisign public key from build-time
  configuration (`SEGNO_UPDATER_ENDPOINT` and `SEGNO_UPDATER_PUBKEY`, set when the release channel
  is chosen — for example a public releases mirror or static bucket even if the source repository
  is private). When unconfigured, or when `SEGNO_NO_UPDATES=1` is set (as in automated smoke
  tests), the updater makes zero network requests. Windows NSIS and Linux AppImage support
  in-place updates; unsigned macOS builds notify the user and link to the `.dmg` download. When an
  update ships a newer engine bundle, the core detects the changed fingerprint and reinstalls the
  Python engine automatically (ADR 0004).
- **100 % local, offline diagnostics (zero telemetry).**
  - The desktop shell writes daily rotating logs (`tracing-appender`, 7 days max) and sanitized
    panic dumps (`crash-*.log`) to `<app_data_dir>/logs/`.
  - A React `ErrorBoundary` catches unexpected UI errors and offers Reload, Export diagnostics,
    and Report an issue.
  - The `export_diagnostics` command builds a local ZIP containing only `system-info.json`
    (version, OS/arch, SQLite schema version, tool and engine versions) and recent logs scrubbed of
    user profile paths (`<USER>`), loopback API tokens (`<REDACTED>`) and video URLs
    (`<URL_REDACTED>`). It never reads `library.db`, media files, song titles, comments or
    analyses.
  - "Report an issue" opens a pre-filled GitHub issue draft (version and OS only) via an
    allowlisted URL opener so the user reviews everything before submitting.

## Consequences

- Zero ongoing certificate or third-party telemetry costs, and strict privacy by construction.
- Windows and macOS users see a one-time SmartScreen or Gatekeeper prompt on first install until
  OS code signing is optionally added later.
- Switching on automatic updates later requires only generating a free minisign keypair, choosing
  the public URL serving `latest.json`, and setting the repository variables/secrets used by
  `release.yml` — no application rewrite.
