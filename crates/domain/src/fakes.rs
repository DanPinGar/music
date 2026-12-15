//! In-memory stand-ins for the ports, for the domain's tests.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;

use crate::{
    Artifact, ArtifactId, ArtifactKind, ArtifactRepository, Author, DomainError, DownloadDetails,
    DownloadResult, Job, JobId, JobKind, JobRepository, Marker, MarkerId, MarkerRepository,
    MediaInfo, MediaProbe, MediaStore, NoteRevision, NoteRevisionRepository, PreparationFiles,
    Result, RevisionParent, Video, VideoId, VideoRepository, VideoStatus,
};

#[derive(Default)]
pub struct Jobs {
    pub saved: Mutex<Vec<Job>>,
}

#[async_trait]
impl JobRepository for Jobs {
    async fn insert_job(&self, job: &Job) -> Result<()> {
        self.saved.lock().unwrap().push(job.clone());
        Ok(())
    }
    async fn update_job(&self, job: &Job) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved.iter_mut().find(|j| j.id == job.id).unwrap();
        *slot = job.clone();
        Ok(())
    }
    async fn get_job(&self, id: JobId) -> Result<Job> {
        self.saved
            .lock()
            .unwrap()
            .iter()
            .find(|job| job.id == id)
            .cloned()
            .ok_or(DomainError::NotFound {
                entity: "job",
                id: id.to_string(),
            })
    }
    async fn jobs_of(&self, video: VideoId) -> Result<Vec<Job>> {
        let mut jobs: Vec<Job> = self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|job| job.video == video)
            .cloned()
            .collect();
        jobs.reverse();
        Ok(jobs)
    }
    async fn latest_jobs(&self, kind: JobKind) -> Result<Vec<Job>> {
        let mut latest: Vec<Job> = Vec::new();
        for job in self.saved.lock().unwrap().iter().rev() {
            if job.kind == kind && !latest.iter().any(|kept| kept.video == job.video) {
                latest.push(job.clone());
            }
        }
        Ok(latest)
    }
    async fn unfinished_jobs(&self) -> Result<Vec<Job>> {
        Ok(self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|job| !job.status.is_finished())
            .cloned()
            .collect())
    }
}

#[derive(Default)]
pub struct Artifacts {
    pub saved: Arc<Mutex<Vec<Artifact>>>,
}

#[async_trait]
impl ArtifactRepository for Artifacts {
    async fn insert_artifact(&self, artifact: &Artifact) -> Result<()> {
        self.saved.lock().unwrap().push(artifact.clone());
        Ok(())
    }
    async fn insert_artifacts(&self, artifacts: &[Artifact]) -> Result<()> {
        self.saved.lock().unwrap().extend(artifacts.iter().cloned());
        Ok(())
    }
    async fn get_artifact(&self, id: ArtifactId) -> Result<Artifact> {
        self.saved
            .lock()
            .unwrap()
            .iter()
            .find(|artifact| artifact.id == id)
            .cloned()
            .ok_or(DomainError::NotFound {
                entity: "artifact",
                id: id.to_string(),
            })
    }
    async fn latest_artifact(
        &self,
        video: VideoId,
        kind: ArtifactKind,
    ) -> Result<Option<Artifact>> {
        Ok(self
            .saved
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find(|artifact| artifact.video == video && artifact.kind == kind)
            .cloned())
    }
}

#[derive(Default)]
pub struct Revisions {
    pub saved: Mutex<Vec<NoteRevision>>,
    pub artifacts: Arc<Mutex<Vec<Artifact>>>,
}

impl Revisions {
    pub fn sharing(artifacts: &Artifacts) -> Self {
        Self {
            saved: Mutex::default(),
            artifacts: artifacts.saved.clone(),
        }
    }
}

#[async_trait]
impl NoteRevisionRepository for Revisions {
    async fn insert_revision(&self, revision: &NoteRevision) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        if saved
            .iter()
            .any(|r| r.video == revision.video && r.number == revision.number)
        {
            return Err(DomainError::Conflict("revision number taken".into()));
        }
        saved.push(revision.clone());
        Ok(())
    }
    async fn commit_revision(
        &self,
        video: VideoId,
        artifacts: &[Artifact],
        author: Author,
        notes: ArtifactId,
        keyboard: Option<ArtifactId>,
        parent: RevisionParent,
    ) -> Result<NoteRevision> {
        let mut saved = self.saved.lock().unwrap();
        let latest = saved
            .iter()
            .filter(|revision| revision.video == video)
            .max_by_key(|revision| revision.number)
            .cloned();
        let effective_keyboard = match parent {
            RevisionParent::Latest => keyboard,
            RevisionParent::Expected(expected) => {
                let newest = latest.as_ref().map(|r| r.number);
                if expected != newest {
                    return Err(DomainError::Conflict(match newest {
                        Some(newest) => format!(
                            "the notes have changed since they were opened: revision {newest} is newer"
                        ),
                        None => "the video has no notes to edit".into(),
                    }));
                }
                keyboard.or_else(|| latest.as_ref().and_then(|r| r.keyboard))
            }
        };
        let revision =
            NoteRevision::after(latest.as_ref(), video, author, notes, effective_keyboard);
        self.artifacts
            .lock()
            .unwrap()
            .extend(artifacts.iter().cloned());
        saved.push(revision.clone());
        Ok(revision)
    }
    async fn latest_revision(&self, video: VideoId) -> Result<Option<NoteRevision>> {
        Ok(self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|revision| revision.video == video)
            .max_by_key(|revision| revision.number)
            .cloned())
    }
    async fn revisions_of(&self, video: VideoId) -> Result<Vec<(NoteRevision, String)>> {
        let artifacts = self.artifacts.lock().unwrap();
        let mut revisions: Vec<(NoteRevision, String)> = self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|revision| revision.video == video)
            .map(|revision| {
                let producer = artifacts
                    .iter()
                    .find(|artifact| artifact.id == revision.notes)
                    .map(|artifact| artifact.producer.clone())
                    .unwrap_or_default();
                (revision.clone(), producer)
            })
            .collect();
        revisions.sort_by_key(|(revision, _)| std::cmp::Reverse(revision.number));
        Ok(revisions)
    }
    async fn get_revision(&self, video: VideoId, number: u32) -> Result<NoteRevision> {
        self.saved
            .lock()
            .unwrap()
            .iter()
            .find(|revision| revision.video == video && revision.number == number)
            .cloned()
            .ok_or(DomainError::NotFound {
                entity: "note revision",
                id: number.to_string(),
            })
    }
    async fn latest_revision_numbers(&self) -> Result<Vec<(VideoId, u32)>> {
        let mut latest: Vec<(VideoId, u32)> = Vec::new();
        for revision in self.saved.lock().unwrap().iter() {
            match latest
                .iter_mut()
                .find(|(video, _)| *video == revision.video)
            {
                Some(slot) => slot.1 = slot.1.max(revision.number),
                None => latest.push((revision.video, revision.number)),
            }
        }
        Ok(latest)
    }
}

#[derive(Default)]
pub struct Videos {
    pub saved: Mutex<Vec<Video>>,
    /// Inserts fail, as with a full disk.
    pub fail: bool,
}

#[async_trait]
impl VideoRepository for Videos {
    async fn list(&self) -> Result<Vec<Video>> {
        Ok(self.saved.lock().unwrap().clone())
    }
    async fn get(&self, id: VideoId) -> Result<Video> {
        self.saved
            .lock()
            .unwrap()
            .iter()
            .find(|v| v.id == id)
            .cloned()
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })
    }
    async fn find_by_source_url(&self, source_url: &str) -> Result<Option<Video>> {
        Ok(self
            .saved
            .lock()
            .unwrap()
            .iter()
            .find(|v| v.source_url.as_deref() == Some(source_url))
            .cloned())
    }
    async fn insert(&self, video: &Video) -> Result<()> {
        if self.fail {
            return Err(DomainError::storage(std::io::Error::other("disk full")));
        }
        let mut saved = self.saved.lock().unwrap();
        if let Some(url) = &video.source_url
            && saved
                .iter()
                .any(|v| v.source_url.as_deref() == Some(url.as_str()))
        {
            return Err(DomainError::Conflict(
                "a video with this source URL already exists".into(),
            ));
        }
        saved.push(video.clone());
        Ok(())
    }
    async fn update(&self, video: &Video) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == video.id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: video.id.to_string(),
            })?;
        *slot = video.clone();
        Ok(())
    }
    async fn update_details(&self, video: &Video) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == video.id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: video.id.to_string(),
            })?;
        slot.title = video.title.clone();
        slot.artist = video.artist.clone();
        slot.year = video.year;
        slot.movement = video.movement.clone();
        slot.style = video.style.clone();
        slot.key = video.key.clone();
        slot.other_keys = video.other_keys.clone();
        slot.tags = video.tags.clone();
        slot.updated_at = video.updated_at;
        Ok(())
    }
    async fn set_sheet_music(
        &self,
        id: VideoId,
        file: Option<&str>,
        source: Option<&str>,
    ) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        slot.sheet_music_file = file.map(str::to_owned);
        slot.sheet_music_source = source.map(str::to_owned);
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_preparation_files(&self, id: VideoId, files: &PreparationFiles) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        if let Some(ref f) = files.peaks_file {
            slot.peaks_file = Some(f.clone());
        }
        if let Some(ref f) = files.attacks_file {
            slot.attacks_file = Some(f.clone());
        }
        if let Some(ref f) = files.proxy_file {
            slot.proxy_file = Some(f.clone());
        }
        if let Some(ref f) = files.thumbnails_file {
            slot.thumbnails_file = Some(f.clone());
        }
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_preparation_error(&self, id: VideoId, error: Option<&str>) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        slot.preparation_error = error.map(str::to_owned);
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_download_details(&self, id: VideoId, details: &DownloadDetails) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        if let Some(ref title) = details.title
            && slot.title == details.initial_title
        {
            slot.title = title.clone();
        }
        if slot.artist.is_none() {
            slot.artist = details.artist.clone();
        }
        slot.channel = details.channel.clone();
        if let Some(duration_ms) = details.duration_ms {
            slot.duration_ms = Some(duration_ms);
        }
        slot.status = VideoStatus::Importing;
        slot.import_error = None;
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_download_result(&self, id: VideoId, result: &DownloadResult) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        slot.duration_ms = Some(result.duration_ms);
        slot.fps = result.fps;
        slot.width = result.width;
        slot.height = result.height;
        slot.media_file = Some(result.media_file.clone());
        slot.status = VideoStatus::Ready;
        slot.import_error = None;
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_download_failed(&self, id: VideoId, error: &str) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        slot.status = VideoStatus::Failed;
        slot.import_error = Some(error.to_owned());
        slot.media_file = None;
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn set_download_retrying(&self, id: VideoId) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or(DomainError::NotFound {
                entity: "video",
                id: id.to_string(),
            })?;
        slot.status = VideoStatus::Importing;
        slot.import_error = None;
        slot.updated_at = Utc::now();
        Ok(())
    }
    async fn delete(&self, id: VideoId) -> Result<()> {
        self.saved.lock().unwrap().retain(|video| video.id != id);
        Ok(())
    }
}

pub struct Probe(pub MediaInfo);

#[async_trait]
impl MediaProbe for Probe {
    async fn probe(&self, _: &Path) -> Result<MediaInfo> {
        Ok(self.0.clone())
    }
}

/// A 2:21 1080p60 H.264 + AAC video, like the Monk reference.
pub fn video_info() -> MediaInfo {
    MediaInfo {
        duration_ms: 141_154,
        fps: Some(60.0),
        width: Some(1920),
        height: Some(1080),
        video_codec: Some("h264".into()),
        audio_codec: Some("aac".into()),
    }
}

#[derive(Default)]
pub struct Store {
    pub removed: Mutex<Vec<VideoId>>,
    /// Artifact folders removed, by name.
    pub removed_artifacts: Mutex<Vec<String>>,
    /// Artifact files written, by library-relative path.
    pub written: Mutex<Vec<(String, Vec<u8>)>>,
    /// Files copied into the media folders, by library-relative path, with their bytes.
    pub stored: Mutex<Vec<(String, Vec<u8>)>>,
    /// Files removed from the media folders, by library-relative path.
    pub removed_files: Mutex<Vec<String>>,
}

#[async_trait]
impl MediaStore for Store {
    async fn is_local_file(&self, path: &Path) -> bool {
        path.is_file()
    }
    async fn inspect_local_file(
        &self,
        path: &Path,
        header_len: usize,
    ) -> Result<Option<(u64, Vec<u8>)>> {
        use std::io::Read;

        let Ok(mut file) = std::fs::File::open(path) else {
            return Ok(None);
        };
        let meta = file.metadata().map_err(DomainError::storage)?;
        if !meta.is_file() {
            return Ok(None);
        }
        let mut header = Vec::with_capacity(header_len);
        file.by_ref()
            .take(header_len as u64)
            .read_to_end(&mut header)
            .map_err(DomainError::storage)?;
        Ok(Some((meta.len(), header)))
    }
    async fn store_original(&self, video: VideoId, _: &Path) -> Result<String> {
        Ok(format!("media/{video}/original.mp4"))
    }
    async fn derived(&self, video: VideoId, file_name: &str) -> Result<(String, PathBuf)> {
        let relative = format!("media/{video}/{file_name}");
        Ok((relative.clone(), PathBuf::from(relative)))
    }
    async fn store_file(&self, video: VideoId, source: &Path, file_name: &str) -> Result<String> {
        let relative = format!("media/{video}/{file_name}");
        let bytes = std::fs::read(source).map_err(DomainError::storage)?;
        self.stored.lock().unwrap().push((relative.clone(), bytes));
        Ok(relative)
    }
    async fn remove_file(&self, video: VideoId, file_name: &str) -> Result<()> {
        let relative = format!("media/{video}/{file_name}");
        self.removed_files.lock().unwrap().push(relative);
        Ok(())
    }
    fn resolve(&self, relative: &str) -> Result<PathBuf> {
        Ok(PathBuf::from(relative))
    }
    async fn artifact_dir(&self, video: VideoId, name: &str) -> Result<(String, PathBuf)> {
        let relative = format!("artifacts/{video}/{name}");
        Ok((relative.clone(), PathBuf::from(relative)))
    }
    async fn write_artifact(
        &self,
        video: VideoId,
        name: &str,
        file_name: &str,
        bytes: &[u8],
    ) -> Result<String> {
        let relative = format!("artifacts/{video}/{name}/{file_name}");
        let mut written = self.written.lock().unwrap();
        written.push((relative.clone(), bytes.to_vec()));
        Ok(relative)
    }
    async fn remove_artifact_dir(&self, _: VideoId, name: &str) -> Result<()> {
        self.removed_artifacts.lock().unwrap().push(name.to_owned());
        Ok(())
    }
    async fn remove_all(&self, video: VideoId) -> Result<()> {
        self.removed.lock().unwrap().push(video);
        Ok(())
    }
}

#[derive(Default)]
pub struct Markers {
    pub saved: Mutex<Vec<Marker>>,
}

#[async_trait]
impl MarkerRepository for Markers {
    async fn list_markers(&self, video: VideoId) -> Result<Vec<Marker>> {
        let mut markers: Vec<Marker> = self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|marker| marker.video == video)
            .cloned()
            .collect();
        markers.sort_by_key(|marker| marker.start_ms);
        Ok(markers)
    }
    async fn get_marker(&self, video: VideoId, id: MarkerId) -> Result<Marker> {
        self.list_markers(video)
            .await?
            .into_iter()
            .find(|marker| marker.id == id)
            .ok_or(DomainError::NotFound {
                entity: "marker",
                id: id.to_string(),
            })
    }
    async fn insert_marker(&self, marker: &Marker) -> Result<()> {
        self.saved.lock().unwrap().push(marker.clone());
        Ok(())
    }
    async fn update_marker(&self, marker: &Marker) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        if let Some(slot) = saved.iter_mut().find(|m| m.id == marker.id) {
            *slot = marker.clone();
        }
        Ok(())
    }
    async fn delete_marker(&self, _: VideoId, id: MarkerId) -> Result<()> {
        self.saved.lock().unwrap().retain(|marker| marker.id != id);
        Ok(())
    }
}
