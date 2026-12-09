//! In-memory stand-ins for the ports, for the domain's tests.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use async_trait::async_trait;

use crate::{
    Artifact, ArtifactId, ArtifactKind, ArtifactRepository, DomainError, Job, JobId, JobKind,
    JobRepository, Marker, MarkerId, MarkerRepository, MediaInfo, MediaProbe, MediaStore,
    NoteRevision, NoteRevisionRepository, Result, Video, VideoId, VideoRepository,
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
    pub saved: Mutex<Vec<Artifact>>,
}

#[async_trait]
impl ArtifactRepository for Artifacts {
    async fn insert_artifact(&self, artifact: &Artifact) -> Result<()> {
        self.saved.lock().unwrap().push(artifact.clone());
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
    async fn revisions_of(&self, video: VideoId) -> Result<Vec<NoteRevision>> {
        let mut revisions: Vec<NoteRevision> = self
            .saved
            .lock()
            .unwrap()
            .iter()
            .filter(|revision| revision.video == video)
            .cloned()
            .collect();
        revisions.sort_by_key(|revision| std::cmp::Reverse(revision.number));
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
    async fn insert(&self, video: &Video) -> Result<()> {
        if self.fail {
            return Err(DomainError::storage(std::io::Error::other("disk full")));
        }
        self.saved.lock().unwrap().push(video.clone());
        Ok(())
    }
    async fn update(&self, video: &Video) -> Result<()> {
        let mut saved = self.saved.lock().unwrap();
        let slot = saved.iter_mut().find(|v| v.id == video.id).unwrap();
        *slot = video.clone();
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
