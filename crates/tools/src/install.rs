//! Getting a build onto disk: find it, download it, check it, unpack it and put it in place.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use chrono::{TimeDelta, Utc};
use flate2::read::GzDecoder;

use crate::Error;
use crate::catalog::{self, Build, Checksums, Packaging, Platform, Tool};
use crate::github::{Asset, GitHub};
use crate::manifest::{Installed, Manifest};

/// ffmpeg's builds are rebuilt every day under the same name: a newer one is only worth its
/// 80 MB once it is a month newer (or on a new branch).
const FFMPEG_REFRESH: TimeDelta = TimeDelta::days(30);

/// The newest build of a tool for this computer, with its expected SHA-256.
#[derive(Debug, Clone)]
pub(crate) struct Offer {
    pub tool: Tool,
    pub build: Build,
    pub asset: Asset,
    pub sha256: String,
}

/// Looks up the newest release of `tool` and the checksum published with it.
pub(crate) async fn offer(github: &GitHub, tool: Tool, platform: Platform) -> Result<Offer, Error> {
    let release = github.latest(tool.repository()).await?;
    let build = catalog::choose(tool, platform, &release.tag_name, &release.assets)?;
    let asset = release.asset(&build.asset)?.clone();
    let sha256 = match &build.checksums {
        Checksums::List(name) => {
            let list = github
                .text(&release.asset(name)?.browser_download_url)
                .await?;
            catalog::listed_sha256(&list, &asset.name)
        }
        Checksums::Single(name) => {
            let text = github
                .text(&release.asset(name)?.browser_download_url)
                .await?;
            catalog::single_sha256(&text)
        }
    }
    .ok_or_else(|| Error::Release(format!("no checksum is published for {}", asset.name)))?;
    // GitHub hashes every upload too: both must agree.
    if let Some(digest) = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        && !digest.eq_ignore_ascii_case(&sha256)
    {
        return Err(Error::Release(format!(
            "the checksum published for {} differs from GitHub's",
            asset.name
        )));
    }
    Ok(Offer {
        tool,
        build,
        asset,
        sha256,
    })
}

impl Offer {
    /// Whether installing it improves on `current` (unknown: always).
    pub fn improves(&self, current: Option<&Installed>) -> bool {
        let Some(current) = current else {
            return true;
        };
        if self.asset.name != current.asset {
            return true; // A new ffmpeg branch.
        }
        match self.tool {
            Tool::Ffmpeg => self.asset.updated_at - current.built_at >= FFMPEG_REFRESH,
            Tool::YtDlp | Tool::Deno | Tool::Uv => self.build.version != current.version,
        }
    }

    /// The manifest's record of it, installed now.
    pub fn installed(&self) -> Installed {
        Installed {
            version: self.build.version.clone(),
            asset: self.asset.name.clone(),
            sha256: self.sha256.clone(),
            built_at: self.asset.updated_at,
            installed_at: Utc::now(),
        }
    }
}

/// Where an installed build ended up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Placed {
    /// In place: the next run of the tool uses it.
    Ready,
    /// Unpacked next to the folder in use, which it replaces at the next start.
    Staged,
}

/// Downloads `offer` into `root`, checks its SHA-256 and puts it in place. A program replaces
/// the one there even while it runs (renaming a running program works, even on Windows). ffmpeg's
/// folder holds libraries that running ffmpegs keep open, so an update waits for the next start.
pub(crate) async fn install(
    github: &GitHub,
    root: &Path,
    offer: &Offer,
    progress: &(dyn Fn(f64) + Send + Sync),
) -> Result<Placed, Error> {
    let work = work_dir(root);
    tokio::fs::create_dir_all(&work).await?;
    let download = work.join(&offer.asset.name);
    let result = async {
        let sha256 = github.download(&offer.asset, &download, progress).await?;
        if sha256 != offer.sha256 {
            return Err(Error::Checksum {
                asset: offer.asset.name.clone(),
                expected: offer.sha256.clone(),
                actual: sha256,
            });
        }
        let (root, tool, packaging, file) = (
            root.to_owned(),
            offer.tool,
            offer.build.packaging,
            download.clone(),
        );
        tokio::task::spawn_blocking(move || place(&root, tool, packaging, &file))
            .await
            .map_err(|err| Error::Io(io::Error::other(err)))?
    }
    .await;
    let _ = tokio::fs::remove_file(&download).await;
    result
}

/// Partial downloads and unpacked archives, removed at every start.
fn work_dir(root: &Path) -> PathBuf {
    root.join(".work")
}

/// The folder an update of `tool` waits in.
fn staged_folder(root: &Path, tool: Tool) -> PathBuf {
    root.join(format!("{}.next", tool.name()))
}

fn place(root: &Path, tool: Tool, packaging: Packaging, download: &Path) -> Result<Placed, Error> {
    let target = tool.executable(root);
    let staging = work_dir(root).join(tool.name());
    match packaging {
        Packaging::Program => {
            make_executable(download)?;
            swap_file(download, &target)?;
            Ok(Placed::Ready)
        }
        Packaging::Zip => {
            reset_dir(&staging)?;
            let program = catalog::executable(tool.name());
            unzip(download, &staging, |path| {
                (path == Path::new(&program)).then(|| path.to_owned())
            })?;
            let unpacked = staging.join(&program);
            if !unpacked.is_file() {
                return Err(Error::Archive(format!(
                    "{program} is missing from the archive"
                )));
            }
            make_executable(&unpacked)?;
            swap_file(&unpacked, &target)?;
            let _ = fs::remove_dir_all(&staging);
            Ok(Placed::Ready)
        }
        Packaging::ZipFolder => {
            reset_dir(&staging)?;
            // Only the programs, their libraries and the licence: not ffplay, headers or docs.
            unzip(download, &staging, select_ffmpeg_entry)?;
            finish_ffmpeg_folder(root, tool, &staging)
        }
        Packaging::TarGz => {
            reset_dir(&staging)?;
            let program = catalog::executable(tool.name());
            let file = io::BufReader::new(fs::File::open(download)?);
            let decoder = GzDecoder::new(file);
            untar(decoder, &staging, |path| {
                // Tarballs may hold `uv` at the top or inside a single top-level folder.
                let is_program = path.file_name().and_then(|name| name.to_str()) == Some(&program);
                is_program.then(|| PathBuf::from(&program))
            })?;
            let unpacked = staging.join(&program);
            if !unpacked.is_file() {
                return Err(Error::Archive(format!(
                    "{program} is missing from the archive"
                )));
            }
            make_executable(&unpacked)?;
            swap_file(&unpacked, &target)?;
            let _ = fs::remove_dir_all(&staging);
            Ok(Placed::Ready)
        }
        Packaging::TarXzFolder => {
            reset_dir(&staging)?;
            // Decompress xz into a temporary `.tar` inside `.work` to avoid buffering the whole
            // archive in memory, then stream entries directly onto disk.
            let raw_tar = work_dir(root).join(format!("{}.tar", tool.name()));
            let unpack_result = (|| -> Result<(), Error> {
                let mut reader = io::BufReader::new(fs::File::open(download)?);
                let mut writer = io::BufWriter::new(fs::File::create(&raw_tar)?);
                lzma_rs::xz_decompress(&mut reader, &mut writer)
                    .map_err(|err| Error::Archive(format!("unreadable xz archive: {err}")))?;
                drop(writer);
                let tar_file = io::BufReader::new(fs::File::open(&raw_tar)?);
                untar(tar_file, &staging, select_ffmpeg_entry)?;
                Ok(())
            })();
            let _ = fs::remove_file(&raw_tar);
            unpack_result?;
            finish_ffmpeg_folder(root, tool, &staging)
        }
    }
}

/// Selects the files Segno keeps from an FFmpeg shared archive (`LICENSE.txt`, `bin/` without
/// `ffplay`, and `lib/` for Linux `.so` shared libraries).
fn select_ffmpeg_entry(path: &Path) -> Option<PathBuf> {
    let mut parts = path.components();
    parts.next()?; // The archive's single top-level folder.
    let inner = parts.as_path();
    let program = inner.file_stem().and_then(|stem| stem.to_str());
    let keep = inner == Path::new("LICENSE.txt")
        || (inner.starts_with("bin") && program != Some("ffplay"))
        || inner.starts_with("lib");
    keep.then(|| inner.to_owned())
}

fn finish_ffmpeg_folder(root: &Path, tool: Tool, staging: &Path) -> Result<Placed, Error> {
    for program in ["ffmpeg", "ffprobe"] {
        let bin = staging.join("bin").join(catalog::executable(program));
        if !bin.is_file() {
            return Err(Error::Archive(format!(
                "{program} is missing from the archive"
            )));
        }
        make_executable(&bin)?;
    }
    let folder = tool.folder(root);
    if folder.exists() {
        let next = staged_folder(root, tool);
        remove_dir(&next)?;
        rename(staging, &next)?;
        Ok(Placed::Staged)
    } else {
        rename(staging, &folder)?;
        Ok(Placed::Ready)
    }
}

/// Run at start-up, before the tools are looked for: puts staged updates in place and removes
/// what earlier runs left behind (partial downloads, programs replaced while they ran).
/// Returns the tools updated.
pub fn apply_staged(root: &Path) -> Vec<Tool> {
    let _ = fs::remove_dir_all(work_dir(root));
    let mut manifest = Manifest::load(root);
    let mut applied = Vec::new();
    for tool in Tool::ALL {
        let _ = fs::remove_file(old_path(&tool.executable(root)));
        let old = root.join(format!("{}.old", tool.name()));
        let _ = fs::remove_dir_all(&old);
        let next = staged_folder(root, tool);
        if !next.is_dir() {
            continue;
        }
        let folder = tool.folder(root);
        let result = (|| {
            if folder.exists() {
                rename(&folder, &old)?;
            }
            if let Err(err) = rename(&next, &folder) {
                let _ = fs::rename(&old, &folder);
                return Err(err);
            }
            Ok::<_, io::Error>(())
        })();
        match result {
            Ok(()) => {
                let _ = fs::remove_dir_all(&old);
                if let Some(staged) = manifest.staged.remove(&tool) {
                    manifest.installed.insert(tool, staged);
                }
                applied.push(tool);
            }
            Err(err) => {
                tracing::warn!(tool = tool.name(), error = %err, "could not apply the update");
            }
        }
    }
    if !applied.is_empty()
        && let Err(err) = manifest.save(root)
    {
        tracing::warn!(error = %err, "could not save tools.json");
    }
    applied
}

/// `<file>.old`, where a replaced program waits until it stops running.
fn old_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".old");
    path.with_file_name(name)
}

/// Puts `new` at `target`, keeping the old file aside until then so a failure leaves the old
/// one working.
fn swap_file(new: &Path, target: &Path) -> io::Result<()> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    let old = old_path(target);
    let _ = fs::remove_file(&old);
    let had_one = target.exists();
    if had_one {
        rename(target, &old)?;
    }
    if let Err(err) = rename(new, target) {
        if had_one {
            let _ = fs::rename(&old, target);
        }
        return Err(err);
    }
    // Fails while the old program runs (Windows); `apply_staged` removes it at the next start.
    let _ = fs::remove_file(&old);
    Ok(())
}

/// A rename that tries again for a moment: an antivirus scanning a new file holds it briefly.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match fs::rename(from, to) {
            Err(err) if err.kind() == io::ErrorKind::PermissionDenied && attempt < 10 => {
                attempt += 1;
                std::thread::sleep(Duration::from_millis(200));
            }
            result => return result,
        }
    }
}

fn remove_dir(path: &Path) -> io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}

fn reset_dir(path: &Path) -> io::Result<()> {
    remove_dir(path)?;
    fs::create_dir_all(path)
}

#[cfg(unix)]
fn make_executable(path: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755))
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> io::Result<()> {
    Ok(())
}

/// Unpacks the files of a zip archive that `select` maps to a path inside `into`.
fn unzip(
    archive: &Path,
    into: &Path,
    select: impl Fn(&Path) -> Option<PathBuf>,
) -> Result<usize, Error> {
    let bad = |err: zip::result::ZipError| Error::Archive(format!("unreadable archive: {err}"));
    let file = io::BufReader::new(fs::File::open(archive)?);
    let mut zip = zip::ZipArchive::new(file).map_err(bad)?;
    let mut unpacked = 0;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(bad)?;
        if entry.is_dir() {
            continue;
        }
        // `enclosed_name` refuses absolute paths and `..`, which would write outside `into`.
        let Some(relative) = entry.enclosed_name().and_then(|name| select(&name)) else {
            continue;
        };
        let path = into.join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut out = fs::File::create(&path)?;
        io::copy(&mut entry, &mut out)?;
        unpacked += 1;
    }
    Ok(unpacked)
}

/// Normalises a relative archive path and rejects absolute paths or `..` traversal.
fn sanitize_archive_path(path: &Path) -> Option<PathBuf> {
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

/// Checks that a symlink at `link_rel` pointing to `target` stays strictly inside its root.
fn safe_symlink_target(link_rel: &Path, target: &Path) -> Option<PathBuf> {
    if target.is_absolute() {
        return None;
    }
    let mut depth: Vec<std::ffi::OsString> = link_rel
        .parent()
        .map(|p| {
            p.components()
                .filter_map(|c| match c {
                    Component::Normal(part) => Some(part.to_os_string()),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default();
    for component in target.components() {
        match component {
            Component::CurDir => {}
            Component::Normal(part) => depth.push(part.to_os_string()),
            Component::ParentDir => {
                depth.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    (!depth.is_empty()).then(|| target.to_path_buf())
}

/// Unpacks the regular files (and safe relative symlinks on Unix) of a tar archive that `select`
/// maps to a path inside `into`.
fn untar(
    reader: impl io::Read,
    into: &Path,
    select: impl Fn(&Path) -> Option<PathBuf>,
) -> Result<usize, Error> {
    let bad = |err: io::Error| Error::Archive(format!("unreadable tar archive: {err}"));
    let mut archive = tar::Archive::new(reader);
    let mut unpacked = 0;
    for entry in archive.entries().map_err(bad)? {
        let mut entry = entry.map_err(bad)?;
        let entry_type = entry.header().entry_type();
        let raw_path = entry.path().map_err(bad)?;
        let Some(clean_path) = sanitize_archive_path(&raw_path) else {
            continue;
        };
        let Some(relative) = select(&clean_path).and_then(|p| sanitize_archive_path(&p)) else {
            continue;
        };
        let dest = into.join(&relative);
        if entry_type.is_file() {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = fs::File::create(&dest)?;
            io::copy(&mut entry, &mut out)?;
            unpacked += 1;
        } else if entry_type.is_symlink() {
            let Some(link_name) = entry.link_name().map_err(bad)? else {
                continue;
            };
            let Some(safe_target) = safe_symlink_target(&relative, &link_name) else {
                continue;
            };
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)?;
            }
            #[cfg(unix)]
            {
                let _ = fs::remove_file(&dest);
                std::os::unix::fs::symlink(&safe_target, &dest)?;
                unpacked += 1;
            }
            #[cfg(not(unix))]
            {
                let _ = (safe_target, dest);
            }
        }
    }
    Ok(unpacked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer(tool: Tool, version: &str, asset: &str, uploaded: chrono::DateTime<Utc>) -> Offer {
        Offer {
            tool,
            build: Build {
                asset: asset.into(),
                checksums: Checksums::List("x".into()),
                packaging: Packaging::Program,
                version: version.into(),
            },
            asset: Asset {
                name: asset.into(),
                size: 1,
                browser_download_url: String::new(),
                updated_at: uploaded,
                digest: None,
            },
            sha256: "0".repeat(64),
        }
    }

    #[test]
    fn new_releases_replace_old_ones_and_ffmpeg_waits_a_month() {
        let now = Utc::now();
        let ytdlp = offer(Tool::YtDlp, "2026.11.23", "yt-dlp.exe", now).installed();
        assert!(!offer(Tool::YtDlp, "2026.11.23", "yt-dlp.exe", now).improves(Some(&ytdlp)));
        assert!(offer(Tool::YtDlp, "2026.12.01", "yt-dlp.exe", now).improves(Some(&ytdlp)));
        assert!(offer(Tool::YtDlp, "2026.11.23", "yt-dlp.exe", now).improves(None));

        let name = "ffmpeg-n9.0-latest-win64-lgpl-shared-9.0.zip";
        let ffmpeg = offer(Tool::Ffmpeg, "n9.0", name, now).installed();
        let later = |days| offer(Tool::Ffmpeg, "n9.0", name, now + TimeDelta::days(days));
        assert!(!later(1).improves(Some(&ffmpeg)));
        assert!(later(30).improves(Some(&ffmpeg)));
        let branch = offer(
            Tool::Ffmpeg,
            "n9.1",
            "ffmpeg-n9.1-latest-win64-lgpl-shared-9.1.zip",
            now,
        );
        assert!(branch.improves(Some(&ffmpeg)));
    }

    #[test]
    fn a_running_program_is_replaced_and_its_old_copy_removed_later() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("yt-dlp").join("yt-dlp.exe");
        let new = dir.path().join("new");
        fs::write(&new, "v1").unwrap();
        swap_file(&new, &target).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "v1");

        fs::write(&new, "v2").unwrap();
        // An old copy that could not be removed earlier (it was running).
        fs::write(old_path(&target), "v0").unwrap();
        swap_file(&new, &target).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "v2");
        assert!(!new.exists());
        assert!(!old_path(&target).exists());
    }

    #[test]
    fn archives_cannot_write_outside_their_folder() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("evil.zip");
        {
            let mut zip = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            for name in ["../escaped.exe", "deno.exe"] {
                zip.start_file(name, options).unwrap();
                zip.write_all(b"x").unwrap();
            }
            zip.finish().unwrap();
        }
        let into = dir.path().join("out");
        let unpacked = unzip(&archive, &into, |path| Some(path.to_owned())).unwrap();
        assert_eq!(unpacked, 1);
        assert!(into.join("deno.exe").is_file());
        assert!(!dir.path().join("escaped.exe").exists());
    }

    #[test]
    fn tar_path_and_symlink_guards_reject_escapes() {
        assert_eq!(
            sanitize_archive_path(Path::new("./uv-linux/uv")),
            Some(PathBuf::from("uv-linux/uv"))
        );
        assert_eq!(sanitize_archive_path(Path::new("../escaped")), None);
        assert_eq!(sanitize_archive_path(Path::new("a/../../escaped")), None);
        assert_eq!(sanitize_archive_path(Path::new("/etc/passwd")), None);

        assert_eq!(
            safe_symlink_target(
                Path::new("lib/libavcodec.so.62"),
                Path::new("libavcodec.so.62.1.0"),
            ),
            Some(PathBuf::from("libavcodec.so.62.1.0"))
        );
        assert_eq!(
            safe_symlink_target(Path::new("lib/a.so"), Path::new("../../etc/passwd")),
            None
        );
        assert_eq!(
            safe_symlink_target(Path::new("lib/a.so"), Path::new("/etc/passwd")),
            None
        );
    }

    #[test]
    fn tar_gz_unpacks_nested_program_into_place() {
        use flate2::Compression;
        use flate2::write::GzEncoder;

        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("uv.tar.gz");
        let uv_name = catalog::executable("uv");
        {
            let gz = GzEncoder::new(fs::File::create(&archive).unwrap(), Compression::fast());
            let mut builder = tar::Builder::new(gz);
            let data = b"fake-uv-binary";
            let mut header = tar::Header::new_gnu();
            header.set_size(data.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(
                    &mut header,
                    format!("uv-x86_64-unknown-linux-gnu/{uv_name}"),
                    &data[..],
                )
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let root = dir.path().join("tools");
        fs::create_dir_all(work_dir(&root)).unwrap();
        let placed = place(&root, Tool::Uv, Packaging::TarGz, &archive).unwrap();
        assert_eq!(placed, Placed::Ready);
        assert_eq!(
            fs::read(Tool::Uv.executable(&root)).unwrap(),
            b"fake-uv-binary"
        );
    }

    #[test]
    fn tar_xz_folder_unpacks_bin_lib_and_license_only() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("ffmpeg.tar.xz");
        let ffmpeg_bin = catalog::executable("ffmpeg");
        let ffprobe_bin = catalog::executable("ffprobe");
        let ffplay_bin = catalog::executable("ffplay");
        {
            let mut raw_tar = Vec::new();
            {
                let mut builder = tar::Builder::new(&mut raw_tar);
                let top = "ffmpeg-n9.0-latest-linux64-lgpl-shared-9.0";
                for (rel, body) in [
                    (format!("{top}/LICENSE.txt"), b"LGPL".as_slice()),
                    (format!("{top}/bin/{ffmpeg_bin}"), b"ffmpeg-bin".as_slice()),
                    (
                        format!("{top}/bin/{ffprobe_bin}"),
                        b"ffprobe-bin".as_slice(),
                    ),
                    (format!("{top}/bin/{ffplay_bin}"), b"ffplay-bin".as_slice()),
                    (
                        format!("{top}/lib/libavcodec.so.62"),
                        b"so-bytes".as_slice(),
                    ),
                    (format!("{top}/doc/readme.txt"), b"skip-me".as_slice()),
                ] {
                    let mut header = tar::Header::new_gnu();
                    header.set_size(body.len() as u64);
                    header.set_mode(0o755);
                    header.set_cksum();
                    builder.append_data(&mut header, rel, body).unwrap();
                }
                builder.finish().unwrap();
            }
            let mut out = fs::File::create(&archive).unwrap();
            lzma_rs::xz_compress(&mut io::Cursor::new(raw_tar), &mut out).unwrap();
        }
        let root = dir.path().join("tools");
        fs::create_dir_all(work_dir(&root)).unwrap();
        let placed = place(&root, Tool::Ffmpeg, Packaging::TarXzFolder, &archive).unwrap();
        assert_eq!(placed, Placed::Ready);
        let folder = Tool::Ffmpeg.folder(&root);
        assert!(folder.join("LICENSE.txt").is_file());
        assert!(folder.join("bin").join(&ffmpeg_bin).is_file());
        assert!(folder.join("bin").join(&ffprobe_bin).is_file());
        assert!(folder.join("lib").join("libavcodec.so.62").is_file());
        assert!(!folder.join("bin").join(&ffplay_bin).exists());
        assert!(!folder.join("doc").exists());
    }
}
