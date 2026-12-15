//! RAII process-tree termination for spawned child processes (zero `unsafe`, zero extra deps).
//!
//! Tokio's `kill_on_drop(true)` terminates only the direct child; on Windows a uv launcher shim
//! or Python worker spawns grandchildren (`python.exe`, `ffmpeg.exe`) that outlive the parent if
//! not killed as a tree before the direct child exits.

use std::process::{ExitStatus, Stdio};

use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout};

/// Wraps a [`Child`] and terminates its entire process tree on explicit kill or drop unless the
/// child has already exited.
pub(crate) struct KillTreeGuard {
    child: Child,
    pid: Option<u32>,
    exited: bool,
}

impl KillTreeGuard {
    pub(crate) fn new(child: Child) -> Self {
        let pid = child.id();
        Self {
            child,
            pid,
            exited: false,
        }
    }

    pub(crate) fn take_stdin(&mut self) -> Option<ChildStdin> {
        self.child.stdin.take()
    }

    pub(crate) fn take_stdout(&mut self) -> Option<ChildStdout> {
        self.child.stdout.take()
    }

    pub(crate) fn take_stderr(&mut self) -> Option<ChildStderr> {
        self.child.stderr.take()
    }

    pub(crate) async fn wait(&mut self) -> std::io::Result<ExitStatus> {
        let status = self.child.wait().await?;
        self.exited = true;
        Ok(status)
    }

    /// Terminates descendants and then the direct child asynchronously.
    pub(crate) async fn kill_tree(&mut self) {
        if self.exited {
            return;
        }
        if matches!(self.child.try_wait(), Ok(Some(_))) {
            self.exited = true;
            return;
        }
        if let Some(pid) = self.pid {
            kill_descendants_async(pid).await;
        }
        let _ = self.child.kill().await;
        self.exited = true;
    }
}

impl Drop for KillTreeGuard {
    fn drop(&mut self) {
        if self.exited {
            return;
        }
        if matches!(self.child.try_wait(), Ok(Some(_))) {
            self.exited = true;
            return;
        }
        if let Some(pid) = self.pid {
            // Kill descendants BEFORE the direct child is terminated by `start_kill` /
            // `kill_on_drop`, otherwise the parent PID disappears and tree enumeration misses
            // reparented grandchildren.
            kill_descendants_blocking(pid);
        }
        let _ = self.child.start_kill();
        self.exited = true;
    }
}

#[cfg(windows)]
async fn kill_descendants_async(pid: u32) {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = tokio::process::Command::new("taskkill")
        .args(["/F", "/T", "/PID", &pid.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .await;
}

#[cfg(windows)]
fn kill_descendants_blocking(pid: u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = std::process::Command::new("taskkill")
        .args(["/F", "/T", "/PID", &pid.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(unix)]
async fn kill_descendants_async(pid: u32) {
    let pid = pid.to_string();
    for signal in ["-TERM", "-KILL"] {
        let _ = tokio::process::Command::new("pkill")
            .args([signal, "-P", &pid])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await;
    }
}

#[cfg(unix)]
fn kill_descendants_blocking(pid: u32) {
    let pid = pid.to_string();
    for signal in ["-TERM", "-KILL"] {
        let _ = std::process::Command::new("pkill")
            .args([signal, "-P", &pid])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

#[cfg(not(any(windows, unix)))]
async fn kill_descendants_async(_pid: u32) {}

#[cfg(not(any(windows, unix)))]
fn kill_descendants_blocking(_pid: u32) {}
