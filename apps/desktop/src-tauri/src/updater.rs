//! Configurable automatic updates backed by `tauri-plugin-updater` (minisign signatures).
//!
//! Endpoint URL and minisign public key are injected at build time (`SEGNO_UPDATER_ENDPOINT` and
//! `SEGNO_UPDATER_PUBKEY`) once a public release channel is configured. Until then — or whenever
//! `SEGNO_NO_UPDATES=1` is set in the environment — the updater stays silent and makes zero
//! network requests.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use serde::Serialize;
use tauri::Url;
use tauri::ipc::Channel;
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

/// Build-time updater configuration (injected by `.github/workflows/release.yml`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdaterConfig {
    pub endpoint: Url,
    pub pubkey: String,
}

/// Holds the latest discovered update so `install_update` can download and verify it.
#[derive(Default)]
pub struct PendingUpdate {
    update: Mutex<Option<Update>>,
    installing: AtomicBool,
}

/// Updater availability reported to the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterStatus {
    pub configured: bool,
    pub disabled_by_env: bool,
    pub in_place_supported: bool,
}

/// Metadata about a newer version found at the configured updater endpoint.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub date: Option<String>,
    pub body: Option<String>,
    pub in_place_supported: bool,
}

/// Result of checking for updates.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum UpdateCheckResult {
    Unconfigured,
    UpToDate,
    Available { update: UpdateInfo },
}

/// Download/verification progress streamed to the UI while installing an update.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub enum UpdateInstallProgress {
    Started {
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Progress {
        #[serde(rename = "chunkLength")]
        chunk_length: usize,
        downloaded: u64,
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Finished,
}

/// Parses optional endpoint and minisign pubkey strings into a validated config.
pub fn parse_config(endpoint: Option<&str>, pubkey: Option<&str>) -> Option<UpdaterConfig> {
    let endpoint = endpoint?.trim();
    let pubkey = pubkey?.trim();
    if endpoint.is_empty() || pubkey.is_empty() {
        return None;
    }
    let parsed = Url::parse(endpoint).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    Some(UpdaterConfig {
        endpoint: parsed,
        pubkey: pubkey.to_owned(),
    })
}

/// The build-time updater configuration, if both endpoint and minisign pubkey were supplied.
pub fn current_config() -> Option<UpdaterConfig> {
    parse_config(
        option_env!("SEGNO_UPDATER_ENDPOINT"),
        option_env!("SEGNO_UPDATER_PUBKEY"),
    )
}

/// True when `SEGNO_NO_UPDATES` disables update checks (used by automated smoke tests).
pub fn disabled_by_env() -> bool {
    std::env::var("SEGNO_NO_UPDATES")
        .map(|val| {
            let v = val.trim();
            v == "1" || v.eq_ignore_ascii_case("true")
        })
        .unwrap_or(false)
}

/// Whether this platform and packaging support in-place automatic replacement.
///
/// Windows NSIS and Linux AppImage update in place with minisign verification; unsigned macOS
/// builds (and Linux `.deb` packages) notify the user and open the downloads page instead.
pub fn in_place_supported() -> bool {
    #[cfg(target_os = "windows")]
    {
        true
    }
    #[cfg(target_os = "linux")]
    {
        std::env::var_os("APPIMAGE").is_some()
    }
    #[cfg(target_os = "macos")]
    {
        false
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        false
    }
}

pub fn status() -> UpdaterStatus {
    UpdaterStatus {
        configured: current_config().is_some(),
        disabled_by_env: disabled_by_env(),
        in_place_supported: in_place_supported(),
    }
}

pub async fn check(
    app: &tauri::AppHandle,
    pending: &PendingUpdate,
) -> Result<UpdateCheckResult, String> {
    if disabled_by_env() {
        return Ok(UpdateCheckResult::Unconfigured);
    }
    let Some(config) = current_config() else {
        return Ok(UpdateCheckResult::Unconfigured);
    };

    let updater = app
        .updater_builder()
        .endpoints(vec![config.endpoint])
        .map_err(|err| err.to_string())?
        .pubkey(config.pubkey)
        .build()
        .map_err(|err| err.to_string())?;

    let maybe_update = updater.check().await.map_err(|err| err.to_string())?;
    match maybe_update {
        Some(update) => {
            let supported = in_place_supported();
            let info = UpdateInfo {
                version: update.version.clone(),
                current_version: update.current_version.clone(),
                date: update.date.map(|d| d.to_string()),
                body: update.body.clone(),
                in_place_supported: supported,
            };
            *pending.update.lock().await = if supported { Some(update) } else { None };
            Ok(UpdateCheckResult::Available { update: info })
        }
        None => {
            *pending.update.lock().await = None;
            Ok(UpdateCheckResult::UpToDate)
        }
    }
}

struct InstallGuard<'a>(&'a AtomicBool);

impl Drop for InstallGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub async fn install(
    pending: &PendingUpdate,
    on_progress: Channel<UpdateInstallProgress>,
) -> Result<(), String> {
    if disabled_by_env() {
        return Err("updates are disabled by environment".to_owned());
    }
    if !in_place_supported() {
        return Err("in-place updates are not supported on this platform".to_owned());
    }
    if pending
        .installing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("an update installation is already in progress".to_owned());
    }
    let _in_flight = InstallGuard(&pending.installing);

    let update = pending
        .update
        .lock()
        .await
        .take()
        .ok_or_else(|| "no pending update to install".to_owned())?;

    let started = Arc::new(AtomicBool::new(false));
    let downloaded = Arc::new(AtomicU64::new(0));
    let progress_channel = on_progress.clone();
    let finish_channel = on_progress;

    let started_ref = started.clone();
    let downloaded_ref = downloaded.clone();
    let result = update
        .download_and_install(
            move |chunk_length, content_length| {
                if !started_ref.swap(true, Ordering::SeqCst) {
                    let _ =
                        progress_channel.send(UpdateInstallProgress::Started { content_length });
                }
                let total = downloaded_ref.fetch_add(chunk_length as u64, Ordering::SeqCst)
                    + chunk_length as u64;
                let _ = progress_channel.send(UpdateInstallProgress::Progress {
                    chunk_length,
                    downloaded: total,
                    content_length,
                });
            },
            move || {
                let _ = finish_channel.send(UpdateInstallProgress::Finished);
            },
        )
        .await
        .map_err(|err| err.to_string());
    if result.is_err() {
        let mut slot = pending.update.lock().await;
        if slot.is_none() {
            *slot = Some(update);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_config_requires_non_empty_https_endpoint_and_pubkey() {
        assert_eq!(parse_config(None, None), None);
        assert_eq!(parse_config(Some(""), Some("dW50cnVzdGVk")), None);
        assert_eq!(
            parse_config(Some("https://example.com/latest.json"), Some("   ")),
            None
        );
        assert_eq!(
            parse_config(Some("http://insecure.example.com/latest.json"), Some("key")),
            None
        );
        let ok = parse_config(
            Some("https://releases.example.com/segno/latest.json"),
            Some("dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWdu"),
        )
        .unwrap();
        assert_eq!(
            ok.endpoint.as_str(),
            "https://releases.example.com/segno/latest.json"
        );
        assert_eq!(ok.pubkey, "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWdu");
    }
}
