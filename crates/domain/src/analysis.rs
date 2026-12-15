//! Analyzing a video's sound: its beats and bars, and the sections they make. The port of the
//! analysis engine and the use cases around it.
//!
//! An analysis is a job, as a transcription is: queued, then run by the engine, which writes a
//! `beats/v1` and a `sections/v1` document into a folder of the video's artifacts. The newest
//! done analysis is what the player offers: a beat grid to apply and sections to mark.

use std::path::Path;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::job::{queue_job, run_job};
use crate::{
    Artifact, ArtifactKind, ArtifactRepository, BeatGrid, DomainError, Job, JobError, JobId,
    JobKind, JobRepository, MediaStore, Result, VideoId, VideoRepository,
};

/// The most beats a grid holds (as the video state's).
const MAX_BEATS: usize = 20_000;

/// What the engine needs to analyze a video.
#[derive(Debug, Clone, Copy)]
pub struct AnalysisRequest<'a> {
    pub job: JobId,
    /// The video's original file.
    pub video_file: &'a Path,
    /// A folder for the engine's files.
    pub out_dir: &'a Path,
}

/// The files an analysis wrote into its folder, and what made them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnalysisFiles {
    /// File names inside the folder: a `beats/v1` document and a `sections/v1` one.
    pub beats: String,
    pub sections: String,
    /// The engine and its version, as `segno-engine 0.1.0`.
    pub producer: String,
}

/// Port: the analysis engine.
#[async_trait]
pub trait Analyzer: Send + Sync {
    /// Analyzes a video's sound, reporting each stage's name and the whole job's progress (0 to
    /// 1). Dropping the future stops the engine.
    async fn analyze(
        &self,
        request: AnalysisRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> std::result::Result<AnalysisFiles, JobError>;
}

/// What running an analysis needs.
#[derive(Clone, Copy)]
pub struct AnalysisContext<'a> {
    pub videos: &'a dyn VideoRepository,
    pub jobs: &'a dyn JobRepository,
    pub artifacts: &'a dyn ArtifactRepository,
    pub store: &'a dyn MediaStore,
    pub analyzer: &'a dyn Analyzer,
}

/// Queues an analysis of a video. Fails with [`DomainError::Invalid`] while the video is not
/// ready to play, and with [`DomainError::Conflict`] if an analysis of it is queued or running
/// already.
pub async fn queue_analysis(
    videos: &dyn VideoRepository,
    jobs: &dyn JobRepository,
    video: VideoId,
) -> Result<Job> {
    let busy = "the video is already being analyzed";
    queue_job(videos, jobs, video, JobKind::Analysis, busy, |video| {
        Ok(Job::analysis(video))
    })
    .await
}

/// Runs a queued analysis to its end and returns the job as it ended (see
/// [`run_transcription`](crate::transcription::run_transcription)).
pub async fn run_analysis(
    context: AnalysisContext<'_>,
    id: JobId,
    progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
) -> Result<Job> {
    run_job(context.videos, context.jobs, id, |job| async move {
        analyze_into_artifacts(context, &job, progress).await
    })
    .await
}

async fn analyze_into_artifacts(
    context: AnalysisContext<'_>,
    job: &Job,
    progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
) -> std::result::Result<(), JobError> {
    let video = context.videos.get(job.video).await?;
    let media = video.media_file.as_deref().ok_or_else(|| {
        JobError::new(
            crate::JobErrorCode::UnreadableVideo,
            "the video has no media file",
        )
    })?;
    let video_file = context.store.resolve(media)?;
    let folder = job.id.to_string();
    let (relative, out_dir) = context.store.artifact_dir(video.id, &folder).await?;

    let result = async {
        let request = AnalysisRequest {
            job: job.id,
            video_file: &video_file,
            out_dir: &out_dir,
        };
        let files = context.analyzer.analyze(request, progress).await?;
        let artifacts = [
            Artifact::new(
                video.id,
                ArtifactKind::Beats,
                Artifact::BEATS_SCHEMA,
                &files.producer,
                Some(job.id),
                format!("{relative}/{}", files.beats),
            ),
            Artifact::new(
                video.id,
                ArtifactKind::Sections,
                Artifact::SECTIONS_SCHEMA,
                &files.producer,
                Some(job.id),
                format!("{relative}/{}", files.sections),
            ),
        ];
        context.artifacts.insert_artifacts(&artifacts).await?;
        Ok(())
    }
    .await;
    if result.is_err() {
        // Nothing of a failed run is kept.
        let _ = context.store.remove_artifact_dir(video.id, &folder).await;
    }
    result
}

/// A `beats/v1` document: the beats and bars of a video's sound.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BeatsDocument {
    pub schema: String,
    /// Seconds of each beat, in order.
    pub beats: Vec<f64>,
    /// The beats heard starting a bar.
    pub downbeats: Vec<f64>,
    /// The most common bar length.
    pub beats_per_bar: u32,
    /// Index in `beats` of the beat that starts bar 1.
    pub first_bar: u32,
}

impl BeatsDocument {
    /// The beats as a grid for the player, in milliseconds (the video state's), or
    /// [`DomainError::Invalid`] when there are too few to make one.
    pub fn grid(&self) -> Result<BeatGrid> {
        if self.schema != Artifact::BEATS_SCHEMA {
            return Err(DomainError::Invalid(format!(
                "not a beats document: {}",
                self.schema
            )));
        }
        let mut beats_ms: Vec<i64> = Vec::with_capacity(self.beats.len().min(MAX_BEATS));
        for &beat in &self.beats {
            let ms = (beat * 1000.0).round();
            if !ms.is_finite() || ms < 0.0 {
                return Err(DomainError::Invalid(format!("a beat at {beat} s")));
            }
            let ms = ms as i64;
            // Strictly increasing, and as many as a grid holds.
            if beats_ms.last().is_none_or(|&last| ms > last) && beats_ms.len() < MAX_BEATS {
                beats_ms.push(ms);
            }
        }
        if beats_ms.len() < 2 {
            return Err(DomainError::Invalid(
                "the sound has too few beats for a grid".into(),
            ));
        }
        Ok(BeatGrid {
            beats_ms,
            beats_per_bar: self.beats_per_bar.clamp(1, 16),
            downbeat: i32::try_from(self.first_bar).unwrap_or(0),
        })
    }

    /// The downbeats heard, in milliseconds.
    pub fn downbeats_ms(&self) -> Vec<i64> {
        self.downbeats
            .iter()
            .filter(|time| time.is_finite() && **time >= 0.0)
            .map(|time| (time * 1000.0).round() as i64)
            .collect()
    }
}

/// One section of a `sections/v1` document.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SectionPart {
    /// Seconds.
    pub start: f64,
    pub end: f64,
    /// A, B, C…: sections with the same label sound alike.
    pub label: String,
}

/// A `sections/v1` document: the sections of a piece, one after another.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SectionsDocument {
    pub schema: String,
    pub sections: Vec<SectionPart>,
}

/// A section the analysis suggests marking, in milliseconds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SuggestedSection {
    pub start_ms: i64,
    pub end_ms: i64,
    pub label: String,
}

impl SectionsDocument {
    /// The sections that make sense (starting before they end, labelled with letters), in
    /// milliseconds, or [`DomainError::Invalid`] if it is not a sections document.
    pub fn suggested(&self) -> Result<Vec<SuggestedSection>> {
        if self.schema != Artifact::SECTIONS_SCHEMA {
            return Err(DomainError::Invalid(format!(
                "not a sections document: {}",
                self.schema
            )));
        }
        Ok(self
            .sections
            .iter()
            .filter(|part| {
                part.start.is_finite()
                    && part.end.is_finite()
                    && 0.0 <= part.start
                    && part.start < part.end
                    && !part.label.is_empty()
                    && part.label.len() <= 8
                    && part.label.chars().all(|c| c.is_ascii_uppercase())
            })
            .map(|part| SuggestedSection {
                start_ms: (part.start * 1000.0).round() as i64,
                end_ms: (part.end * 1000.0).round() as i64,
                label: part.label.clone(),
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::fakes::{Artifacts, Jobs, Store, Videos};
    use crate::{JobErrorCode, JobStatus, Video, VideoSource, VideoStatus};

    struct Engine {
        fail: Option<JobError>,
        asked: Mutex<usize>,
    }

    #[async_trait]
    impl Analyzer for Engine {
        async fn analyze(
            &self,
            _: AnalysisRequest<'_>,
            progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
        ) -> std::result::Result<AnalysisFiles, JobError> {
            *self.asked.lock().unwrap() += 1;
            progress("beats", 0.5);
            if let Some(error) = &self.fail {
                return Err(error.clone());
            }
            Ok(AnalysisFiles {
                beats: "beats.json".into(),
                sections: "sections.json".into(),
                producer: "segno-engine 0.1.0".into(),
            })
        }
    }

    fn world() -> (Videos, Jobs, Artifacts, Store, Video) {
        let mut video = Video::new_importing(VideoSource::File, "Für Elise", None).unwrap();
        video.status = VideoStatus::Ready;
        video.media_file = Some(format!("media/{}/original.mp4", video.id));
        let videos = Videos::default();
        videos.saved.lock().unwrap().push(video.clone());
        (
            videos,
            Jobs::default(),
            Artifacts::default(),
            Store::default(),
            video,
        )
    }

    #[tokio::test]
    async fn an_analysis_keeps_the_beats_and_the_sections() {
        let (videos, jobs, artifacts, store, video) = world();
        let engine = Engine {
            fail: None,
            asked: Mutex::new(0),
        };
        let job = queue_analysis(&videos, &jobs, video.id).await.unwrap();
        assert_eq!(job.kind, JobKind::Analysis);
        let again = queue_analysis(&videos, &jobs, video.id).await;
        assert!(matches!(again, Err(DomainError::Conflict(_))));

        let context = AnalysisContext {
            videos: &videos,
            jobs: &jobs,
            artifacts: &artifacts,
            store: &store,
            analyzer: &engine,
        };
        let ended = run_analysis(context, job.id, &|_, _| {}).await.unwrap();
        assert_eq!(ended.status, JobStatus::Done);
        let beats = artifacts
            .latest_artifact(video.id, ArtifactKind::Beats)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (beats.schema.as_str(), beats.path),
            (
                "beats/v1",
                format!("artifacts/{}/{}/beats.json", video.id, job.id)
            )
        );
        let sections = artifacts
            .latest_artifact(video.id, ArtifactKind::Sections)
            .await
            .unwrap();
        assert!(sections.is_some_and(|sections| sections.job == Some(job.id)));
    }

    #[tokio::test]
    async fn a_failed_analysis_keeps_nothing() {
        let (videos, jobs, artifacts, store, video) = world();
        let engine = Engine {
            fail: Some(JobError::new(JobErrorCode::NoSound, "no sound")),
            asked: Mutex::new(0),
        };
        let job = queue_analysis(&videos, &jobs, video.id).await.unwrap();
        let context = AnalysisContext {
            videos: &videos,
            jobs: &jobs,
            artifacts: &artifacts,
            store: &store,
            analyzer: &engine,
        };
        let ended = run_analysis(context, job.id, &|_, _| {}).await.unwrap();
        assert_eq!(ended.status, JobStatus::Failed);
        assert_eq!(ended.error.unwrap().code, JobErrorCode::NoSound);
        assert!(artifacts.saved.lock().unwrap().is_empty());
        assert_eq!(
            *store.removed_artifacts.lock().unwrap(),
            [job.id.to_string()]
        );
    }

    #[test]
    fn beats_become_a_grid_in_milliseconds() {
        let document = BeatsDocument {
            schema: "beats/v1".into(),
            beats: vec![0.5, 1.0, 1.0004, 1.5, 2.0],
            downbeats: vec![1.0, 2.0],
            beats_per_bar: 3,
            first_bar: 1,
        };
        let grid = document.grid().unwrap();
        assert_eq!(grid.beats_ms, [500, 1000, 1500, 2000]);
        assert_eq!((grid.beats_per_bar, grid.downbeat), (3, 1));
        assert_eq!(document.downbeats_ms(), [1000, 2000]);

        let few = BeatsDocument {
            beats: vec![1.0],
            ..document.clone()
        };
        assert!(few.grid().is_err());
        let other = BeatsDocument {
            schema: "notes/v1".into(),
            ..document
        };
        assert!(other.grid().is_err());
    }

    #[test]
    fn only_sections_that_make_sense_are_suggested() {
        let part = |start: f64, end: f64, label: &str| SectionPart {
            start,
            end,
            label: label.into(),
        };
        let document = SectionsDocument {
            schema: "sections/v1".into(),
            sections: vec![
                part(0.0, 12.5, "A"),
                part(12.5, 12.5, "B"),
                part(12.5, 30.0, "b"),
                part(30.0, 41.25, "A"),
            ],
        };
        let suggested = document.suggested().unwrap();
        assert_eq!(
            suggested,
            [
                SuggestedSection {
                    start_ms: 0,
                    end_ms: 12_500,
                    label: "A".into()
                },
                SuggestedSection {
                    start_ms: 30_000,
                    end_ms: 41_250,
                    label: "A".into()
                },
            ]
        );
    }
}
