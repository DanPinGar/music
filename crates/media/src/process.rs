//! Process-tree termination guard and bounded stderr draining for spawned media tools
//! (`ffmpeg`, `yt-dlp`, `deno`).

use std::collections::VecDeque;
use std::process::{ExitStatus, Stdio};

use tokio::io::{AsyncBufRead, AsyncBufReadExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdout};
use tokio::task::JoinHandle;

/// Maximum stderr lines retained for error diagnostics.
const MAX_STDERR_LINES: usize = 64;
/// Maximum bytes kept per stderr line (bounds memory even on carriage-return progress spam).
const MAX_STDERR_LINE_BYTES: usize = 4 * 1024;

/// Wraps a [`Child`] and terminates its entire process tree on drop unless it has already exited.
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
            kill_descendants_blocking(pid);
        }
        let _ = self.child.start_kill();
        self.exited = true;
    }
}

/// Spawns a background task draining `stderr` into a bounded ring buffer of lines so pipes never
/// deadlock and stderr memory stays strictly bounded.
pub(crate) fn drain_stderr(stderr: ChildStderr) -> JoinHandle<Vec<String>> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(stderr);
        drain_lines(&mut reader, MAX_STDERR_LINES, MAX_STDERR_LINE_BYTES).await
    })
}

async fn drain_lines(
    reader: &mut (impl AsyncBufRead + Unpin),
    max_lines: usize,
    max_line_bytes: usize,
) -> Vec<String> {
    let mut ring: VecDeque<String> = VecDeque::with_capacity(max_lines);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let read = match read_line_capped(reader, &mut buf, max_line_bytes).await {
            Ok(n) => n,
            Err(_) => break,
        };
        if read == 0 {
            break;
        }
        let line = String::from_utf8_lossy(&buf)
            .trim_end_matches(['\r', '\n'])
            .to_owned();
        if !line.trim().is_empty() {
            if ring.len() == max_lines {
                ring.pop_front();
            }
            ring.push_back(line);
        }
    }
    ring.into_iter().collect()
}

async fn read_line_capped(
    reader: &mut (impl AsyncBufRead + Unpin),
    out: &mut Vec<u8>,
    max_bytes: usize,
) -> std::io::Result<usize> {
    let mut total = 0;
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(total);
        }
        let (chunk, found_newline) = match available.iter().position(|&byte| byte == b'\n') {
            Some(pos) => (&available[..=pos], true),
            None => (available, false),
        };
        let remaining = max_bytes.saturating_sub(out.len());
        let take = chunk.len().min(remaining);
        out.extend_from_slice(&chunk[..take]);
        let consumed = chunk.len();
        total += consumed;
        reader.consume(consumed);
        if found_newline {
            return Ok(total);
        }
    }
}

/// Joins the last `count` lines with ` | ` for concise error messages.
pub(crate) fn tail_joined(lines: &[String], count: usize) -> String {
    let start = lines.len().saturating_sub(count);
    lines[start..].join(" | ")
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
fn kill_descendants_blocking(_pid: u32) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn drain_lines_caps_line_count_and_length() {
        let mut input = String::new();
        for i in 0..10 {
            input.push_str(&format!("line-{i}-{}\n", "x".repeat(64)));
        }
        let mut cursor = std::io::Cursor::new(input.into_bytes());
        let lines = drain_lines(&mut cursor, 3, 16).await;
        assert_eq!(lines.len(), 3);
        assert!(lines[0].starts_with("line-7-"));
        assert!(lines[2].starts_with("line-9-"));
        assert!(lines.iter().all(|line| line.len() <= 16));
    }
}
