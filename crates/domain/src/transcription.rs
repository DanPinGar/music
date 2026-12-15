//! Transcribing a video: the port of the analysis engine and the use cases around it.
//!
//! A transcription is a job: queued, then run by the engine, which writes its files into a
//! folder of the video's artifacts. When it ends well, the files become artifacts and the notes
//! the video's newest revision; when it fails or is cancelled, the folder goes.

use std::path::Path;

use async_trait::async_trait;

use crate::job::{queue_job, run_job};
use crate::{
    Artifact, ArtifactKind, ArtifactRepository, Author, Job, JobError, JobErrorCode, JobId,
    JobKind, JobRepository, MediaStore, NoteRevision, NoteRevisionRepository, NoteSet, Result,
    RevisionParent, TranscriptionParams, VideoId, VideoRepository,
};

/// What the engine needs to transcribe a video.
#[derive(Debug, Clone, Copy)]
pub struct TranscriptionRequest<'a> {
    pub job: JobId,
    /// The video's original file: every frame, as downloaded.
    pub video_file: &'a Path,
    /// A folder for the engine's files.
    pub out_dir: &'a Path,
    pub params: TranscriptionParams,
}

/// The files a transcription wrote into its folder, and what made them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TranscriptionFiles {
    /// File names inside the folder: a `keyboard/v1` document (none when the notes come from
    /// the sound alone, the picture having no keyboard), a `notes/v1` one and a `pedals/v1`
    /// one (when the sound gave them).
    pub keyboard: Option<String>,
    pub notes: String,
    pub pedals: Option<String>,
    /// The engine and its version, as `segno-engine 0.1.0`.
    pub producer: String,
}

/// Port: the analysis engine.
#[async_trait]
pub trait Transcriber: Send + Sync {
    /// Transcribes a video, reporting each stage's name and the whole job's progress (0 to 1).
    /// Dropping the future stops the engine.
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> std::result::Result<TranscriptionFiles, JobError>;
}

/// What running a transcription needs.
#[derive(Clone, Copy)]
pub struct TranscriptionContext<'a> {
    pub videos: &'a dyn VideoRepository,
    pub jobs: &'a dyn JobRepository,
    pub artifacts: &'a dyn ArtifactRepository,
    pub revisions: &'a dyn NoteRevisionRepository,
    pub store: &'a dyn MediaStore,
    pub transcriber: &'a dyn Transcriber,
}

/// Queues a transcription of a video. Fails with [`DomainError::Invalid`] while the video is
/// not ready to play, and with [`DomainError::Conflict`] if a transcription of it is queued or
/// running already.
///
/// [`DomainError::Invalid`]: crate::DomainError::Invalid
/// [`DomainError::Conflict`]: crate::DomainError::Conflict
pub async fn queue_transcription(
    videos: &dyn VideoRepository,
    jobs: &dyn JobRepository,
    video: VideoId,
    params: TranscriptionParams,
) -> Result<Job> {
    let busy = "the video is already being transcribed";
    queue_job(videos, jobs, video, JobKind::Transcription, busy, |video| {
        Job::transcription(video, params)
    })
    .await
}

/// Runs a queued transcription to its end and returns the job as it ended: done, failed (the
/// job says why) or cancelled (its video was deleted meanwhile). A job already finished, as
/// one cancelled while queued, is returned as it is.
pub async fn run_transcription(
    context: TranscriptionContext<'_>,
    id: JobId,
    progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
) -> Result<Job> {
    run_job(context.videos, context.jobs, id, |job| async move {
        transcribe_into_revision(context, &job, progress)
            .await
            .map(|_| ())
    })
    .await
}

async fn transcribe_into_revision(
    context: TranscriptionContext<'_>,
    job: &Job,
    progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
) -> std::result::Result<NoteRevision, JobError> {
    let video = context.videos.get(job.video).await?;
    let media = video.media_file.as_deref().ok_or_else(|| {
        JobError::new(JobErrorCode::UnreadableVideo, "the video has no media file")
    })?;
    let video_file = context.store.resolve(media)?;
    let folder = job.id.to_string();
    let (relative, out_dir) = context.store.artifact_dir(video.id, &folder).await?;

    let result = async {
        let request = TranscriptionRequest {
            job: job.id,
            video_file: &video_file,
            out_dir: &out_dir,
            params: job.params,
        };
        let files = context.transcriber.transcribe(request, progress).await?;
        let artifact = |kind, schema, file: &str| {
            Artifact::new(
                video.id,
                kind,
                schema,
                &files.producer,
                Some(job.id),
                format!("{relative}/{file}"),
            )
        };
        let keyboard = files
            .keyboard
            .as_deref()
            .map(|file| artifact(ArtifactKind::Keyboard, Artifact::KEYBOARD_SCHEMA, file));
        let notes = artifact(ArtifactKind::Notes, NoteSet::V1, &files.notes);
        let pedals = files
            .pedals
            .as_deref()
            .map(|file| artifact(ArtifactKind::Pedals, Artifact::PEDALS_SCHEMA, file));
        let notes_id = notes.id;
        let keyboard_id = keyboard.as_ref().map(|keyboard| keyboard.id);
        let mut to_commit = Vec::with_capacity(3);
        if let Some(keyboard) = keyboard {
            to_commit.push(keyboard);
        }
        to_commit.push(notes);
        if let Some(pedals) = pedals {
            to_commit.push(pedals);
        }
        let revision = context
            .revisions
            .commit_revision(
                video.id,
                &to_commit,
                Author::Auto,
                notes_id,
                keyboard_id,
                RevisionParent::Latest,
            )
            .await?;
        Ok(revision)
    }
    .await;
    if result.is_err() {
        // Nothing of a failed run is kept.
        let _ = context.store.remove_artifact_dir(video.id, &folder).await;
    }
    result
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::fakes::{Artifacts, Jobs, Revisions, Store, Videos};
    use crate::job::{cancel_job, resume_jobs};
    use crate::{DomainError, JobStatus, Video, VideoSource, VideoStatus};

    /// Answers like the engine: progress, then its files, or a failure.
    struct Engine {
        fail: Option<JobError>,
        asked: Mutex<Vec<TranscriptionParams>>,
        /// Whether the picture has a keyboard (if not, the notes are the sound's).
        keyboard: bool,
    }

    impl Engine {
        fn working() -> Self {
            Self {
                fail: None,
                asked: Mutex::default(),
                keyboard: true,
            }
        }

        fn failing(error: JobError) -> Self {
            Self {
                fail: Some(error),
                ..Self::working()
            }
        }
    }

    #[async_trait]
    impl Transcriber for Engine {
        async fn transcribe(
            &self,
            request: TranscriptionRequest<'_>,
            progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
        ) -> std::result::Result<TranscriptionFiles, JobError> {
            self.asked.lock().unwrap().push(request.params);
            progress("frames", 0.5);
            if let Some(error) = &self.fail {
                return Err(error.clone());
            }
            Ok(TranscriptionFiles {
                keyboard: self.keyboard.then(|| "keyboard.json".into()),
                notes: "notes.json".into(),
                pedals: Some("pedals.json".into()),
                producer: "segno-engine 0.1.0".into(),
            })
        }
    }

    struct World {
        videos: Videos,
        jobs: Jobs,
        artifacts: Artifacts,
        revisions: Revisions,
        store: Store,
        video: Video,
    }

    impl World {
        fn new() -> Self {
            let mut video = Video::new_importing(VideoSource::File, "Passwonky", None).unwrap();
            video.status = VideoStatus::Ready;
            video.media_file = Some(format!("media/{}/original.mp4", video.id));
            let videos = Videos::default();
            videos.saved.lock().unwrap().push(video.clone());
            let artifacts = Artifacts::default();
            let revisions = Revisions::sharing(&artifacts);
            Self {
                videos,
                jobs: Jobs::default(),
                artifacts,
                revisions,
                store: Store::default(),
                video,
            }
        }

        fn context<'a>(&'a self, engine: &'a Engine) -> TranscriptionContext<'a> {
            TranscriptionContext {
                videos: &self.videos,
                jobs: &self.jobs,
                artifacts: &self.artifacts,
                revisions: &self.revisions,
                store: &self.store,
                transcriber: engine,
            }
        }

        async fn queue(&self) -> Job {
            queue_transcription(
                &self.videos,
                &self.jobs,
                self.video.id,
                TranscriptionParams::default(),
            )
            .await
            .unwrap()
        }
    }

    #[tokio::test]
    async fn a_transcription_becomes_the_newest_revision_of_the_notes() {
        let world = World::new();
        let engine = Engine::working();
        let job = world.queue().await;
        let heard = Mutex::new(Vec::new());
        let progress =
            |stage: &str, done: f64| heard.lock().unwrap().push((stage.to_owned(), done));

        let ended = run_transcription(world.context(&engine), job.id, &progress)
            .await
            .unwrap();

        assert_eq!(ended.status, JobStatus::Done);
        assert_eq!(*heard.lock().unwrap(), [("frames".to_owned(), 0.5)]);
        let revision = world
            .revisions
            .latest_revision(world.video.id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!((revision.number, revision.author), (1, Author::Auto));
        let notes = world.artifacts.get_artifact(revision.notes).await.unwrap();
        assert_eq!(
            notes.path,
            format!("artifacts/{}/{}/notes.json", world.video.id, job.id)
        );
        assert_eq!(
            (notes.schema.as_str(), notes.producer.as_str()),
            ("notes/v1", "segno-engine 0.1.0")
        );
        assert_eq!(notes.job, Some(job.id));
        assert!(revision.keyboard.is_some());
        let pedals = world.artifacts.saved.lock().unwrap().clone();
        assert!(
            pedals
                .iter()
                .any(|artifact| artifact.kind == ArtifactKind::Pedals
                    && artifact.schema == "pedals/v1"
                    && artifact.path.ends_with("/pedals.json"))
        );

        // Transcribing again makes the next revision, after the first.
        let again = world.queue().await;
        run_transcription(world.context(&engine), again.id, &|_, _| {})
            .await
            .unwrap();
        let second = world
            .revisions
            .latest_revision(world.video.id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!((second.number, second.parent), (2, Some(revision.id)));
    }

    #[tokio::test]
    async fn notes_heard_without_a_keyboard_make_a_revision_without_one() {
        let world = World::new();
        let engine = Engine {
            keyboard: false,
            ..Engine::working()
        };
        let job = world.queue().await;
        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(ended.status, JobStatus::Done);
        let revision = world
            .revisions
            .latest_revision(world.video.id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(revision.keyboard, None);
    }

    #[tokio::test]
    async fn a_failure_is_kept_on_the_job_and_nothing_else() {
        let world = World::new();
        let engine = Engine::failing(JobError::new(
            JobErrorCode::NoKeyboard,
            "no rows of white keys",
        ));
        let job = world.queue().await;

        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();

        assert_eq!(ended.status, JobStatus::Failed);
        assert_eq!(ended.error.unwrap().code, JobErrorCode::NoKeyboard);
        assert_eq!(
            world.jobs.get_job(job.id).await.unwrap().status,
            JobStatus::Failed
        );
        assert!(
            world
                .revisions
                .latest_revision(world.video.id)
                .await
                .unwrap()
                .is_none()
        );
        assert_eq!(
            *world.store.removed_artifacts.lock().unwrap(),
            [job.id.to_string()]
        );
    }

    #[tokio::test]
    async fn one_transcription_at_a_time_per_video() {
        let world = World::new();
        world.queue().await;
        let again = queue_transcription(
            &world.videos,
            &world.jobs,
            world.video.id,
            TranscriptionParams::default(),
        )
        .await;
        assert!(matches!(again, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn a_video_still_importing_cannot_be_transcribed() {
        let world = World::new();
        let mut video = world.video.clone();
        video.status = VideoStatus::Importing;
        world.videos.update(&video).await.unwrap();
        let queued = queue_transcription(
            &world.videos,
            &world.jobs,
            video.id,
            TranscriptionParams::default(),
        )
        .await;
        assert!(matches!(queued, Err(DomainError::Invalid(_))));
    }

    #[tokio::test]
    async fn the_params_reach_the_engine() {
        let world = World::new();
        let engine = Engine::working();
        let params = TranscriptionParams {
            lowest_key: Some(36),
        };
        let job = queue_transcription(&world.videos, &world.jobs, world.video.id, params)
            .await
            .unwrap();
        run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(*engine.asked.lock().unwrap(), [params]);
    }

    #[tokio::test]
    async fn a_job_cancelled_while_queued_does_not_run() {
        let world = World::new();
        let engine = Engine::working();
        let job = world.queue().await;
        let cancelled = cancel_job(&world.jobs, &world.store, job.id).await.unwrap();
        assert_eq!(cancelled.status, JobStatus::Cancelled);

        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(ended.status, JobStatus::Cancelled);
        assert!(engine.asked.lock().unwrap().is_empty());
        let twice = cancel_job(&world.jobs, &world.store, job.id).await;
        assert!(matches!(twice, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn a_job_stopped_while_the_engine_runs_ends_cancelled() {
        let world = World::new();
        let engine = Engine::failing(JobError::new(JobErrorCode::Cancelled, "stopped"));
        let job = world.queue().await;
        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!((ended.status, ended.error), (JobStatus::Cancelled, None));
        assert_eq!(
            *world.store.removed_artifacts.lock().unwrap(),
            [job.id.to_string()]
        );
    }

    #[tokio::test]
    async fn the_job_of_a_deleted_video_is_cancelled() {
        let world = World::new();
        let engine = Engine::working();
        let job = world.queue().await;
        world.videos.delete(world.video.id).await.unwrap();
        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(ended.status, JobStatus::Cancelled);
    }

    #[tokio::test]
    async fn interrupted_jobs_go_back_to_the_queue() {
        let world = World::new();
        let mut job = world.queue().await;
        job.start();
        world.jobs.update_job(&job).await.unwrap();

        let resumed = resume_jobs(&world.jobs).await.unwrap();
        assert_eq!(resumed.len(), 1);
        assert_eq!(resumed[0].status, JobStatus::Queued);
        assert_eq!(
            world.jobs.get_job(job.id).await.unwrap().status,
            JobStatus::Queued
        );
    }

    #[tokio::test]
    async fn concurrent_user_save_does_not_abort_transcription() {
        use std::sync::Arc;

        struct RacingEngine {
            videos: Arc<Videos>,
            artifacts: Arc<Artifacts>,
            revisions: Arc<Revisions>,
            store: Arc<Store>,
            video_id: VideoId,
        }

        #[async_trait]
        impl Transcriber for RacingEngine {
            async fn transcribe(
                &self,
                _: TranscriptionRequest<'_>,
                _: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
            ) -> std::result::Result<TranscriptionFiles, JobError> {
                // User saves a manual revision while the engine is running.
                let edit_ctx = crate::editing::EditContext {
                    videos: self.videos.as_ref(),
                    artifacts: self.artifacts.as_ref(),
                    revisions: self.revisions.as_ref(),
                    store: self.store.as_ref(),
                };
                crate::editing::save_notes(edit_ctx, self.video_id, None, vec![])
                    .await
                    .unwrap();
                Ok(TranscriptionFiles {
                    keyboard: Some("keyboard.json".into()),
                    notes: "notes.json".into(),
                    pedals: Some("pedals.json".into()),
                    producer: "segno-engine 0.1.0".into(),
                })
            }
        }

        let mut video = Video::new_importing(VideoSource::File, "Passwonky", None).unwrap();
        video.status = VideoStatus::Ready;
        video.media_file = Some(format!("media/{}/original.mp4", video.id));
        let videos = Arc::new(Videos::default());
        videos.saved.lock().unwrap().push(video.clone());
        let jobs = Jobs::default();
        let artifacts = Arc::new(Artifacts::default());
        let revisions = Arc::new(Revisions::sharing(&artifacts));
        let store = Arc::new(Store::default());

        let job = queue_transcription(
            videos.as_ref(),
            &jobs,
            video.id,
            TranscriptionParams::default(),
        )
        .await
        .unwrap();
        let engine = RacingEngine {
            videos: videos.clone(),
            artifacts: artifacts.clone(),
            revisions: revisions.clone(),
            store: store.clone(),
            video_id: video.id,
        };
        let context = TranscriptionContext {
            videos: videos.as_ref(),
            jobs: &jobs,
            artifacts: artifacts.as_ref(),
            revisions: revisions.as_ref(),
            store: store.as_ref(),
            transcriber: &engine,
        };

        let ended = run_transcription(context, job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(ended.status, JobStatus::Done);
        let latest = revisions.latest_revision(video.id).await.unwrap().unwrap();
        assert_eq!((latest.number, latest.author), (2, Author::Auto));
        assert!(latest.parent.is_some());
    }
}
