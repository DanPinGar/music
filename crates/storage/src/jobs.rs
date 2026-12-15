//! The jobs, the artifacts they make and the revisions of the notes, in the library database.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use segno_domain::{
    Artifact, ArtifactId, ArtifactKind, ArtifactRepository, Author, DomainError, Job, JobError,
    JobId, JobKind, JobRepository, NoteRevision, NoteRevisionRepository, Result, RevisionParent,
    VideoId,
};
use sqlx::FromRow;

use crate::SqliteStore;

macro_rules! job_columns {
    () => {
        "id, video_id, kind, status, params, error_code, error_message, created_at, updated_at, finished_at"
    };
}

#[derive(FromRow)]
struct JobRow {
    id: String,
    video_id: String,
    kind: String,
    status: String,
    params: String,
    error_code: Option<String>,
    error_message: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    finished_at: Option<DateTime<Utc>>,
}

impl TryFrom<JobRow> for Job {
    type Error = DomainError;

    fn try_from(row: JobRow) -> Result<Self> {
        let error = match (row.error_code, row.error_message) {
            (Some(code), message) => {
                Some(JobError::new(code.parse()?, message.unwrap_or_default()))
            }
            (None, _) => None,
        };
        Ok(Self {
            id: row.id.parse()?,
            video: row.video_id.parse()?,
            kind: row.kind.parse()?,
            status: row.status.parse()?,
            params: serde_json::from_str(&row.params).map_err(DomainError::storage)?,
            error,
            created_at: row.created_at,
            updated_at: row.updated_at,
            finished_at: row.finished_at,
        })
    }
}

fn job_not_found(id: JobId) -> DomainError {
    DomainError::NotFound {
        entity: "job",
        id: id.to_string(),
    }
}

#[async_trait]
impl JobRepository for SqliteStore {
    async fn insert_job(&self, job: &Job) -> Result<()> {
        let result = sqlx::query(concat!(
            "INSERT INTO jobs (",
            job_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(job.id.to_string())
        .bind(job.video.to_string())
        .bind(job.kind.as_str())
        .bind(job.status.as_str())
        .bind(serde_json::to_string(&job.params).map_err(DomainError::storage)?)
        .bind(job.error.as_ref().map(|error| error.code.as_str()))
        .bind(job.error.as_ref().map(|error| error.message.as_str()))
        .bind(job.created_at)
        .bind(job.updated_at)
        .bind(job.finished_at)
        .execute(&self.pool)
        .await;
        match result {
            Ok(_) => Ok(()),
            Err(sqlx::Error::Database(err)) if err.is_unique_violation() => Err(
                DomainError::Conflict("a job of this kind is already active for this video".into()),
            ),
            Err(err) => Err(DomainError::storage(err)),
        }
    }

    async fn update_job(&self, job: &Job) -> Result<()> {
        let result = sqlx::query(
            "UPDATE jobs SET status = ?, params = ?, error_code = ?, error_message = ?, \
             updated_at = ?, finished_at = ? WHERE id = ?",
        )
        .bind(job.status.as_str())
        .bind(serde_json::to_string(&job.params).map_err(DomainError::storage)?)
        .bind(job.error.as_ref().map(|error| error.code.as_str()))
        .bind(job.error.as_ref().map(|error| error.message.as_str()))
        .bind(job.updated_at)
        .bind(job.finished_at)
        .bind(job.id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(job_not_found(job.id));
        }
        Ok(())
    }

    async fn get_job(&self, id: JobId) -> Result<Job> {
        let row: Option<JobRow> = sqlx::query_as(concat!(
            "SELECT ",
            job_columns!(),
            " FROM jobs WHERE id = ?"
        ))
        .bind(id.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.ok_or_else(|| job_not_found(id))?.try_into()
    }

    async fn jobs_of(&self, video: VideoId) -> Result<Vec<Job>> {
        let rows: Vec<JobRow> = sqlx::query_as(concat!(
            "SELECT ",
            job_columns!(),
            " FROM jobs WHERE video_id = ? ORDER BY created_at DESC, id DESC"
        ))
        .bind(video.to_string())
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter().map(Job::try_from).collect()
    }

    async fn latest_jobs(&self, kind: JobKind) -> Result<Vec<Job>> {
        let rows: Vec<JobRow> = sqlx::query_as(concat!(
            "SELECT ",
            job_columns!(),
            " FROM ( \
                 SELECT j.id, j.video_id, j.kind, j.status, j.params, j.error_code, \
                        j.error_message, j.created_at, j.updated_at, j.finished_at, \
                        ROW_NUMBER() OVER (PARTITION BY j.video_id ORDER BY j.created_at DESC, j.id DESC) AS rn \
                 FROM jobs AS j \
                 INNER JOIN videos AS v ON v.id = j.video_id \
                 WHERE j.kind = ? AND v.deleted_at IS NULL \
             ) WHERE rn = 1"
        ))
        .bind(kind.as_str())
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter().map(Job::try_from).collect()
    }

    async fn unfinished_jobs(&self) -> Result<Vec<Job>> {
        let rows: Vec<JobRow> = sqlx::query_as(
            "SELECT j.id, j.video_id, j.kind, j.status, j.params, j.error_code, \
                    j.error_message, j.created_at, j.updated_at, j.finished_at \
             FROM jobs AS j \
             INNER JOIN videos AS v ON v.id = j.video_id \
             WHERE j.status IN ('queued', 'running') AND v.deleted_at IS NULL \
             ORDER BY j.created_at, j.id",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter().map(Job::try_from).collect()
    }
}

macro_rules! artifact_columns {
    () => {
        "id, video_id, kind, schema, producer, job_id, path, created_at"
    };
}

#[derive(FromRow)]
struct ArtifactRow {
    id: String,
    video_id: String,
    kind: String,
    schema: String,
    producer: String,
    job_id: Option<String>,
    path: String,
    created_at: DateTime<Utc>,
}

impl TryFrom<ArtifactRow> for Artifact {
    type Error = DomainError;

    fn try_from(row: ArtifactRow) -> Result<Self> {
        Ok(Self {
            id: row.id.parse()?,
            video: row.video_id.parse()?,
            kind: row.kind.parse()?,
            schema: row.schema,
            producer: row.producer,
            job: row.job_id.map(|id| id.parse()).transpose()?,
            path: row.path,
            created_at: row.created_at,
        })
    }
}

async fn insert_artifact_in(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    artifact: &Artifact,
) -> Result<()> {
    sqlx::query(concat!(
        "INSERT INTO artifacts (",
        artifact_columns!(),
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ))
    .bind(artifact.id.to_string())
    .bind(artifact.video.to_string())
    .bind(artifact.kind.as_str())
    .bind(&artifact.schema)
    .bind(&artifact.producer)
    .bind(artifact.job.map(|job| job.to_string()))
    .bind(&artifact.path)
    .bind(artifact.created_at)
    .execute(&mut **tx)
    .await
    .map_err(DomainError::storage)?;
    Ok(())
}

#[async_trait]
impl ArtifactRepository for SqliteStore {
    async fn insert_artifact(&self, artifact: &Artifact) -> Result<()> {
        sqlx::query(concat!(
            "INSERT INTO artifacts (",
            artifact_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(artifact.id.to_string())
        .bind(artifact.video.to_string())
        .bind(artifact.kind.as_str())
        .bind(&artifact.schema)
        .bind(&artifact.producer)
        .bind(artifact.job.map(|job| job.to_string()))
        .bind(&artifact.path)
        .bind(artifact.created_at)
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(())
    }

    async fn insert_artifacts(&self, artifacts: &[Artifact]) -> Result<()> {
        if artifacts.is_empty() {
            return Ok(());
        }
        let mut tx = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(DomainError::storage)?;
        for artifact in artifacts {
            insert_artifact_in(&mut tx, artifact).await?;
        }
        tx.commit().await.map_err(DomainError::storage)
    }

    async fn get_artifact(&self, id: ArtifactId) -> Result<Artifact> {
        let row: Option<ArtifactRow> = sqlx::query_as(concat!(
            "SELECT ",
            artifact_columns!(),
            " FROM artifacts WHERE id = ?"
        ))
        .bind(id.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.ok_or_else(|| DomainError::NotFound {
            entity: "artifact",
            id: id.to_string(),
        })?
        .try_into()
    }

    async fn latest_artifact(
        &self,
        video: VideoId,
        kind: ArtifactKind,
    ) -> Result<Option<Artifact>> {
        let row: Option<ArtifactRow> = sqlx::query_as(concat!(
            "SELECT ",
            artifact_columns!(),
            " FROM artifacts WHERE video_id = ? AND kind = ?",
            " ORDER BY created_at DESC, rowid DESC LIMIT 1"
        ))
        .bind(video.to_string())
        .bind(kind.as_str())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.map(TryInto::try_into).transpose()
    }
}

macro_rules! revision_columns {
    () => {
        "id, video_id, number, parent_id, author, notes_id, keyboard_id, created_at"
    };
}

#[derive(FromRow)]
struct RevisionRow {
    id: String,
    video_id: String,
    number: i64,
    parent_id: Option<String>,
    author: String,
    notes_id: String,
    keyboard_id: Option<String>,
    created_at: DateTime<Utc>,
}

impl TryFrom<RevisionRow> for NoteRevision {
    type Error = DomainError;

    fn try_from(row: RevisionRow) -> Result<Self> {
        Ok(Self {
            id: row.id.parse()?,
            video: row.video_id.parse()?,
            number: u32::try_from(row.number).map_err(DomainError::storage)?,
            parent: row.parent_id.map(|id| id.parse()).transpose()?,
            author: row.author.parse()?,
            notes: row.notes_id.parse()?,
            keyboard: row.keyboard_id.map(|id| id.parse()).transpose()?,
            created_at: row.created_at,
        })
    }
}

#[derive(FromRow)]
struct RevisionWithProducerRow {
    id: String,
    video_id: String,
    number: i64,
    parent_id: Option<String>,
    author: String,
    notes_id: String,
    keyboard_id: Option<String>,
    created_at: DateTime<Utc>,
    producer: String,
}

#[async_trait]
impl NoteRevisionRepository for SqliteStore {
    async fn insert_revision(&self, revision: &NoteRevision) -> Result<()> {
        let result = sqlx::query(concat!(
            "INSERT INTO note_revisions (",
            revision_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(revision.id.to_string())
        .bind(revision.video.to_string())
        .bind(i64::from(revision.number))
        .bind(revision.parent.map(|id| id.to_string()))
        .bind(revision.author.as_str())
        .bind(revision.notes.to_string())
        .bind(revision.keyboard.map(|id| id.to_string()))
        .bind(revision.created_at)
        .execute(&self.pool)
        .await;
        match result {
            Ok(_) => Ok(()),
            Err(sqlx::Error::Database(err)) if err.is_unique_violation() => Err(
                DomainError::Conflict(format!("revision {} exists already", revision.number)),
            ),
            Err(err) => Err(DomainError::storage(err)),
        }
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
        let mut tx = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(DomainError::storage)?;
        let latest: Option<RevisionRow> = sqlx::query_as(concat!(
            "SELECT ",
            revision_columns!(),
            " FROM note_revisions WHERE video_id = ? ORDER BY number DESC LIMIT 1"
        ))
        .bind(video.to_string())
        .fetch_optional(&mut *tx)
        .await
        .map_err(DomainError::storage)?;
        let latest = latest.map(NoteRevision::try_from).transpose()?;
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
        for artifact in artifacts {
            insert_artifact_in(&mut tx, artifact).await?;
        }
        let revision =
            NoteRevision::after(latest.as_ref(), video, author, notes, effective_keyboard);
        let result = sqlx::query(concat!(
            "INSERT INTO note_revisions (",
            revision_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(revision.id.to_string())
        .bind(revision.video.to_string())
        .bind(i64::from(revision.number))
        .bind(revision.parent.map(|id| id.to_string()))
        .bind(revision.author.as_str())
        .bind(revision.notes.to_string())
        .bind(revision.keyboard.map(|id| id.to_string()))
        .bind(revision.created_at)
        .execute(&mut *tx)
        .await;
        match result {
            Ok(_) => {}
            Err(sqlx::Error::Database(err)) if err.is_unique_violation() => {
                return Err(DomainError::Conflict(format!(
                    "revision {} exists already",
                    revision.number
                )));
            }
            Err(err) => return Err(DomainError::storage(err)),
        }
        tx.commit().await.map_err(DomainError::storage)?;
        Ok(revision)
    }

    async fn latest_revision(&self, video: VideoId) -> Result<Option<NoteRevision>> {
        let row: Option<RevisionRow> = sqlx::query_as(concat!(
            "SELECT ",
            revision_columns!(),
            " FROM note_revisions WHERE video_id = ? ORDER BY number DESC LIMIT 1"
        ))
        .bind(video.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.map(NoteRevision::try_from).transpose()
    }

    async fn revisions_of(&self, video: VideoId) -> Result<Vec<(NoteRevision, String)>> {
        let rows: Vec<RevisionWithProducerRow> = sqlx::query_as(
            "SELECT r.id, r.video_id, r.number, r.parent_id, r.author, r.notes_id, \
                    r.keyboard_id, r.created_at, a.producer \
             FROM note_revisions AS r \
             INNER JOIN artifacts AS a ON a.id = r.notes_id \
             WHERE r.video_id = ? \
             ORDER BY r.number DESC",
        )
        .bind(video.to_string())
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter()
            .map(|row| {
                let producer = row.producer;
                let revision = NoteRevision::try_from(RevisionRow {
                    id: row.id,
                    video_id: row.video_id,
                    number: row.number,
                    parent_id: row.parent_id,
                    author: row.author,
                    notes_id: row.notes_id,
                    keyboard_id: row.keyboard_id,
                    created_at: row.created_at,
                })?;
                Ok((revision, producer))
            })
            .collect()
    }

    async fn get_revision(&self, video: VideoId, number: u32) -> Result<NoteRevision> {
        let row: Option<RevisionRow> = sqlx::query_as(concat!(
            "SELECT ",
            revision_columns!(),
            " FROM note_revisions WHERE video_id = ? AND number = ?"
        ))
        .bind(video.to_string())
        .bind(i64::from(number))
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.ok_or_else(|| DomainError::NotFound {
            entity: "note revision",
            id: number.to_string(),
        })?
        .try_into()
    }

    async fn latest_revision_numbers(&self) -> Result<Vec<(VideoId, u32)>> {
        let rows: Vec<(String, i64)> = sqlx::query_as(
            "SELECT r.video_id, MAX(r.number) \
             FROM note_revisions AS r \
             INNER JOIN videos AS v ON v.id = r.video_id \
             WHERE v.deleted_at IS NULL \
             GROUP BY r.video_id",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter()
            .map(|(video, number)| {
                Ok((
                    video.parse()?,
                    u32::try_from(number).map_err(DomainError::storage)?,
                ))
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use segno_domain::{
        ArtifactKind, Author, JobErrorCode, JobStatus, TranscriptionParams, Video, VideoRepository,
        VideoSource,
    };

    use super::*;

    async fn store_with_video() -> (SqliteStore, Video) {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = Video::new_importing(VideoSource::File, "Dinah", None).unwrap();
        store.insert(&video).await.unwrap();
        (store, video)
    }

    #[tokio::test]
    async fn jobs_survive_the_round_trip_with_their_params_and_error() {
        let (store, video) = store_with_video().await;
        let params = TranscriptionParams {
            lowest_key: Some(36),
        };
        let mut job = Job::transcription(video.id, params).unwrap();
        store.insert_job(&job).await.unwrap();
        assert_eq!(store.get_job(job.id).await.unwrap(), job);

        job.start();
        job.fail(JobError::new(
            JobErrorCode::NoKeyboard,
            "no rows of white keys",
        ));
        store.update_job(&job).await.unwrap();
        let loaded = store.get_job(job.id).await.unwrap();
        assert_eq!(loaded, job);
        assert_eq!(loaded.params, params);
        assert_eq!(loaded.error.unwrap().code, JobErrorCode::NoKeyboard);
        assert!(matches!(
            store.get_job(JobId::new()).await,
            Err(DomainError::NotFound { .. })
        ));
    }

    #[tokio::test]
    async fn the_newest_jobs_come_first_and_the_unfinished_oldest_first() {
        let (store, video) = store_with_video().await;
        let other = Video::new_importing(VideoSource::File, "Passwonky", None).unwrap();
        store.insert(&other).await.unwrap();
        let mut first = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        first.finish();
        let second = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        let elsewhere = Job::transcription(other.id, TranscriptionParams::default()).unwrap();
        for job in [&first, &second, &elsewhere] {
            store.insert_job(job).await.unwrap();
        }

        let ids = |jobs: Vec<Job>| jobs.into_iter().map(|job| job.id).collect::<Vec<_>>();
        assert_eq!(
            ids(store.jobs_of(video.id).await.unwrap()),
            [second.id, first.id]
        );
        let mut latest = ids(store.latest_jobs(JobKind::Transcription).await.unwrap());
        latest.sort();
        let mut expected = vec![second.id, elsewhere.id];
        expected.sort();
        assert_eq!(latest, expected);
        assert_eq!(
            ids(store.unfinished_jobs().await.unwrap()),
            [second.id, elsewhere.id]
        );
        assert_eq!(first.status, JobStatus::Done);
    }

    #[tokio::test]
    async fn analyses_keep_their_beats_sections_and_the_pedals_heard() {
        let (store, video) = store_with_video().await;
        let job = Job::analysis(video.id);
        store.insert_job(&job).await.unwrap();
        assert_eq!(
            store.latest_jobs(JobKind::Analysis).await.unwrap(),
            std::slice::from_ref(&job)
        );
        assert!(
            store
                .latest_artifact(video.id, ArtifactKind::Beats)
                .await
                .unwrap()
                .is_none()
        );
        let artifact = |kind, schema: &str, file: &str| {
            Artifact::new(
                video.id,
                kind,
                schema,
                "segno-engine 0.1.0",
                Some(job.id),
                format!("artifacts/{}/{}/{file}", video.id, job.id),
            )
        };
        let older = artifact(ArtifactKind::Beats, "beats/v1", "old.json");
        let beats = artifact(ArtifactKind::Beats, "beats/v1", "beats.json");
        let sections = artifact(ArtifactKind::Sections, "sections/v1", "sections.json");
        let pedals = artifact(ArtifactKind::Pedals, "pedals/v1", "pedals.json");
        for each in [&older, &beats, &sections, &pedals] {
            store.insert_artifact(each).await.unwrap();
        }
        let latest = |kind| store.latest_artifact(video.id, kind);
        assert_eq!(latest(ArtifactKind::Beats).await.unwrap(), Some(beats));
        assert_eq!(
            latest(ArtifactKind::Sections).await.unwrap(),
            Some(sections)
        );
        assert_eq!(latest(ArtifactKind::Pedals).await.unwrap(), Some(pedals));
        assert_eq!(latest(ArtifactKind::Keyboard).await.unwrap(), None);
    }

    #[tokio::test]
    async fn revisions_point_at_their_artifacts_and_are_numbered_once() {
        let (store, video) = store_with_video().await;
        let job = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        store.insert_job(&job).await.unwrap();
        let path = |file: &str| format!("artifacts/{}/{}/{file}", video.id, job.id);
        let keyboard = Artifact::new(
            video.id,
            ArtifactKind::Keyboard,
            "keyboard/v1",
            "segno-engine 0.1.0",
            Some(job.id),
            path("keyboard.json"),
        );
        let notes = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v1",
            "segno-engine 0.1.0",
            Some(job.id),
            path("notes.json"),
        );
        store.insert_artifact(&keyboard).await.unwrap();
        store.insert_artifact(&notes).await.unwrap();
        assert_eq!(store.get_artifact(notes.id).await.unwrap(), notes);

        assert_eq!(store.latest_revision(video.id).await.unwrap(), None);
        let first = NoteRevision::after(None, video.id, Author::Auto, notes.id, Some(keyboard.id));
        store.insert_revision(&first).await.unwrap();
        let second = NoteRevision::after(Some(&first), video.id, Author::User, notes.id, None);
        store.insert_revision(&second).await.unwrap();

        assert_eq!(
            store.revisions_of(video.id).await.unwrap(),
            [
                (second.clone(), "segno-engine 0.1.0".into()),
                (first.clone(), "segno-engine 0.1.0".into())
            ]
        );
        assert_eq!(store.latest_revision(video.id).await.unwrap(), Some(second));
        assert_eq!(store.get_revision(video.id, 1).await.unwrap(), first);
        assert_eq!(
            store.latest_revision_numbers().await.unwrap(),
            [(video.id, 2)]
        );
        let taken = NoteRevision::after(None, video.id, Author::Auto, notes.id, None);
        assert!(matches!(
            store.insert_revision(&taken).await,
            Err(DomainError::Conflict(_))
        ));
        assert!(matches!(
            store.get_revision(video.id, 7).await,
            Err(DomainError::NotFound { .. })
        ));
    }

    #[tokio::test]
    async fn commit_revision_is_atomic_and_rolls_back_artifacts_on_conflict() {
        let (store, video) = store_with_video().await;
        let a1 = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v2",
            "user",
            None,
            format!("artifacts/{}/u1/notes.json", video.id),
        );
        let rev1 = store
            .commit_revision(
                video.id,
                std::slice::from_ref(&a1),
                Author::User,
                a1.id,
                None,
                RevisionParent::Expected(None),
            )
            .await
            .unwrap();
        assert_eq!(rev1.number, 1);

        // Stale user edit expecting parent None conflicts and rolls back its artifact.
        let stale_notes = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v2",
            "user",
            None,
            format!("artifacts/{}/u2/notes.json", video.id),
        );
        let stale_pedals = Artifact::new(
            video.id,
            ArtifactKind::Pedals,
            "pedals/v1",
            "user",
            None,
            format!("artifacts/{}/u2/pedals.json", video.id),
        );
        let conflict = store
            .commit_revision(
                video.id,
                &[stale_notes.clone(), stale_pedals.clone()],
                Author::User,
                stale_notes.id,
                None,
                RevisionParent::Expected(None),
            )
            .await;
        assert!(matches!(conflict, Err(DomainError::Conflict(_))));
        assert!(matches!(
            store.get_artifact(stale_notes.id).await,
            Err(DomainError::NotFound { .. })
        ));
        assert!(
            store
                .latest_artifact(video.id, ArtifactKind::Pedals)
                .await
                .unwrap()
                .is_none(),
            "failed commit must not leave orphaned artifacts"
        );

        // Auto transcription stacks cleanly on top of rev 1 using RevisionParent::Latest.
        let auto_notes = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v1",
            "segno-engine 0.1.0",
            None,
            format!("artifacts/{}/t1/notes.json", video.id),
        );
        let rev2 = store
            .commit_revision(
                video.id,
                std::slice::from_ref(&auto_notes),
                Author::Auto,
                auto_notes.id,
                None,
                RevisionParent::Latest,
            )
            .await
            .unwrap();
        assert_eq!((rev2.number, rev2.parent), (2, Some(rev1.id)));
    }

    #[tokio::test]
    async fn active_job_uniqueness_and_deleted_video_filtering() {
        let (store, video) = store_with_video().await;
        let mut first = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        store.insert_job(&first).await.unwrap();

        // A second active transcription for the same video hits the partial unique index.
        let dup = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        assert!(matches!(
            store.insert_job(&dup).await,
            Err(DomainError::Conflict(_))
        ));

        // An analysis on the same video is allowed concurrently.
        let analysis = Job::analysis(video.id);
        store.insert_job(&analysis).await.unwrap();

        // Finishing the first transcription allows a new one.
        first.finish();
        store.update_job(&first).await.unwrap();
        let next = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        store.insert_job(&next).await.unwrap();

        // Soft-deleting the video excludes its jobs and revisions from aggregate queries.
        let notes = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v1",
            "segno-engine 0.1.0",
            Some(first.id),
            format!("artifacts/{}/{}/notes.json", video.id, first.id),
        );
        store
            .commit_revision(
                video.id,
                std::slice::from_ref(&notes),
                Author::Auto,
                notes.id,
                None,
                RevisionParent::Latest,
            )
            .await
            .unwrap();

        store.delete(video.id).await.unwrap();
        assert!(
            store
                .latest_jobs(JobKind::Transcription)
                .await
                .unwrap()
                .is_empty()
        );
        assert!(store.unfinished_jobs().await.unwrap().is_empty());
        assert!(store.latest_revision_numbers().await.unwrap().is_empty());
    }
}
