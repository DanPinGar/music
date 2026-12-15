use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use async_trait::async_trait;
use segno_domain::{ArtifactId, DomainError, MediaStore, Result, VideoId};
use tokio::io::AsyncReadExt;

/// The library's files on disk: `<root>/media/<video id>/…` for media and
/// `<root>/artifacts/<video id>/<name>/…` for what the pipelines make.
#[derive(Debug, Clone)]
pub struct LibraryFiles {
    root: PathBuf,
}

impl LibraryFiles {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn video_dir(&self, video: VideoId) -> PathBuf {
        self.root.join("media").join(video.to_string())
    }

    fn artifacts_dir(&self, video: VideoId) -> PathBuf {
        self.root.join("artifacts").join(video.to_string())
    }
}

/// A folder or file name with nothing that could leave its folder.
fn plain_name(name: &str) -> Result<()> {
    let plain = !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
        && !name.starts_with('.');
    if plain {
        Ok(())
    } else {
        Err(DomainError::Invalid(format!(
            "not a plain file name: {name}"
        )))
    }
}

async fn remove_dir(dir: &Path) -> Result<()> {
    match tokio::fs::remove_dir_all(dir).await {
        Err(err) if err.kind() != ErrorKind::NotFound => Err(DomainError::storage(err)),
        _ => Ok(()),
    }
}

/// Unique sibling temp file name so concurrent writes never race on the same `.partial` file.
fn partial_path(target: &Path, file_name: &str) -> PathBuf {
    let nonce = ArtifactId::new();
    target.with_file_name(format!(".{file_name}.{nonce}.partial"))
}

/// Copies `source` into a unique sibling `.partial` file and atomically renames it to `target`,
/// removing the temp file on any error.
async fn copy_atomically(source: &Path, target: &Path, file_name: &str) -> Result<()> {
    let partial = partial_path(target, file_name);
    if let Err(err) = tokio::fs::copy(source, &partial).await {
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(DomainError::storage(err));
    }
    if let Err(err) = tokio::fs::rename(&partial, target).await {
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(DomainError::storage(err));
    }
    Ok(())
}

#[async_trait]
impl MediaStore for LibraryFiles {
    async fn is_local_file(&self, path: &Path) -> bool {
        tokio::fs::metadata(path)
            .await
            .is_ok_and(|meta| meta.is_file())
    }

    async fn inspect_local_file(
        &self,
        path: &Path,
        header_len: usize,
    ) -> Result<Option<(u64, Vec<u8>)>> {
        let Ok(file) = tokio::fs::File::open(path).await else {
            return Ok(None);
        };
        let meta = file.metadata().await.map_err(DomainError::storage)?;
        if !meta.is_file() {
            return Ok(None);
        }
        let mut header = Vec::with_capacity(header_len);
        file.take(header_len as u64)
            .read_to_end(&mut header)
            .await
            .map_err(DomainError::storage)?;
        Ok(Some((meta.len(), header)))
    }

    async fn store_original(&self, video: VideoId, source: &Path) -> Result<String> {
        let extension = source
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .filter(|ext| ext.len() <= 8 && ext.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or_else(|| "bin".into());
        let file_name = format!("original.{extension}");
        let dir = self.video_dir(video);
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(DomainError::storage)?;
        let target = dir.join(&file_name);

        // Copy atomically instead of hard-linking so edits to the user's source file never
        // desynchronise the library's original from its derived proxy, peaks, or notes.
        copy_atomically(source, &target, &file_name).await?;
        Ok(format!("media/{video}/{file_name}"))
    }

    async fn derived(&self, video: VideoId, file_name: &str) -> Result<(String, PathBuf)> {
        plain_name(file_name)?;
        let dir = self.video_dir(video);
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(DomainError::storage)?;
        Ok((format!("media/{video}/{file_name}"), dir.join(file_name)))
    }

    async fn store_file(&self, video: VideoId, source: &Path, file_name: &str) -> Result<String> {
        let (relative, target) = self.derived(video, file_name).await?;
        // Copied aside, then renamed: a reader never sees half a file, and a failed copy
        // leaves the old one.
        copy_atomically(source, &target, file_name).await?;
        Ok(relative)
    }

    async fn remove_file(&self, video: VideoId, file_name: &str) -> Result<()> {
        plain_name(file_name)?;
        match tokio::fs::remove_file(self.video_dir(video).join(file_name)).await {
            Err(err) if err.kind() != ErrorKind::NotFound => Err(DomainError::storage(err)),
            _ => Ok(()),
        }
    }

    fn resolve(&self, relative: &str) -> Result<PathBuf> {
        let path = Path::new(relative);
        let inside = !path.as_os_str().is_empty()
            && path
                .components()
                .all(|component| matches!(component, Component::Normal(_)));
        if !inside {
            return Err(DomainError::Invalid(format!(
                "media path outside the library: {relative}"
            )));
        }
        Ok(self.root.join(path))
    }

    async fn artifact_dir(&self, video: VideoId, name: &str) -> Result<(String, PathBuf)> {
        plain_name(name)?;
        let dir = self.artifacts_dir(video).join(name);
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(DomainError::storage)?;
        Ok((format!("artifacts/{video}/{name}"), dir))
    }

    async fn write_artifact(
        &self,
        video: VideoId,
        name: &str,
        file_name: &str,
        bytes: &[u8],
    ) -> Result<String> {
        plain_name(file_name)?;
        let (relative, dir) = self.artifact_dir(video, name).await?;
        let target = dir.join(file_name);
        // Written aside, then renamed: a reader never sees half a file.
        let partial = partial_path(&target, file_name);
        if let Err(err) = tokio::fs::write(&partial, bytes).await {
            let _ = tokio::fs::remove_file(&partial).await;
            return Err(DomainError::storage(err));
        }
        if let Err(err) = tokio::fs::rename(&partial, &target).await {
            let _ = tokio::fs::remove_file(&partial).await;
            return Err(DomainError::storage(err));
        }
        Ok(format!("{relative}/{file_name}"))
    }

    async fn remove_artifact_dir(&self, video: VideoId, name: &str) -> Result<()> {
        plain_name(name)?;
        remove_dir(&self.artifacts_dir(video).join(name)).await
    }

    async fn remove_all(&self, video: VideoId) -> Result<()> {
        remove_dir(&self.video_dir(video)).await?;
        remove_dir(&self.artifacts_dir(video)).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stores_originals_under_the_video_folder() {
        let library = tempfile::tempdir().unwrap();
        let files = LibraryFiles::new(library.path());
        let source = library.path().join("Clip.MP4");
        std::fs::write(&source, b"not really a video").unwrap();
        let video = VideoId::new();

        let relative = files.store_original(video, &source).await.unwrap();

        assert_eq!(relative, format!("media/{video}/original.mp4"));
        let stored = files.resolve(&relative).unwrap();
        assert_eq!(std::fs::read(&stored).unwrap(), b"not really a video");
        // Modifying the user's file afterward must not mutate the library copy.
        std::fs::write(&source, b"mutated by user").unwrap();
        assert_eq!(
            std::fs::read(&stored).unwrap(),
            b"not really a video",
            "stored original is an independent copy, not a hard link"
        );
        std::fs::remove_file(&source).unwrap();
        assert!(
            files.resolve(&relative).unwrap().exists(),
            "the copy outlives the source"
        );
        let dir_entries: Vec<_> = std::fs::read_dir(stored.parent().unwrap())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(dir_entries, ["original.mp4"]);
    }

    #[tokio::test]
    async fn odd_extensions_become_bin() {
        let library = tempfile::tempdir().unwrap();
        let files = LibraryFiles::new(library.path());
        let source = library.path().join("clip.mp4;rm -rf");
        std::fs::write(&source, b"x").unwrap();
        let relative = files.store_original(VideoId::new(), &source).await.unwrap();
        assert!(relative.ends_with("original.bin"));
    }

    #[test]
    fn refuses_paths_that_leave_the_library() {
        let files = LibraryFiles::new("library");
        assert!(files.resolve("media/x/original.mp4").is_ok());
        for bad in [
            "../secret.txt",
            "media/../../x",
            "/etc/passwd",
            "C:\\Windows",
            "",
        ] {
            assert!(files.resolve(bad).is_err(), "{bad} should be refused");
        }
    }

    #[tokio::test]
    async fn files_are_copied_in_replaced_and_removed() {
        let library = tempfile::tempdir().unwrap();
        let files = LibraryFiles::new(library.path());
        let video = VideoId::new();
        let source = library.path().join("score.pdf");
        std::fs::write(&source, b"%PDF-1.4 first").unwrap();

        let relative = files
            .store_file(video, &source, "sheet-music.pdf")
            .await
            .unwrap();
        assert_eq!(relative, format!("media/{video}/sheet-music.pdf"));
        let stored = files.resolve(&relative).unwrap();
        std::fs::write(&source, b"%PDF-1.7 second").unwrap();
        assert_eq!(
            std::fs::read(&stored).unwrap(),
            b"%PDF-1.4 first",
            "a copy, not a link"
        );

        files
            .store_file(video, &source, "sheet-music.pdf")
            .await
            .unwrap();
        assert_eq!(std::fs::read(&stored).unwrap(), b"%PDF-1.7 second");
        assert!(
            files
                .store_file(
                    video,
                    &library.path().join("missing.pdf"),
                    "sheet-music.pdf"
                )
                .await
                .is_err()
        );
        assert_eq!(
            std::fs::read(&stored).unwrap(),
            b"%PDF-1.7 second",
            "a failed copy keeps the old file"
        );
        assert!(
            files
                .store_file(video, &source, "../escape.pdf")
                .await
                .is_err()
        );

        files.remove_file(video, "sheet-music.pdf").await.unwrap();
        assert!(!stored.exists());
        files.remove_file(video, "sheet-music.pdf").await.unwrap();
    }

    #[tokio::test]
    async fn artifact_folders_are_made_removed_and_go_with_the_video() {
        let library = tempfile::tempdir().unwrap();
        let files = LibraryFiles::new(library.path());
        let video = VideoId::new();
        let (relative, dir) = files.artifact_dir(video, "job-1").await.unwrap();
        assert_eq!(relative, format!("artifacts/{video}/job-1"));
        assert!(dir.is_dir());
        std::fs::write(dir.join("notes.json"), b"{}").unwrap();
        assert_eq!(
            files.resolve(&format!("{relative}/notes.json")).unwrap(),
            dir.join("notes.json")
        );

        let written = files
            .write_artifact(video, "edit-1", "notes.json", b"{\"notes\": []}")
            .await
            .unwrap();
        assert_eq!(written, format!("artifacts/{video}/edit-1/notes.json"));
        let file = files.resolve(&written).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"{\"notes\": []}");
        assert_eq!(
            std::fs::read_dir(file.parent().unwrap()).unwrap().count(),
            1
        );
        assert!(
            files
                .write_artifact(video, "edit-1", "../x.json", b"")
                .await
                .is_err()
        );

        files.remove_artifact_dir(video, "job-1").await.unwrap();
        assert!(!dir.exists());
        files.remove_artifact_dir(video, "job-1").await.unwrap();

        let (_, kept) = files.artifact_dir(video, "job-2").await.unwrap();
        files.remove_all(video).await.unwrap();
        assert!(!kept.exists());
        assert!(files.artifact_dir(video, "../escape").await.is_err());
    }

    #[tokio::test]
    async fn removing_media_is_idempotent() {
        let library = tempfile::tempdir().unwrap();
        let files = LibraryFiles::new(library.path());
        let source = library.path().join("clip.mp4");
        std::fs::write(&source, b"x").unwrap();
        let video = VideoId::new();
        files.store_original(video, &source).await.unwrap();

        files.remove_all(video).await.unwrap();
        files.remove_all(video).await.unwrap();
        assert!(
            !library
                .path()
                .join("media")
                .join(video.to_string())
                .exists()
        );
    }
}
