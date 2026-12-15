//! Installing the analysis engine on a computer that has only the app.
//!
//! The app ships the engine as a bundle: its wheel and `requirements.txt`, every dependency
//! pinned with the hashes of its files (exported from `engine/uv.lock`). uv makes an
//! environment in the engine's folder with a Python it downloads there, and installs the bundle
//! into it; nothing goes into the user's own Python or uv folders. Then the engine installs its
//! audio model (`segno-engine model install`, ADR 0005).
//!
//! ```text
//! engine/
//! ├─ venvs/<hash>/ the active versioned environment, with `segno-engine`
//! ├─ python/       the Python uv downloaded for it
//! ├─ models/       the audio model, kept from one install to the next
//! └─ engine.json   which bundle and environment are installed
//! ```

use std::collections::VecDeque;
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::process::KillTreeGuard;
use crate::program::{EngineProgram, command, venv_program_in};

/// The Python the environment gets (the engine's `requires-python` is `>=3.13`).
const PYTHON: &str = "3.13";
/// The requirements file in a bundle.
const REQUIREMENTS: &str = "requirements.txt";
/// What tells which bundle is installed.
const RECORD: &str = "engine.json";
/// Subfolder holding fingerprint-keyed virtual environments so upgrades stay non-destructive.
const VENVS_DIR: &str = "venvs";
/// Number of hex characters from the bundle SHA-256 used to name its venv directory.
const FINGERPRINT_PREFIX_LEN: usize = 16;
/// Lines of uv's output kept to explain a failure.
const TAIL: usize = 12;

/// The engine as the app ships it: a folder with its wheel and pinned requirements.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineBundle {
    pub wheel: PathBuf,
    pub requirements: PathBuf,
    /// The engine's version, from the wheel's name.
    pub version: String,
}

impl EngineBundle {
    /// The bundle in `dir`, if it has one wheel of the engine and its requirements.
    pub fn find(dir: &Path) -> Option<Self> {
        let requirements = dir.join(REQUIREMENTS);
        if !requirements.is_file() {
            return None;
        }
        let mut wheels = std::fs::read_dir(dir)
            .ok()?
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("segno_engine-") && name.ends_with(".whl"))
            });
        let wheel = wheels.next()?;
        if wheels.next().is_some() {
            return None;
        }
        let version = wheel_version(&wheel)?;
        Some(Self {
            wheel,
            requirements,
            version,
        })
    }

    /// The SHA-256 of the wheel and the requirements together: when it changes (the app was
    /// updated), the engine is installed again.
    pub fn fingerprint(&self) -> std::io::Result<String> {
        let mut hasher = Sha256::new();
        hasher.update(std::fs::read(&self.wheel)?);
        hasher.update(std::fs::read(&self.requirements)?);
        Ok(hasher
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect())
    }
}

/// `0.1.0` from `segno_engine-0.1.0-py3-none-any.whl`.
fn wheel_version(wheel: &Path) -> Option<String> {
    let name = wheel.file_name()?.to_str()?;
    let version = name.strip_prefix("segno_engine-")?.split('-').next()?;
    (!version.is_empty()).then(|| version.to_owned())
}

/// What `engine.json` records.
#[derive(Debug, Serialize, Deserialize)]
struct Record {
    fingerprint: String,
    version: String,
    /// Relative path inside `root` of the active environment (e.g. `venvs/<prefix>`).
    /// Absent in legacy installs that used `.venv`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    venv: Option<String>,
}

/// Resolves the `segno-engine` executable recorded by `root/engine.json`, if present and valid.
pub(crate) fn recorded_program(root: &Path) -> Option<PathBuf> {
    let record = read_record(root)?;
    let venv_dir = record_venv_dir(root, &record)?;
    Some(venv_program_in(&venv_dir))
}

fn read_record(root: &Path) -> Option<Record> {
    let text = std::fs::read_to_string(root.join(RECORD)).ok()?;
    serde_json::from_str::<Record>(&text).ok()
}

fn record_venv_dir(root: &Path, record: &Record) -> Option<PathBuf> {
    match record.venv.as_deref() {
        Some(rel) => safe_relative_subpath(Path::new(rel)).map(|clean| root.join(clean)),
        None => Some(root.join(".venv")),
    }
}

fn safe_relative_subpath(path: &Path) -> Option<PathBuf> {
    let mut clean = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::Normal(part) => clean.push(part),
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    (!clean.as_os_str().is_empty()).then_some(clean)
}

/// A step of an install, for the progress shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallStage {
    /// Downloading Python and making the environment.
    Python,
    /// Downloading and installing the engine's packages.
    Packages,
    /// Running the engine once.
    Checking,
    /// Downloading the audio model.
    Model,
}

impl InstallStage {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Python => "python",
            Self::Packages => "packages",
            Self::Checking => "checking",
            Self::Model => "model",
        }
    }
}

/// Installs a bundle into the engine's folder with uv.
#[derive(Debug, Clone)]
pub struct EngineInstall {
    /// The engine's folder (`<tools>/engine`).
    pub root: PathBuf,
    pub bundle: EngineBundle,
}

impl EngineInstall {
    /// Whether some bundle was installed here, this one or an older one.
    pub fn was_installed(&self) -> bool {
        self.root.join(RECORD).is_file()
    }

    /// Whether this bundle is the one installed (an older one counts as not installed).
    pub fn is_installed(&self) -> bool {
        let Some(record) = read_record(&self.root) else {
            return false;
        };
        let Some(venv_dir) = record_venv_dir(&self.root, &record) else {
            return false;
        };
        venv_program_in(&venv_dir).is_file()
            && self.bundle.fingerprint().ok().as_deref() == Some(record.fingerprint.as_str())
    }

    /// Installs the bundle into a fingerprint-keyed environment with `uv`, reporting each stage,
    /// and atomically switches `engine.json` only after `Checking` and `Model` succeed. Leaves an
    /// existing installation intact if any step fails.
    pub async fn install(
        &self,
        uv: &Path,
        stage: &(dyn Fn(InstallStage) + Send + Sync),
    ) -> Result<EngineProgram, String> {
        let root = &self.root;
        let fail = |what: &str, err: std::io::Error| format!("{what}: {err}");
        let fingerprint = self
            .bundle
            .fingerprint()
            .map_err(|err| fail("reading the bundle", err))?;
        let prefix = &fingerprint[..FINGERPRINT_PREFIX_LEN.min(fingerprint.len())];
        let venv_rel = format!("{VENVS_DIR}/{prefix}");
        let venv = root.join(&venv_rel);
        let active_venv = read_record(root).and_then(|record| record_venv_dir(root, &record));

        tokio::fs::create_dir_all(root.join(VENVS_DIR))
            .await
            .map_err(|err| fail("making the engine's folder", err))?;

        // Always remove `cache/` when leaving `install` (on success, error, or cancellation).
        let _cache_guard = DirCleanupGuard::new(root.join("cache"));

        // Clear only this target fingerprint venv if an interrupted run left it behind;
        // existing active environments stay untouched until the atomic switch succeeds.
        remove_dir(&venv)
            .await
            .map_err(|err| fail("clearing the target engine environment", err))?;

        let outcome: Result<EngineProgram, String> = async {
            stage(InstallStage::Python);
            self.uv(
                uv,
                &[
                    "venv".as_ref(),
                    venv.as_os_str(),
                    "--python".as_ref(),
                    PYTHON.as_ref(),
                ],
            )
            .await?;

            stage(InstallStage::Packages);
            self.uv(
                uv,
                &pip(
                    &venv,
                    &[
                        "--require-hashes".as_ref(),
                        "--no-deps".as_ref(),
                        "-r".as_ref(),
                        self.bundle.requirements.as_os_str(),
                    ],
                ),
            )
            .await?;
            self.uv(
                uv,
                &pip(
                    &venv,
                    &["--no-deps".as_ref(), self.bundle.wheel.as_os_str()],
                ),
            )
            .await?;
            // The downloads were copied into the environment: drop the cache early to reclaim disk
            // space before downloading the audio model.
            let _ = remove_dir(&root.join("cache")).await;

            stage(InstallStage::Checking);
            let program = venv_program_in(&venv);
            let engine = EngineProgram::at(&program).await.ok_or_else(|| {
                format!("the installed engine does not run: {}", program.display())
            })?;
            if engine.version != self.bundle.version {
                return Err(format!(
                    "the installed engine is {}, not {}",
                    engine.version, self.bundle.version
                ));
            }

            // The model stays from an earlier install when it is the one this engine expects.
            stage(InstallStage::Model);
            let mut model = command(&program);
            model
                .args(["model", "install"])
                .env("SEGNO_MODELS_DIR", root.join("models"));
            quietly(model, "the audio model could not be installed").await?;

            let record = Record {
                fingerprint: fingerprint.clone(),
                version: engine.version.clone(),
                venv: Some(venv_rel.clone()),
            };
            write_record_atomic(root, &record)
                .await
                .map_err(|err| fail("recording the install", err))?;
            Ok(engine)
        }
        .await;

        let _ = remove_dir(&root.join("cache")).await;
        match outcome {
            Ok(engine) => {
                prune_stale_venvs(root, prefix).await;
                Ok(engine)
            }
            Err(err) => {
                if active_venv.as_deref() != Some(venv.as_path()) {
                    let _ = remove_dir(&venv).await;
                }
                Err(err)
            }
        }
    }

    /// Runs uv with the engine's folder as its whole world: its own Python downloads and
    /// cache, no user configuration, never the system's Python.
    async fn uv(&self, uv: &Path, args: &[&OsStr]) -> Result<(), String> {
        let mut command = command(uv);
        command
            .args(args)
            .env("UV_NO_CONFIG", "1")
            .env("UV_PYTHON_PREFERENCE", "only-managed")
            .env("UV_PYTHON_DOWNLOADS", "automatic")
            .env("UV_PYTHON_INSTALL_DIR", self.root.join("python"))
            .env("UV_CACHE_DIR", self.root.join("cache"))
            .env("UV_LINK_MODE", "copy")
            .env("UV_NO_PROGRESS", "1")
            .env_remove("VIRTUAL_ENV")
            .env_remove("UV_INDEX_URL")
            .env_remove("UV_EXTRA_INDEX_URL");
        let verb = args
            .iter()
            .take(2)
            .map(|arg| arg.to_string_lossy())
            .collect::<Vec<_>>()
            .join(" ");
        quietly(command, &format!("uv {verb} failed")).await
    }
}

/// Runs `command` to the end without a console, saying `failure` and the last lines it wrote
/// on stderr (where uv and the engine explain themselves) if it fails.
async fn quietly(mut command: tokio::process::Command, failure: &str) -> Result<(), String> {
    command.stdin(Stdio::null()).stdout(Stdio::null());
    let mut child = KillTreeGuard::new(
        command
            .spawn()
            .map_err(|err| format!("{failure}: could not start it: {err}"))?,
    );
    let mut tail: VecDeque<String> = VecDeque::with_capacity(TAIL);
    if let Some(stderr) = child.take_stderr() {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            tracing::debug!(target: "segno::engine_install", "{line}");
            if tail.len() == TAIL {
                tail.pop_front();
            }
            tail.push_back(line);
        }
    }
    let status = child
        .wait()
        .await
        .map_err(|err| format!("{failure}: {err}"))?;
    if status.success() {
        Ok(())
    } else {
        let lines: Vec<&str> = tail.iter().map(String::as_str).collect();
        Err(format!("{failure}: {}", lines.join("\n").trim()))
    }
}

/// Removes `path` best-effort when dropped (handles cancellation as well as errors).
struct DirCleanupGuard {
    path: PathBuf,
}

impl DirCleanupGuard {
    fn new(path: PathBuf) -> Self {
        Self { path }
    }
}

impl Drop for DirCleanupGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

/// Atomically writes `root/engine.json` via a temp file + retrying rename off Tokio worker threads.
async fn write_record_atomic(root: &Path, record: &Record) -> std::io::Result<()> {
    let json = serde_json::to_vec_pretty(record).map_err(std::io::Error::other)?;
    let root = root.to_owned();
    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&root)?;
        let path = root.join(RECORD);
        let partial = root.join(format!("{RECORD}.partial"));
        let res = (|| -> std::io::Result<()> {
            std::fs::write(&partial, &json)?;
            rename_retrying(&partial, &path)
        })();
        if res.is_err() {
            let _ = std::fs::remove_file(&partial);
        }
        res
    })
    .await
    .map_err(std::io::Error::other)?
}

fn rename_retrying(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut attempt = 0;
    loop {
        match std::fs::rename(from, to) {
            Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied && attempt < 10 => {
                attempt += 1;
                std::thread::sleep(Duration::from_millis(200));
            }
            result => return result,
        }
    }
}

/// Best-effort cleanup of stale venvs after a successful switch to `keep_prefix`.
async fn prune_stale_venvs(root: &Path, keep_prefix: &str) {
    if let Ok(mut entries) = tokio::fs::read_dir(root.join(VENVS_DIR)).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if entry.file_name().to_str() != Some(keep_prefix) {
                let _ = remove_dir(&entry.path()).await;
            }
        }
    }
    let _ = remove_dir(&root.join(".venv")).await;
}

/// `uv pip install --python <venv>` and `more`.
fn pip<'a>(venv: &'a Path, more: &[&'a OsStr]) -> Vec<&'a OsStr> {
    let mut args: Vec<&OsStr> = vec![
        "pip".as_ref(),
        "install".as_ref(),
        "--python".as_ref(),
        venv.as_os_str(),
    ];
    args.extend_from_slice(more);
    args
}

async fn remove_dir(dir: &Path) -> std::io::Result<()> {
    match tokio::fs::remove_dir_all(dir).await {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundle_in(dir: &Path, wheels: &[&str]) {
        std::fs::write(
            dir.join(REQUIREMENTS),
            "numpy==2.5.5 \\\n    --hash=sha256:00\n",
        )
        .unwrap();
        for wheel in wheels {
            std::fs::write(dir.join(wheel), b"wheel").unwrap();
        }
    }

    #[test]
    fn a_bundle_is_one_wheel_and_its_requirements() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(EngineBundle::find(dir.path()), None);
        bundle_in(dir.path(), &["segno_engine-0.2.1-py3-none-any.whl"]);
        let bundle = EngineBundle::find(dir.path()).unwrap();
        assert_eq!(bundle.version, "0.2.1");
        let fingerprint = bundle.fingerprint().unwrap();
        assert_eq!(fingerprint.len(), 64);

        // A new wheel (an app update) changes the fingerprint.
        std::fs::write(&bundle.wheel, b"another wheel").unwrap();
        assert_ne!(bundle.fingerprint().unwrap(), fingerprint);

        // Two wheels: which one? None.
        bundle_in(dir.path(), &["segno_engine-0.3.0-py3-none-any.whl"]);
        assert_eq!(EngineBundle::find(dir.path()), None);
    }

    #[test]
    fn an_install_counts_only_with_its_bundle_and_program() {
        let dir = tempfile::tempdir().unwrap();
        let bundle_dir = dir.path().join("bundle");
        std::fs::create_dir(&bundle_dir).unwrap();
        bundle_in(&bundle_dir, &["segno_engine-0.1.0-py3-none-any.whl"]);
        let install = EngineInstall {
            root: dir.path().join("engine"),
            bundle: EngineBundle::find(&bundle_dir).unwrap(),
        };
        assert!(!install.is_installed());

        // Legacy `.venv` record (without `venv` field) remains supported.
        let program = crate::program::venv_program(&install.root);
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        std::fs::write(&program, b"").unwrap();
        let record = Record {
            fingerprint: install.bundle.fingerprint().unwrap(),
            version: "0.1.0".into(),
            venv: None,
        };
        std::fs::write(
            install.root.join(RECORD),
            serde_json::to_string(&record).unwrap(),
        )
        .unwrap();
        assert!(install.is_installed());
        assert_eq!(recorded_program(&install.root), Some(program));

        // Fingerprint-keyed `venvs/<prefix>` record is recognised too.
        let fp = install.bundle.fingerprint().unwrap();
        let prefix = &fp[..FINGERPRINT_PREFIX_LEN];
        let venv_rel = format!("{VENVS_DIR}/{prefix}");
        let versioned_venv = install.root.join(&venv_rel);
        let versioned_prog = venv_program_in(&versioned_venv);
        std::fs::create_dir_all(versioned_prog.parent().unwrap()).unwrap();
        std::fs::write(&versioned_prog, b"").unwrap();
        let versioned_record = Record {
            fingerprint: fp,
            version: "0.1.0".into(),
            venv: Some(venv_rel),
        };
        std::fs::write(
            install.root.join(RECORD),
            serde_json::to_string(&versioned_record).unwrap(),
        )
        .unwrap();
        assert!(install.is_installed());
        assert_eq!(recorded_program(&install.root), Some(versioned_prog));

        std::fs::write(&install.bundle.wheel, b"a newer engine").unwrap();
        assert!(!install.is_installed(), "the app brought another engine");
    }

    #[tokio::test]
    async fn atomic_record_and_stale_venv_pruning_keep_only_active_env() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("engine");
        let keep = root.join(VENVS_DIR).join("aaaaaaaaaaaaaaaa");
        let stale = root.join(VENVS_DIR).join("bbbbbbbbbbbbbbbb");
        let legacy = root.join(".venv");
        std::fs::create_dir_all(&keep).unwrap();
        std::fs::create_dir_all(&stale).unwrap();
        std::fs::create_dir_all(&legacy).unwrap();

        let record = Record {
            fingerprint: "a".repeat(64),
            version: "0.1.0".into(),
            venv: Some(format!("{VENVS_DIR}/aaaaaaaaaaaaaaaa")),
        };
        write_record_atomic(&root, &record).await.unwrap();
        assert!(root.join(RECORD).is_file());
        assert!(!root.join(format!("{RECORD}.partial")).exists());

        prune_stale_venvs(&root, "aaaaaaaaaaaaaaaa").await;
        assert!(keep.is_dir());
        assert!(!stale.exists());
        assert!(!legacy.exists());
    }

    #[tokio::test]
    async fn failed_install_preserves_existing_record_and_cleans_cache() {
        let dir = tempfile::tempdir().unwrap();
        let bundle_dir = dir.path().join("bundle");
        std::fs::create_dir(&bundle_dir).unwrap();
        bundle_in(&bundle_dir, &["segno_engine-0.2.0-py3-none-any.whl"]);
        let root = dir.path().join("engine");
        std::fs::create_dir_all(root.join("cache")).unwrap();
        std::fs::write(root.join("cache/temp.bin"), b"cached").unwrap();
        let old_record = r#"{"fingerprint":"old","version":"0.1.0"}"#;
        std::fs::write(root.join(RECORD), old_record).unwrap();

        let install = EngineInstall {
            root: root.clone(),
            bundle: EngineBundle::find(&bundle_dir).unwrap(),
        };
        let err = install
            .install(Path::new("no-such-uv-binary-xyz"), &|_| {})
            .await
            .unwrap_err();
        assert!(
            err.starts_with("uv venv ") && err.contains("failed"),
            "{err}"
        );
        assert_eq!(
            std::fs::read_to_string(root.join(RECORD)).unwrap(),
            old_record
        );
        assert!(!root.join("cache").exists());
    }

    /// Installs the repository's engine with the uv on the PATH, downloading Python and the
    /// packages: slow and online, so only with `SEGNO_TEST_ENGINE_INSTALL=<bundle folder>`
    /// (made by `pnpm engine:bundle`, in `target/engine-bundle`).
    #[tokio::test]
    async fn installs_a_bundle_that_runs() {
        let Some(bundle) = std::env::var_os("SEGNO_TEST_ENGINE_INSTALL") else {
            return;
        };
        let bundle = EngineBundle::find(Path::new(&bundle)).expect("a bundle");
        let dir = tempfile::tempdir().unwrap();
        let install = EngineInstall {
            root: dir.path().join("engine"),
            bundle,
        };
        let stages = std::sync::Mutex::new(Vec::new());
        let engine = install
            .install(Path::new("uv"), &|stage| stages.lock().unwrap().push(stage))
            .await
            .unwrap();
        assert_eq!(engine.version, install.bundle.version);
        assert_eq!(
            *stages.lock().unwrap(),
            [
                InstallStage::Python,
                InstallStage::Packages,
                InstallStage::Checking,
                InstallStage::Model
            ]
        );
        assert!(install.is_installed());
        assert!(!install.root.join("cache").exists());
        assert!(
            install
                .root
                .join("models/transkun/transkun.weights")
                .is_file()
        );
    }
}
