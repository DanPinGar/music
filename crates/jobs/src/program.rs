use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::AsyncReadExt;

use crate::process::KillTreeGuard;

/// How long `segno-engine --version` may take: the first run after an install compiles the
/// engine's Python files, and an antivirus may scan them.
const VERSION_TIMEOUT: Duration = Duration::from_secs(60);

/// The engine's program (`segno-engine`) and the version it reports.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineProgram {
    pub program: PathBuf,
    /// As `0.1.0`.
    pub version: String,
}

/// The repository's `engine/` folder, where `uv sync` makes the engine's environment while
/// developing. The path is fixed at compile time, so it only exists on development machines.
pub fn dev_engine_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../engine")
}

/// Where `pnpm engine:bundle` puts the bundle the desktop app ships (the engine's wheel and
/// pinned requirements), to try installing the engine while developing.
pub fn dev_engine_bundle() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/src-tauri/engine-bundle")
}

impl EngineProgram {
    /// Finds a working engine: `$SEGNO_ENGINE` (the path of its program), then the recorded or
    /// `.venv` environment of each of `roots`, then `segno-engine` on the PATH.
    pub async fn discover(roots: &[PathBuf]) -> Option<Self> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(program) = std::env::var_os("SEGNO_ENGINE") {
            candidates.push(PathBuf::from(program));
        }
        for root in roots {
            if let Some(recorded) = crate::install::recorded_program(root) {
                candidates.push(recorded);
            }
            let legacy = venv_program(root);
            if !candidates.contains(&legacy) {
                candidates.push(legacy);
            }
        }
        for program in candidates {
            if program.is_file()
                && let Some(version) = version_of(&program).await
            {
                return Some(Self { program, version });
            }
        }
        let on_path = PathBuf::from(executable("segno-engine"));
        let version = version_of(&on_path).await?;
        Some(Self {
            program: on_path,
            version,
        })
    }

    /// The engine at `program`, if it runs.
    pub async fn at(program: &Path) -> Option<Self> {
        let version = version_of(program).await?;
        Some(Self {
            program: program.to_owned(),
            version,
        })
    }

    /// What made the engine's files, for the artifacts: `segno-engine 0.1.0`.
    pub fn producer(&self) -> String {
        format!("segno-engine {}", self.version)
    }
}

/// The engine's program inside a specific virtual environment folder.
pub(crate) fn venv_program_in(venv_dir: &Path) -> PathBuf {
    if cfg!(windows) {
        venv_dir.join("Scripts").join(executable("segno-engine"))
    } else {
        venv_dir.join("bin").join("segno-engine")
    }
}

/// The engine's program in the legacy `.venv` environment uv makes in `root`.
pub(crate) fn venv_program(root: &Path) -> PathBuf {
    venv_program_in(&root.join(".venv"))
}

fn executable(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_owned()
    }
}

/// `0.1.0` from `segno-engine 0.1.0`.
async fn version_of(program: &Path) -> Option<String> {
    let mut command = command(program);
    command.arg("--version").stdin(Stdio::null());
    let mut child = KillTreeGuard::new(command.spawn().ok()?);
    let mut stdout = child.take_stdout()?;
    let mut stderr = child.take_stderr()?;
    let stderr_drain = tokio::spawn(async move {
        let mut sink = [0u8; 4096];
        while let Ok(n) = stderr.read(&mut sink).await {
            if n == 0 {
                break;
            }
        }
    });
    let outcome = tokio::time::timeout(VERSION_TIMEOUT, async {
        let mut out = Vec::new();
        let _ = stdout.read_to_end(&mut out).await;
        let status = child.wait().await.ok()?;
        Some((status, out))
    })
    .await;
    stderr_drain.abort();
    let (status, out) = match outcome {
        Ok(Some(pair)) => pair,
        _ => {
            child.kill_tree().await;
            return None;
        }
    };
    if !status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out);
    let mut words = text.split_whitespace();
    (words.next() == Some("segno-engine"))
        .then(|| words.next().map(str::to_owned))
        .flatten()
}

/// A command for the engine. It never opens a console window: on Windows the desktop app is a
/// GUI process, and each console child would flash a window.
pub(crate) fn command(program: impl AsRef<OsStr>) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(program);
    command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_program_is_in_the_environment_uv_makes() {
        let program = venv_program(Path::new("engine"));
        let expected = if cfg!(windows) {
            Path::new("engine/.venv/Scripts/segno-engine.exe").to_path_buf()
        } else {
            Path::new("engine/.venv/bin/segno-engine").to_path_buf()
        };
        assert_eq!(program, expected);
    }

    #[tokio::test]
    async fn a_missing_program_has_no_version() {
        assert_eq!(version_of(Path::new("no/such/segno-engine")).await, None);
    }
}
