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
//! ├─ .venv/        the environment, with `segno-engine`
//! ├─ python/       the Python uv downloaded for it
//! ├─ models/       the audio model, kept from one install to the next
//! └─ engine.json   which bundle is installed
//! ```

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::program::{EngineProgram, command, venv_program};

/// The Python the environment gets (the engine's `requires-python` is `>=3.13`).
const PYTHON: &str = "3.13";
/// The requirements file in a bundle.
const REQUIREMENTS: &str = "requirements.txt";
/// What tells which bundle is installed.
const RECORD: &str = "engine.json";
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
        let Ok(text) = std::fs::read_to_string(self.root.join(RECORD)) else {
            return false;
        };
        let Ok(record) = serde_json::from_str::<Record>(&text) else {
            return false;
        };
        venv_program(&self.root).is_file()
            && self.bundle.fingerprint().ok().as_deref() == Some(record.fingerprint.as_str())
    }

    /// Installs the bundle from scratch with `uv`, reporting each stage, and returns the
    /// engine, run once. Fails with what went wrong, uv's last words included.
    pub async fn install(
        &self,
        uv: &Path,
        stage: &(dyn Fn(InstallStage) + Send + Sync),
    ) -> Result<EngineProgram, String> {
        let root = &self.root;
        let venv = root.join(".venv");
        let fail = |what: &str, err: std::io::Error| format!("{what}: {err}");
        let _ = tokio::fs::remove_file(root.join(RECORD)).await;
        remove_dir(&venv)
            .await
            .map_err(|err| fail("removing the old engine", err))?;
        tokio::fs::create_dir_all(root)
            .await
            .map_err(|err| fail("making the engine's folder", err))?;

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
        // The downloads were copied into the environment: the cache is no longer needed.
        let _ = remove_dir(&root.join("cache")).await;

        stage(InstallStage::Checking);
        let program = venv_program(root);
        let engine = EngineProgram::at(&program)
            .await
            .ok_or_else(|| format!("the installed engine does not run: {}", program.display()))?;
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
            fingerprint: self
                .bundle
                .fingerprint()
                .map_err(|err| fail("reading the bundle", err))?,
            version: engine.version.clone(),
        };
        let text = serde_json::to_string_pretty(&record).map_err(|err| err.to_string())?;
        tokio::fs::write(root.join(RECORD), text)
            .await
            .map_err(|err| fail("recording the install", err))?;
        Ok(engine)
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
    let mut child = command
        .spawn()
        .map_err(|err| format!("{failure}: could not start it: {err}"))?;
    let mut tail: Vec<String> = Vec::new();
    if let Some(stderr) = child.stderr.take() {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            tracing::debug!(target: "segno::engine_install", "{line}");
            tail.push(line);
            if tail.len() > TAIL {
                tail.remove(0);
            }
        }
    }
    let status = child
        .wait()
        .await
        .map_err(|err| format!("{failure}: {err}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{failure}: {}", tail.join("\n").trim()))
    }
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

        let program = venv_program(&install.root);
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        std::fs::write(&program, b"").unwrap();
        let record = Record {
            fingerprint: install.bundle.fingerprint().unwrap(),
            version: "0.1.0".into(),
        };
        std::fs::write(
            install.root.join(RECORD),
            serde_json::to_string(&record).unwrap(),
        )
        .unwrap();
        assert!(install.is_installed());

        std::fs::write(&install.bundle.wheel, b"a newer engine").unwrap();
        assert!(!install.is_installed(), "the app brought another engine");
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
