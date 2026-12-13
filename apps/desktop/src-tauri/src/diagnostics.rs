//! Local-only diagnostics: daily rotating logs, crash dumps, PII scrubbing, and an offline
//! diagnostics ZIP exporter. Nothing is ever sent over the network automatically.

use std::backtrace::Backtrace;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::Serialize;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::EnvFilter;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use zip::write::SimpleFileOptions;

/// Maximum number of daily log files and crash dumps retained on disk and included in a ZIP.
const MAX_LOG_FILES: usize = 7;
/// Cap per log file placed inside a diagnostics ZIP (tail is kept when a file is larger).
const MAX_LOG_BYTES: usize = 512 * 1024;
/// Allowed external URL prefix opened by the app (GitHub Issues, Releases, and online Guide).
const ALLOWED_EXTERNAL_PREFIX: &str = "https://github.com/DanPinGar/";

/// Sanitized environment snapshot embedded as `system-info.json` in a diagnostics bundle.
/// Contains no user paths, no library identifier, no song titles, and no study data.
#[derive(Debug, Clone, Serialize)]
pub struct DiagnosticsSummary {
    pub app_version: String,
    pub os: &'static str,
    pub arch: &'static str,
    pub generated_at: String,
    pub schema_version: i64,
    pub ffmpeg_version: Option<String>,
    pub ytdlp_version: Option<String>,
    pub engine_version: Option<String>,
    pub engine_state: String,
    pub tools: Vec<ToolDiagnostic>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ToolDiagnostic {
    pub name: String,
    pub state: String,
    pub version: Option<String>,
    pub error: Option<String>,
}

/// Starts structured logging to stderr and to daily rotating files in `logs_dir` (7 days max).
/// Keep the returned guard alive for the lifetime of the application so buffered logs flush.
pub fn init_logging(logs_dir: &Path) -> Option<WorkerGuard> {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,segno=debug"));
    let stderr_layer = tracing_subscriber::fmt::layer().with_writer(std::io::stderr);

    if fs::create_dir_all(logs_dir).is_ok()
        && let Ok(appender) = RollingFileAppender::builder()
            .rotation(Rotation::DAILY)
            .filename_prefix("segno")
            .filename_suffix("log")
            .max_log_files(MAX_LOG_FILES)
            .build(logs_dir)
    {
        let (writer, guard) = tracing_appender::non_blocking(appender);
        let file_layer = tracing_subscriber::fmt::layer()
            .with_ansi(false)
            .with_writer(writer);
        let _ = tracing_subscriber::registry()
            .with(filter)
            .with(stderr_layer)
            .with(file_layer)
            .try_init();
        return Some(guard);
    }

    let _ = tracing_subscriber::registry()
        .with(filter)
        .with(stderr_layer)
        .try_init();
    None
}

/// Registers a panic hook that writes a sanitized crash report into `logs_dir` while preserving
/// the previous hook's behaviour.
pub fn install_panic_hook(logs_dir: PathBuf, sensitive_paths: Vec<PathBuf>) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let timestamp = Utc::now().format("%Y%m%d-%H%M%S").to_string();
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_owned()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_owned()
        };
        let location = info
            .location()
            .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
            .unwrap_or_else(|| "unknown".to_owned());
        let backtrace = Backtrace::force_capture();
        let raw_report = format!(
            "Segno crash report\n\
             version: {}\n\
             os: {} ({})\n\
             timestamp_utc: {}\n\
             location: {}\n\
             message: {}\n\n\
             backtrace:\n{}\n",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH,
            Utc::now().to_rfc3339(),
            location,
            message,
            backtrace,
        );
        let report = scrub_pii(&raw_report, &sensitive_paths);
        if fs::create_dir_all(&logs_dir).is_ok() {
            let file_path = logs_dir.join(format!("crash-{timestamp}.log"));
            let _ = fs::write(&file_path, report);
            prune_old_files(&logs_dir, "crash-", MAX_LOG_FILES);
        }
        previous(info);
    }));
}

/// Removes user profile paths, session tokens, and video URLs from diagnostic text.
pub fn scrub_pii(input: &str, sensitive_paths: &[PathBuf]) -> String {
    let mut text = input.to_owned();

    // 1. Replace explicit sensitive paths (longest first so nested folders match before parents).
    let mut exact_paths: Vec<String> = Vec::new();
    for var in ["USERPROFILE", "HOME"] {
        if let Some(val) = std::env::var_os(var)
            && let Some(s) = val.to_str()
            && !s.is_empty()
        {
            exact_paths.push(s.to_owned());
        }
    }
    for path in sensitive_paths {
        let rendered = path.to_string_lossy();
        if !rendered.is_empty() {
            exact_paths.push(rendered.into_owned());
        }
    }
    let mut expanded: Vec<String> = Vec::new();
    for raw in exact_paths {
        let trimmed = raw.trim_end_matches(['/', '\\']).to_owned();
        if trimmed.len() < 3 {
            continue;
        }
        let forward = trimmed.replace('\\', "/");
        let backward = trimmed.replace('/', "\\");
        expanded.push(trimmed);
        if !expanded.contains(&forward) {
            expanded.push(forward);
        }
        if !expanded.contains(&backward) {
            expanded.push(backward);
        }
    }
    expanded.sort_by_key(|s| std::cmp::Reverse(s.len()));
    for path in expanded {
        text = replace_ascii_case_insensitive(&text, &path, "<USER>");
    }

    // 2. Replace generic Windows/macOS/Linux user-home path prefixes.
    for prefix in ["C:\\Users\\", "C:/Users/", "/Users/", "/home/"] {
        text = scrub_home_prefix(&text, prefix);
    }

    // 3. Redact loopback API session tokens (`Bearer <token>` and `token=<token>`).
    text = scrub_after_marker(&text, "Bearer ", "<REDACTED>", is_token_char);
    text = scrub_after_marker(&text, "token=", "<REDACTED>", is_token_char);

    // 4. Redact YouTube URLs so download logs never expose which videos a user studies.
    for host in [
        "https://www.youtube.com/",
        "https://youtube.com/",
        "https://m.youtube.com/",
        "https://youtu.be/",
        "http://www.youtube.com/",
        "http://youtube.com/",
        "http://youtu.be/",
    ] {
        text = scrub_url_prefix(&text, host);
    }

    text
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')
}

fn is_url_char(b: u8) -> bool {
    !b.is_ascii_whitespace() && !matches!(b, b'"' | b'\'' | b'<' | b'>' | b')' | b']' | b',')
}

fn replace_ascii_case_insensitive(input: &str, needle: &str, replacement: &str) -> String {
    if needle.is_empty() {
        return input.to_owned();
    }
    let lower_input = input.to_ascii_lowercase();
    let lower_needle = needle.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = lower_input[cursor..].find(&lower_needle) {
        let start = cursor + pos;
        out.push_str(&input[cursor..start]);
        out.push_str(replacement);
        cursor = start + needle.len();
    }
    out.push_str(&input[cursor..]);
    out
}

fn scrub_home_prefix(input: &str, prefix: &str) -> String {
    let lower_input = input.to_ascii_lowercase();
    let lower_prefix = prefix.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = lower_input[cursor..].find(&lower_prefix) {
        let start = cursor + pos;
        out.push_str(&input[cursor..start]);
        let after_prefix = start + prefix.len();
        let rest = &input[after_prefix..];
        let seg_len = rest
            .bytes()
            .take_while(|&b| {
                !matches!(
                    b,
                    b'/' | b'\\' | b' ' | b'\t' | b'\r' | b'\n' | b'"' | b'\'' | b')' | b']' | b','
                )
            })
            .count();
        if seg_len > 0 {
            out.push_str("<USER>");
            cursor = after_prefix + seg_len;
        } else {
            out.push_str(&input[start..after_prefix]);
            cursor = after_prefix;
        }
    }
    out.push_str(&input[cursor..]);
    out
}

fn scrub_after_marker(
    input: &str,
    marker: &str,
    replacement: &str,
    keep: impl Fn(u8) -> bool,
) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = input[cursor..].find(marker) {
        let start = cursor + pos + marker.len();
        out.push_str(&input[cursor..start]);
        let val_len = input[start..].bytes().take_while(|&b| keep(b)).count();
        if val_len > 0 {
            out.push_str(replacement);
            cursor = start + val_len;
        } else {
            cursor = start;
        }
    }
    out.push_str(&input[cursor..]);
    out
}

fn scrub_url_prefix(input: &str, prefix: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(pos) = input[cursor..].find(prefix) {
        let start = cursor + pos;
        out.push_str(&input[cursor..start]);
        let len = input[start..]
            .bytes()
            .take_while(|&b| is_url_char(b))
            .count();
        out.push_str("<URL_REDACTED>");
        cursor = start + len;
    }
    out.push_str(&input[cursor..]);
    out
}

fn prune_old_files(dir: &Path, prefix: &str, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut matching: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with(prefix))
        })
        .collect();
    matching.sort();
    if matching.len() > keep {
        for stale in &matching[..matching.len() - keep] {
            let _ = fs::remove_file(stale);
        }
    }
}

/// Writes a sanitized offline diagnostics ZIP to `dest`.
///
/// Only `system-info.json` and recent `segno*.log` / `crash-*.log` files from `logs_dir` are
/// included — never `library.db`, media files, song titles, comments, or analyses.
pub fn write_diagnostics_zip(
    dest: &Path,
    logs_dir: &Path,
    summary: &DiagnosticsSummary,
    sensitive_paths: &[PathBuf],
) -> anyhow::Result<usize> {
    if let Some(parent) = dest.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)?;
    }

    let file = File::create(dest)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    let summary_json = scrub_pii(&serde_json::to_string_pretty(summary)?, sensitive_paths);
    zip.start_file("system-info.json", options)?;
    zip.write_all(summary_json.as_bytes())?;

    let mut log_files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    if let Ok(entries) = fs::read_dir(logs_dir) {
        for entry in entries.filter_map(Result::ok) {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let is_segno_log = (name.starts_with("segno.") || name.starts_with("crash-"))
                && name.ends_with(".log");
            if !is_segno_log {
                continue;
            }
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            log_files.push((modified, path));
        }
    }
    log_files.sort_by_key(|a| std::cmp::Reverse(a.0));
    log_files.truncate(MAX_LOG_FILES);

    let mut included = 0;
    for (_, path) in log_files {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let raw = read_tail_utf8(&path, MAX_LOG_BYTES)?;
        let sanitized = scrub_pii(&raw, sensitive_paths);
        zip.start_file(format!("logs/{name}"), options)?;
        zip.write_all(sanitized.as_bytes())?;
        included += 1;
    }

    zip.finish()?;
    Ok(included)
}

fn read_tail_utf8(path: &Path, max_bytes: usize) -> anyhow::Result<String> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len() as usize;
    let mut buf = Vec::with_capacity(len.min(max_bytes));
    if len > max_bytes {
        use std::io::Seek;
        file.seek(std::io::SeekFrom::End(-(max_bytes as i64)))?;
        file.read_to_end(&mut buf)?;
        let text = String::from_utf8_lossy(&buf);
        // Drop a potentially split leading UTF-8/line fragment.
        let clean = text
            .split_once('\n')
            .map_or(text.as_ref(), |(_, tail)| tail);
        Ok(format!("[truncated to last {max_bytes} bytes]\n{clean}"))
    } else {
        file.read_to_end(&mut buf)?;
        Ok(String::from_utf8_lossy(&buf).into_owned())
    }
}

/// Validates that an external URL opened from the UI points strictly to the Segno GitHub namespace.
pub fn validate_external_url(url: &str) -> Result<(), String> {
    if !url.starts_with(ALLOWED_EXTERNAL_PREFIX)
        || url.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(format!(
            "refused external URL outside {ALLOWED_EXTERNAL_PREFIX}"
        ));
    }
    Ok(())
}

/// Resolves a song's sheet-music PDF inside `library_dir`, rejecting any non-UUID identifier.
pub fn resolve_sheet_music_path(library_dir: &Path, video_id: &str) -> Result<PathBuf, String> {
    let parsed =
        uuid::Uuid::parse_str(video_id).map_err(|_| "invalid video identifier".to_owned())?;
    let path = library_dir
        .join("media")
        .join(parsed.to_string())
        .join("sheet-music.pdf");
    if !path.is_file() {
        return Err("sheet music PDF not found".to_owned());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrub_pii_removes_user_paths_tokens_and_video_urls() {
        let sensitive = vec![
            PathBuf::from(r"C:\Users\alice\AppData\Roaming\io.github.danpingar.segno\library"),
            PathBuf::from("/Users/bob/Library/Application Support/io.github.danpingar.segno"),
        ];
        let raw = r#"
INFO opening C:\Users\alice\AppData\Roaming\io.github.danpingar.segno\library\library.db
INFO file=/home/carol/Videos/Chopin_Nocturne.mp4
INFO mac=/Users/bob/Desktop/secret.pdf
INFO auth="Bearer 0123456789abcdef0123456789abcdef" url=http://127.0.0.1:7700/media?token=deadbeef99
INFO download https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL12345
"#;
        let scrubbed = scrub_pii(raw, &sensitive);
        assert!(!scrubbed.contains("alice"), "{scrubbed}");
        assert!(!scrubbed.contains("bob"), "{scrubbed}");
        assert!(!scrubbed.contains("carol"), "{scrubbed}");
        assert!(!scrubbed.contains("0123456789abcdef"), "{scrubbed}");
        assert!(!scrubbed.contains("deadbeef99"), "{scrubbed}");
        assert!(!scrubbed.contains("dQw4w9WgXcQ"), "{scrubbed}");
        assert!(scrubbed.contains("<USER>"), "{scrubbed}");
        assert!(scrubbed.contains("Bearer <REDACTED>"), "{scrubbed}");
        assert!(scrubbed.contains("token=<REDACTED>"), "{scrubbed}");
        assert!(scrubbed.contains("<URL_REDACTED>"), "{scrubbed}");
    }

    #[test]
    fn diagnostics_zip_contains_only_sanitized_logs_and_summary_never_library_data() {
        let dir = tempfile::tempdir().unwrap();
        let logs = dir.path().join("logs");
        fs::create_dir_all(&logs).unwrap();
        fs::write(
            logs.join("segno.2026-12-13.log"),
            r#"INFO opened C:\Users\alice\Music\Nocturne.mp4 Bearer secret123"#,
        )
        .unwrap();
        fs::write(
            logs.join("crash-20261213-100000.log"),
            "panic at /home/alice/project/src/main.rs",
        )
        .unwrap();
        // A stray non-log file in the logs folder must never be packaged.
        fs::write(logs.join("library.db"), "SQLITE_PRIVATE_DATA").unwrap();
        fs::write(dir.path().join("library.db"), "SQLITE_PRIVATE_DATA").unwrap();

        let summary = DiagnosticsSummary {
            app_version: "0.1.0".into(),
            os: std::env::consts::OS,
            arch: std::env::consts::ARCH,
            generated_at: "2026-12-13T10:00:00Z".into(),
            schema_version: 9,
            ffmpeg_version: Some("n9.0".into()),
            ytdlp_version: Some("2026.11.23".into()),
            engine_version: Some("0.1.0".into()),
            engine_state: "ready".into(),
            tools: vec![ToolDiagnostic {
                name: "ffmpeg".into(),
                state: "ready".into(),
                version: Some("n9.0".into()),
                error: None,
            }],
        };

        let out_zip = dir.path().join("segno-diagnostics.zip");
        let count = write_diagnostics_zip(&out_zip, &logs, &summary, &[]).unwrap();
        assert_eq!(count, 2);

        let mut archive = zip::ZipArchive::new(File::open(&out_zip).unwrap()).unwrap();
        let mut names = Vec::new();
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).unwrap();
            let name = entry.name().unwrap().into_owned();
            let mut body = String::new();
            entry.read_to_string(&mut body).unwrap();
            assert!(!body.contains("SQLITE_PRIVATE_DATA"), "leaked db in {name}");
            assert!(!body.contains("alice"), "leaked username in {name}: {body}");
            assert!(
                !body.contains("secret123"),
                "leaked token in {name}: {body}"
            );
            names.push(name);
        }
        names.sort();
        assert_eq!(
            names,
            vec![
                "logs/crash-20261213-100000.log",
                "logs/segno.2026-12-13.log",
                "system-info.json",
            ]
        );
    }

    #[test]
    fn external_url_and_sheet_music_validators_reject_unsafe_inputs() {
        assert!(
            validate_external_url("https://github.com/DanPinGar/music/issues/new?title=bug")
                .is_ok()
        );
        assert!(validate_external_url("https://example.com/phish").is_err());
        assert!(validate_external_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_external_url("https://github.com/DanPinGar/music/issues\nfoo").is_err());

        let dir = tempfile::tempdir().unwrap();
        assert!(resolve_sheet_music_path(dir.path(), "../secret").is_err());
        let id = uuid::Uuid::new_v4().to_string();
        assert!(resolve_sheet_music_path(dir.path(), &id).is_err());
        let pdf = dir.path().join("media").join(&id).join("sheet-music.pdf");
        fs::create_dir_all(pdf.parent().unwrap()).unwrap();
        fs::write(&pdf, b"%PDF-1.4").unwrap();
        assert_eq!(resolve_sheet_music_path(dir.path(), &id).unwrap(), pdf);
    }
}
