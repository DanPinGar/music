//! Transcribing a video: the port of the analysis engine and the use cases around it.
//!
//! A transcription is a job: queued, then run by the engine, which writes its files into a
//! folder of the video's artifacts. When it ends well, the files become artifacts and the notes
//! the video's newest revision; when it fails or is cancelled, the folder goes.

use std::path::Path;

use async_trait::async_trait;

use crate::{
    Artifact, ArtifactKind, ArtifactRepository, Author, DomainError, Job, JobError, JobErrorCode,
    JobId, JobKind, JobRepository, MediaStore, NoteRevision, NoteRevisionRepository, NoteSet,
    Result, TranscriptionParams, VideoId, VideoRepository, VideoStatus,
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
    /// File names inside the folder: a `keyboard/v1` document and a `notes/v1` one.
    pub keyboard: String,
    pub notes: String,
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
pub async fn queue_transcription(
    videos: &dyn VideoRepository,
    jobs: &dyn JobRepository,
    video: VideoId,
    params: TranscriptionParams,
) -> Result<Job> {
    let video = videos.get(video).await?;
    if video.status != VideoStatus::Ready || video.media_file.is_none() {
        return Err(DomainError::Invalid(
            "the video is not ready yet: wait for its import to finish".into(),
        ));
    }
    let busy = jobs
        .jobs_of(video.id)
        .await?
        .iter()
        .any(|job| job.kind == JobKind::Transcription && !job.status.is_finished());
    if busy {
        return Err(DomainError::Conflict(
            "the video is already being transcribed".into(),
        ));
    }
    let job = Job::transcription(video.id, params)?;
    jobs.insert_job(&job).await?;
    Ok(job)
}

/// Runs a queued transcription to its end and returns the job as it ended: done, failed (the
/// job says why) or cancelled (its video was deleted meanwhile). A job already finished, as
/// one cancelled while queued, is returned as it is.
pub async fn run_transcription(
    context: TranscriptionContext<'_>,
    id: JobId,
    progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
) -> Result<Job> {
    let mut job = context.jobs.get_job(id).await?;
    if job.status.is_finished() {
        return Ok(job);
    }
    match context.videos.get(job.video).await {
        Ok(_) => {}
        Err(DomainError::NotFound { .. }) => {
            job.cancel();
            context.jobs.update_job(&job).await?;
            return Ok(job);
        }
        Err(err) => return Err(err),
    }
    job.start();
    context.jobs.update_job(&job).await?;
    match transcribe_into_revision(context, &job, progress).await {
        Ok(_) => job.finish(),
        // Stopped while the engine ran: what it wrote is gone already.
        Err(error) if error.code == JobErrorCode::Cancelled => job.cancel(),
        Err(error) => job.fail(error),
    }
    context.jobs.update_job(&job).await?;
    Ok(job)
}

/// Marks a job cancelled and removes what it wrote. The caller stops the engine first (by
/// dropping the run). Fails with [`DomainError::Conflict`] if the job had already finished.
pub async fn cancel_transcription(
    jobs: &dyn JobRepository,
    store: &dyn MediaStore,
    id: JobId,
) -> Result<Job> {
    let mut job = jobs.get_job(id).await?;
    if job.status.is_finished() {
        return Err(DomainError::Conflict(format!(
            "the job has already {}",
            match job.status {
                crate::JobStatus::Done => "finished",
                crate::JobStatus::Failed => "failed",
                _ => "been cancelled",
            }
        )));
    }
    job.cancel();
    jobs.update_job(&job).await?;
    store
        .remove_artifact_dir(job.video, &job.id.to_string())
        .await?;
    Ok(job)
}

/// The jobs to run again after a restart, oldest first: those queued, and those that were
/// running when the app closed (back in the queue).
pub async fn resume_jobs(jobs: &dyn JobRepository) -> Result<Vec<Job>> {
    let mut resumed = Vec::new();
    for mut job in jobs.unfinished_jobs().await? {
        if job.status == crate::JobStatus::Running {
            job.requeue();
            jobs.update_job(&job).await?;
        }
        resumed.push(job);
    }
    Ok(resumed)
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
        let keyboard = artifact(
            ArtifactKind::Keyboard,
            Artifact::KEYBOARD_SCHEMA,
            &files.keyboard,
        );
        let notes = artifact(ArtifactKind::Notes, NoteSet::V1, &files.notes);
        context.artifacts.insert_artifact(&keyboard).await?;
        context.artifacts.insert_artifact(&notes).await?;
        let latest = context.revisions.latest_revision(video.id).await?;
        let revision = NoteRevision::after(
            latest.as_ref(),
            video.id,
            Author::Auto,
            notes.id,
            Some(keyboard.id),
        );
        context.revisions.insert_revision(&revision).await?;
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
    use crate::{JobStatus, Video, VideoSource};

    /// Answers like the engine: progress, then the two files, or a failure.
    struct Engine {
        fail: Option<JobError>,
        asked: Mutex<Vec<TranscriptionParams>>,
    }

    impl Engine {
        fn working() -> Self {
            Self {
                fail: None,
                asked: Mutex::default(),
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
                keyboard: "keyboard.json".into(),
                notes: "notes.json".into(),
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
            Self {
                videos,
                jobs: Jobs::default(),
                artifacts: Artifacts::default(),
                revisions: Revisions::default(),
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
    async fn a_failure_is_kept_on_the_job_and_nothing_else() {
        let world = World::new();
        let engine = Engine {
            fail: Some(JobError::new(
                JobErrorCode::NoKeyboard,
                "no rows of white keys",
            )),
            asked: Mutex::default(),
        };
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
        let cancelled = cancel_transcription(&world.jobs, &world.store, job.id)
            .await
            .unwrap();
        assert_eq!(cancelled.status, JobStatus::Cancelled);

        let ended = run_transcription(world.context(&engine), job.id, &|_, _| {})
            .await
            .unwrap();
        assert_eq!(ended.status, JobStatus::Cancelled);
        assert!(engine.asked.lock().unwrap().is_empty());
        let twice = cancel_transcription(&world.jobs, &world.store, job.id).await;
        assert!(matches!(twice, Err(DomainError::Conflict(_))));
    }

    #[tokio::test]
    async fn a_job_stopped_while_the_engine_runs_ends_cancelled() {
        let world = World::new();
        let engine = Engine {
            fail: Some(JobError::new(JobErrorCode::Cancelled, "stopped")),
            asked: Mutex::default(),
        };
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
}
