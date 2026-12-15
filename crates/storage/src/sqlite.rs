use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::time::Duration;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use segno_domain::{
    Comment, CommentId, CommentRepository, DomainError, DownloadDetails, DownloadResult,
    HarmonyAnalysis, HarmonyRepository, Marker, MarkerId, MarkerRepository, PreparationFiles,
    Result, SavedHarmony, Studied, Trim, Video, VideoId, VideoRepository, VideoState,
    VideoStateRepository,
};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{FromRow, SqlitePool};

static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

/// The local library database.
#[derive(Clone)]
pub struct SqliteStore {
    pub(crate) pool: SqlitePool,
}

impl SqliteStore {
    /// Opens the database file, creating it if needed, and applies pending migrations.
    pub async fn open(path: &Path) -> Result<Self> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .foreign_keys(true)
            .busy_timeout(Duration::from_secs(5));
        Self::connect(options, 8).await
    }

    /// A private in-memory database, for tests.
    pub async fn in_memory() -> Result<Self> {
        let options = SqliteConnectOptions::from_str("sqlite::memory:")
            .map_err(DomainError::storage)?
            .foreign_keys(true);
        // Every in-memory connection is a separate database, so keep exactly one.
        Self::connect(options, 1).await
    }

    async fn connect(options: SqliteConnectOptions, max_connections: u32) -> Result<Self> {
        let pool = SqlitePoolOptions::new()
            .max_connections(max_connections)
            .connect_with(options)
            .await
            .map_err(DomainError::storage)?;
        // Migrations run with the foreign keys off, which SQLite cannot do inside the
        // transaction each runs in: some make a table again (to change its CHECK constraints),
        // and the rows pointing at it would point nowhere for a moment.
        let mut connection = pool.acquire().await.map_err(DomainError::storage)?;
        sqlx::query("PRAGMA foreign_keys = OFF")
            .execute(&mut *connection)
            .await
            .map_err(DomainError::storage)?;
        let migrated = MIGRATOR.run(&mut *connection).await;
        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&mut *connection)
            .await
            .map_err(DomainError::storage)?;
        migrated.map_err(DomainError::storage)?;
        drop(connection);
        Ok(Self { pool })
    }

    /// Version of the latest migration applied to this database.
    pub async fn schema_version(&self) -> Result<i64> {
        let version: Option<i64> =
            sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations WHERE success = 1")
                .fetch_one(&self.pool)
                .await
                .map_err(DomainError::storage)?;
        Ok(version.unwrap_or(0))
    }

    /// Identity of this library, created with the database and never changed.
    pub async fn library_id(&self) -> Result<String> {
        sqlx::query_scalar("SELECT value FROM settings WHERE key = 'library_id'")
            .fetch_one(&self.pool)
            .await
            .map_err(DomainError::storage)
    }

    /// Whether a migration left `job` for the core to do once (a `pending:<job>` setting).
    pub async fn pending(&self, job: &str) -> Result<bool> {
        let found: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
            .bind(format!("pending:{job}"))
            .fetch_optional(&self.pool)
            .await
            .map_err(DomainError::storage)?;
        Ok(found.is_some())
    }

    /// Marks a job a migration left as done.
    pub async fn done(&self, job: &str) -> Result<()> {
        sqlx::query("DELETE FROM settings WHERE key = ?")
            .bind(format!("pending:{job}"))
            .execute(&self.pool)
            .await
            .map_err(DomainError::storage)?;
        Ok(())
    }

    /// Closes the SQLite connection pool cleanly, allowing WAL checkpointing on shutdown.
    pub async fn close(&self) {
        self.pool.close().await;
    }
}

macro_rules! video_columns {
    () => {
        "id, source, source_url, title, artist, year, movement, style, musical_key, other_keys, sheet_music_file, sheet_music_source, channel, duration_ms, fps, width, height, status, media_file, proxy_file, thumbnails_file, peaks_file, attacks_file, preparation_error, import_error, created_at, updated_at"
    };
}

type SqliteQuery<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>>;

/// Binds every column after `id`, in the order of `video_columns!`.
fn bind_fields<'q>(query: SqliteQuery<'q>, video: &'q Video) -> SqliteQuery<'q> {
    query
        .bind(video.source.as_str())
        .bind(&video.source_url)
        .bind(&video.title)
        .bind(&video.artist)
        .bind(video.year)
        .bind(&video.movement)
        .bind(&video.style)
        .bind(&video.key)
        // A list of strings always becomes JSON.
        .bind(serde_json::to_string(&video.other_keys).unwrap_or_else(|_| "[]".to_owned()))
        .bind(&video.sheet_music_file)
        .bind(&video.sheet_music_source)
        .bind(&video.channel)
        .bind(video.duration_ms)
        .bind(video.fps)
        .bind(video.width.map(i64::from))
        .bind(video.height.map(i64::from))
        .bind(video.status.as_str())
        .bind(&video.media_file)
        .bind(&video.proxy_file)
        .bind(&video.thumbnails_file)
        .bind(&video.peaks_file)
        .bind(&video.attacks_file)
        .bind(&video.preparation_error)
        .bind(&video.import_error)
        .bind(video.created_at)
        .bind(video.updated_at)
}

#[derive(FromRow)]
struct VideoRow {
    id: String,
    source: String,
    source_url: Option<String>,
    title: String,
    artist: Option<String>,
    year: Option<i32>,
    movement: Option<String>,
    style: Option<String>,
    musical_key: Option<String>,
    other_keys: String,
    sheet_music_file: Option<String>,
    sheet_music_source: Option<String>,
    channel: Option<String>,
    duration_ms: Option<i64>,
    fps: Option<f64>,
    width: Option<i64>,
    height: Option<i64>,
    status: String,
    media_file: Option<String>,
    proxy_file: Option<String>,
    thumbnails_file: Option<String>,
    peaks_file: Option<String>,
    attacks_file: Option<String>,
    preparation_error: Option<String>,
    import_error: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl VideoRow {
    fn into_video(self, tags: Vec<String>) -> Result<Video> {
        Ok(Video {
            id: self.id.parse()?,
            source: self.source.parse()?,
            source_url: self.source_url,
            title: self.title,
            artist: self.artist,
            year: self.year,
            movement: self.movement,
            style: self.style,
            key: self.musical_key,
            other_keys: serde_json::from_str(&self.other_keys).map_err(DomainError::storage)?,
            sheet_music_file: self.sheet_music_file,
            sheet_music_source: self.sheet_music_source,
            channel: self.channel,
            duration_ms: self.duration_ms,
            fps: self.fps,
            width: dimension(self.width)?,
            height: dimension(self.height)?,
            status: self.status.parse()?,
            media_file: self.media_file,
            proxy_file: self.proxy_file,
            thumbnails_file: self.thumbnails_file,
            peaks_file: self.peaks_file,
            attacks_file: self.attacks_file,
            preparation_error: self.preparation_error,
            import_error: self.import_error,
            tags,
            created_at: self.created_at,
            updated_at: self.updated_at,
        })
    }
}

fn dimension(value: Option<i64>) -> Result<Option<u32>> {
    value
        .map(|v| u32::try_from(v).map_err(DomainError::storage))
        .transpose()
}

fn video_not_found(id: VideoId) -> DomainError {
    DomainError::NotFound {
        entity: "video",
        id: id.to_string(),
    }
}

impl SqliteStore {
    /// Tags of every video (or of one), each video's in their order.
    async fn tags(&self, video: Option<VideoId>) -> Result<HashMap<String, Vec<String>>> {
        let rows: Vec<(String, String)> = match video {
            Some(id) => {
                sqlx::query_as(
                    "SELECT video_id, tag FROM video_tags WHERE video_id = ? ORDER BY position",
                )
                .bind(id.to_string())
                .fetch_all(&self.pool)
                .await
            }
            None => {
                sqlx::query_as(
                    "SELECT vt.video_id, vt.tag \
                     FROM video_tags AS vt \
                     INNER JOIN videos AS v ON v.id = vt.video_id \
                     WHERE v.deleted_at IS NULL \
                     ORDER BY vt.video_id, vt.position",
                )
                .fetch_all(&self.pool)
                .await
            }
        }
        .map_err(DomainError::storage)?;
        let mut tags: HashMap<String, Vec<String>> = HashMap::new();
        for (video, tag) in rows {
            tags.entry(video).or_default().push(tag);
        }
        Ok(tags)
    }
}

/// Replaces a video's tags inside `transaction`.
async fn replace_tags(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    video: &Video,
) -> Result<()> {
    sqlx::query("DELETE FROM video_tags WHERE video_id = ?")
        .bind(video.id.to_string())
        .execute(&mut **transaction)
        .await
        .map_err(DomainError::storage)?;
    for (position, tag) in video.tags.iter().enumerate() {
        sqlx::query("INSERT INTO video_tags (video_id, tag, position) VALUES (?, ?, ?)")
            .bind(video.id.to_string())
            .bind(tag)
            .bind(position as i64)
            .execute(&mut **transaction)
            .await
            .map_err(DomainError::storage)?;
    }
    Ok(())
}

#[async_trait]
impl VideoRepository for SqliteStore {
    async fn list(&self) -> Result<Vec<Video>> {
        let rows: Vec<VideoRow> = sqlx::query_as(concat!(
            "SELECT ",
            video_columns!(),
            " FROM videos WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC"
        ))
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        let mut tags = self.tags(None).await?;
        rows.into_iter()
            .map(|row| {
                let video_tags = tags.remove(&row.id).unwrap_or_default();
                row.into_video(video_tags)
            })
            .collect()
    }

    async fn get(&self, id: VideoId) -> Result<Video> {
        let row: Option<VideoRow> = sqlx::query_as(concat!(
            "SELECT ",
            video_columns!(),
            " FROM videos WHERE id = ? AND deleted_at IS NULL"
        ))
        .bind(id.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        let row = row.ok_or_else(|| video_not_found(id))?;
        let tags = self
            .tags(Some(id))
            .await?
            .remove(&row.id)
            .unwrap_or_default();
        row.into_video(tags)
    }

    async fn find_by_source_url(&self, source_url: &str) -> Result<Option<Video>> {
        let row: Option<VideoRow> = sqlx::query_as(concat!(
            "SELECT ",
            video_columns!(),
            " FROM videos WHERE source_url = ? AND deleted_at IS NULL LIMIT 1"
        ))
        .bind(source_url)
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        let Some(row) = row else {
            return Ok(None);
        };
        let id: VideoId = row.id.parse()?;
        let tags = self
            .tags(Some(id))
            .await?
            .remove(&row.id)
            .unwrap_or_default();
        row.into_video(tags).map(Some)
    }

    async fn insert(&self, video: &Video) -> Result<()> {
        let mut transaction = self.pool.begin().await.map_err(DomainError::storage)?;
        let query = sqlx::query(concat!(
            "INSERT INTO videos (",
            video_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(video.id.to_string());
        match bind_fields(query, video).execute(&mut *transaction).await {
            Ok(_) => {}
            Err(sqlx::Error::Database(err)) if err.is_unique_violation() => {
                return Err(DomainError::Conflict(
                    "a video with this source URL already exists".into(),
                ));
            }
            Err(err) => return Err(DomainError::storage(err)),
        }
        replace_tags(&mut transaction, video).await?;
        transaction.commit().await.map_err(DomainError::storage)
    }

    async fn update(&self, video: &Video) -> Result<()> {
        let mut transaction = self.pool.begin().await.map_err(DomainError::storage)?;
        let result = sqlx::query(
            "UPDATE videos SET source = ?, source_url = ?, title = ?, artist = ?, year = ?, \
             movement = ?, style = ?, musical_key = ?, other_keys = ?, sheet_music_file = ?, \
             sheet_music_source = ?, channel = ?, duration_ms = ?, fps = ?, width = ?, height = ?, status = ?, \
             media_file = ?, proxy_file = ?, thumbnails_file = ?, peaks_file = ?, attacks_file = ?, \
             preparation_error = ?, import_error = ?, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(video.source.as_str())
        .bind(&video.source_url)
        .bind(&video.title)
        .bind(&video.artist)
        .bind(video.year)
        .bind(&video.movement)
        .bind(&video.style)
        .bind(&video.key)
        .bind(serde_json::to_string(&video.other_keys).unwrap_or_else(|_| "[]".to_owned()))
        .bind(&video.sheet_music_file)
        .bind(&video.sheet_music_source)
        .bind(&video.channel)
        .bind(video.duration_ms)
        .bind(video.fps)
        .bind(video.width.map(i64::from))
        .bind(video.height.map(i64::from))
        .bind(video.status.as_str())
        .bind(&video.media_file)
        .bind(&video.proxy_file)
        .bind(&video.thumbnails_file)
        .bind(&video.peaks_file)
        .bind(&video.attacks_file)
        .bind(&video.preparation_error)
        .bind(&video.import_error)
        .bind(video.updated_at)
        .bind(video.id.to_string())
        .execute(&mut *transaction)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(video.id));
        }
        replace_tags(&mut transaction, video).await?;
        transaction.commit().await.map_err(DomainError::storage)
    }

    async fn update_details(&self, video: &Video) -> Result<()> {
        let mut transaction = self.pool.begin().await.map_err(DomainError::storage)?;
        let result = sqlx::query(
            "UPDATE videos SET title = ?, artist = ?, year = ?, movement = ?, style = ?, \
             musical_key = ?, other_keys = ?, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(&video.title)
        .bind(&video.artist)
        .bind(video.year)
        .bind(&video.movement)
        .bind(&video.style)
        .bind(&video.key)
        .bind(serde_json::to_string(&video.other_keys).unwrap_or_else(|_| "[]".to_owned()))
        .bind(video.updated_at)
        .bind(video.id.to_string())
        .execute(&mut *transaction)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(video.id));
        }
        replace_tags(&mut transaction, video).await?;
        transaction.commit().await.map_err(DomainError::storage)
    }

    async fn set_sheet_music(
        &self,
        id: VideoId,
        file: Option<&str>,
        source: Option<&str>,
    ) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos SET sheet_music_file = ?, sheet_music_source = ?, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(file)
        .bind(source)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_preparation_files(&self, id: VideoId, files: &PreparationFiles) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos \
             SET peaks_file = COALESCE(?, peaks_file), \
                 attacks_file = COALESCE(?, attacks_file), \
                 proxy_file = COALESCE(?, proxy_file), \
                 thumbnails_file = COALESCE(?, thumbnails_file), \
                 updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(&files.peaks_file)
        .bind(&files.attacks_file)
        .bind(&files.proxy_file)
        .bind(&files.thumbnails_file)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_preparation_error(&self, id: VideoId, error: Option<&str>) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos SET preparation_error = ?, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(error)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_download_details(&self, id: VideoId, details: &DownloadDetails) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos \
             SET title = CASE WHEN ? IS NOT NULL AND title = ? THEN ? ELSE title END, \
                 artist = COALESCE(artist, ?), \
                 channel = ?, \
                 duration_ms = COALESCE(?, duration_ms), \
                 status = 'importing', \
                 import_error = NULL, \
                 updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(&details.title)
        .bind(&details.initial_title)
        .bind(&details.title)
        .bind(&details.artist)
        .bind(&details.channel)
        .bind(details.duration_ms)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_download_result(&self, id: VideoId, result_info: &DownloadResult) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos \
             SET duration_ms = ?, fps = ?, width = ?, height = ?, \
                 media_file = ?, status = 'ready', import_error = NULL, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(result_info.duration_ms)
        .bind(result_info.fps)
        .bind(result_info.width.map(i64::from))
        .bind(result_info.height.map(i64::from))
        .bind(&result_info.media_file)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_download_failed(&self, id: VideoId, error: &str) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos \
             SET status = 'failed', import_error = ?, media_file = NULL, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(error)
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn set_download_retrying(&self, id: VideoId) -> Result<()> {
        let result = sqlx::query(
            "UPDATE videos \
             SET status = 'importing', import_error = NULL, updated_at = ? \
             WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(Utc::now())
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }

    async fn delete(&self, id: VideoId) -> Result<()> {
        let now = Utc::now();
        let result = sqlx::query(
            "UPDATE videos SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(now)
        .bind(now)
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(video_not_found(id));
        }
        Ok(())
    }
}

#[async_trait]
impl VideoStateRepository for SqliteStore {
    async fn get_state(&self, video: VideoId) -> Result<Option<VideoState>> {
        let json: Option<String> =
            sqlx::query_scalar("SELECT state FROM video_states WHERE video_id = ?")
                .bind(video.to_string())
                .fetch_optional(&self.pool)
                .await
                .map_err(DomainError::storage)?;
        json.map(|json| serde_json::from_str(&json).map_err(DomainError::storage))
            .transpose()
    }

    async fn studied(&self) -> Result<Vec<Studied>> {
        type Row = (String, Option<i64>, DateTime<Utc>, Option<i64>, Option<i64>);
        let rows: Vec<Row> = sqlx::query_as(
            "SELECT vs.video_id, json_extract(vs.state, '$.position_ms'), vs.updated_at, \
                    json_extract(vs.state, '$.trim.start_ms'), json_extract(vs.state, '$.trim.end_ms') \
             FROM video_states AS vs \
             INNER JOIN videos AS v ON v.id = vs.video_id \
             WHERE v.deleted_at IS NULL",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter()
            .map(|(video, position_ms, at, trim_start, trim_end)| {
                Ok(Studied {
                    video: video.parse()?,
                    position_ms: position_ms.unwrap_or(0),
                    at,
                    trim: trim_start
                        .zip(trim_end)
                        .map(|(start_ms, end_ms)| Trim { start_ms, end_ms }),
                })
            })
            .collect()
    }

    async fn studied_of(&self, video: VideoId) -> Result<Option<Studied>> {
        type Row = (String, Option<i64>, DateTime<Utc>, Option<i64>, Option<i64>);
        let row: Option<Row> = sqlx::query_as(
            "SELECT vs.video_id, json_extract(vs.state, '$.position_ms'), vs.updated_at, \
                    json_extract(vs.state, '$.trim.start_ms'), json_extract(vs.state, '$.trim.end_ms') \
             FROM video_states AS vs \
             INNER JOIN videos AS v ON v.id = vs.video_id \
             WHERE vs.video_id = ? AND v.deleted_at IS NULL",
        )
        .bind(video.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.map(|(video, position_ms, at, trim_start, trim_end)| {
            Ok(Studied {
                video: video.parse()?,
                position_ms: position_ms.unwrap_or(0),
                at,
                trim: trim_start
                    .zip(trim_end)
                    .map(|(start_ms, end_ms)| Trim { start_ms, end_ms }),
            })
        })
        .transpose()
    }

    async fn save_state(&self, video: VideoId, state: &VideoState) -> Result<()> {
        let json = serde_json::to_string(state).map_err(DomainError::storage)?;
        sqlx::query(
            "INSERT INTO video_states (video_id, state, updated_at) VALUES (?, ?, ?) \
             ON CONFLICT (video_id) DO UPDATE SET state = excluded.state, \
             updated_at = excluded.updated_at",
        )
        .bind(video.to_string())
        .bind(json)
        .bind(Utc::now())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(())
    }
}

#[async_trait]
impl HarmonyRepository for SqliteStore {
    async fn get_harmony(&self, video: VideoId) -> Result<Option<SavedHarmony>> {
        let row: Option<(String, DateTime<Utc>)> =
            sqlx::query_as("SELECT analysis, updated_at FROM harmonies WHERE video_id = ?")
                .bind(video.to_string())
                .fetch_optional(&self.pool)
                .await
                .map_err(DomainError::storage)?;
        row.map(|(json, updated_at)| {
            Ok(SavedHarmony {
                analysis: serde_json::from_str(&json).map_err(DomainError::storage)?,
                updated_at,
            })
        })
        .transpose()
    }

    async fn save_harmony(
        &self,
        video: VideoId,
        analysis: &HarmonyAnalysis,
    ) -> Result<DateTime<Utc>> {
        let json = serde_json::to_string(analysis).map_err(DomainError::storage)?;
        let now = Utc::now();
        sqlx::query(
            "INSERT INTO harmonies (video_id, analysis, updated_at) VALUES (?, ?, ?) \
             ON CONFLICT (video_id) DO UPDATE SET analysis = excluded.analysis, \
             updated_at = excluded.updated_at",
        )
        .bind(video.to_string())
        .bind(json)
        .bind(now)
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(now)
    }

    async fn delete_harmony(&self, video: VideoId) -> Result<bool> {
        let result = sqlx::query("DELETE FROM harmonies WHERE video_id = ?")
            .bind(video.to_string())
            .execute(&self.pool)
            .await
            .map_err(DomainError::storage)?;
        Ok(result.rows_affected() > 0)
    }

    async fn analysed_videos(&self) -> Result<Vec<VideoId>> {
        let ids: Vec<String> = sqlx::query_scalar(
            "SELECT h.video_id \
             FROM harmonies AS h \
             INNER JOIN videos AS v ON v.id = h.video_id \
             WHERE v.deleted_at IS NULL",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        ids.into_iter().map(|id| id.parse()).collect()
    }

    async fn has_harmony(&self, video: VideoId) -> Result<bool> {
        let exists: i64 = sqlx::query_scalar(
            "SELECT EXISTS( \
                 SELECT 1 FROM harmonies AS h \
                 INNER JOIN videos AS v ON v.id = h.video_id \
                 WHERE h.video_id = ? AND v.deleted_at IS NULL \
             )",
        )
        .bind(video.to_string())
        .fetch_one(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(exists != 0)
    }
}

macro_rules! marker_columns {
    () => {
        "id, video_id, kind, start_ms, end_ms, label, color, created_at, updated_at"
    };
}

#[derive(FromRow)]
struct MarkerRow {
    id: String,
    video_id: String,
    kind: String,
    start_ms: i64,
    end_ms: Option<i64>,
    label: String,
    color: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl TryFrom<MarkerRow> for Marker {
    type Error = DomainError;

    fn try_from(row: MarkerRow) -> Result<Self> {
        Ok(Self {
            id: row.id.parse()?,
            video: row.video_id.parse()?,
            kind: row.kind.parse()?,
            start_ms: row.start_ms,
            end_ms: row.end_ms,
            label: row.label,
            color: row.color,
            created_at: row.created_at,
            updated_at: row.updated_at,
        })
    }
}

fn marker_not_found(id: MarkerId) -> DomainError {
    DomainError::NotFound {
        entity: "marker",
        id: id.to_string(),
    }
}

#[async_trait]
impl MarkerRepository for SqliteStore {
    async fn list_markers(&self, video: VideoId) -> Result<Vec<Marker>> {
        let rows: Vec<MarkerRow> = sqlx::query_as(concat!(
            "SELECT ",
            marker_columns!(),
            " FROM markers WHERE video_id = ? AND deleted_at IS NULL ORDER BY start_ms, id"
        ))
        .bind(video.to_string())
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter().map(Marker::try_from).collect()
    }

    async fn get_marker(&self, video: VideoId, id: MarkerId) -> Result<Marker> {
        let row: Option<MarkerRow> = sqlx::query_as(concat!(
            "SELECT ",
            marker_columns!(),
            " FROM markers WHERE id = ? AND video_id = ? AND deleted_at IS NULL"
        ))
        .bind(id.to_string())
        .bind(video.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.ok_or_else(|| marker_not_found(id))?.try_into()
    }

    async fn insert_marker(&self, marker: &Marker) -> Result<()> {
        sqlx::query(concat!(
            "INSERT INTO markers (",
            marker_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(marker.id.to_string())
        .bind(marker.video.to_string())
        .bind(marker.kind.as_str())
        .bind(marker.start_ms)
        .bind(marker.end_ms)
        .bind(&marker.label)
        .bind(&marker.color)
        .bind(marker.created_at)
        .bind(marker.updated_at)
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(())
    }

    async fn update_marker(&self, marker: &Marker) -> Result<()> {
        let result = sqlx::query(
            "UPDATE markers SET start_ms = ?, end_ms = ?, label = ?, color = ?, updated_at = ? \
             WHERE id = ? AND video_id = ? AND deleted_at IS NULL",
        )
        .bind(marker.start_ms)
        .bind(marker.end_ms)
        .bind(&marker.label)
        .bind(&marker.color)
        .bind(marker.updated_at)
        .bind(marker.id.to_string())
        .bind(marker.video.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(marker_not_found(marker.id));
        }
        Ok(())
    }

    async fn delete_marker(&self, video: VideoId, id: MarkerId) -> Result<()> {
        let now = Utc::now();
        let result = sqlx::query(
            "UPDATE markers SET deleted_at = ?, updated_at = ? \
             WHERE id = ? AND video_id = ? AND deleted_at IS NULL",
        )
        .bind(now)
        .bind(now)
        .bind(id.to_string())
        .bind(video.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(marker_not_found(id));
        }
        Ok(())
    }
}

macro_rules! comment_columns {
    () => {
        "id, video_id, start_ms, end_ms, body, created_at, updated_at"
    };
}

#[derive(FromRow)]
struct CommentRow {
    id: String,
    video_id: String,
    start_ms: i64,
    end_ms: Option<i64>,
    body: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl TryFrom<CommentRow> for Comment {
    type Error = DomainError;

    fn try_from(row: CommentRow) -> Result<Self> {
        Ok(Self {
            id: row.id.parse()?,
            video: row.video_id.parse()?,
            start_ms: row.start_ms,
            end_ms: row.end_ms,
            body: row.body,
            created_at: row.created_at,
            updated_at: row.updated_at,
        })
    }
}

fn comment_not_found(id: CommentId) -> DomainError {
    DomainError::NotFound {
        entity: "comment",
        id: id.to_string(),
    }
}

#[async_trait]
impl CommentRepository for SqliteStore {
    async fn list_comments(&self, video: VideoId) -> Result<Vec<Comment>> {
        let rows: Vec<CommentRow> = sqlx::query_as(concat!(
            "SELECT ",
            comment_columns!(),
            " FROM comments WHERE video_id = ? AND deleted_at IS NULL ORDER BY start_ms, id"
        ))
        .bind(video.to_string())
        .fetch_all(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        rows.into_iter().map(Comment::try_from).collect()
    }

    async fn get_comment(&self, video: VideoId, id: CommentId) -> Result<Comment> {
        let row: Option<CommentRow> = sqlx::query_as(concat!(
            "SELECT ",
            comment_columns!(),
            " FROM comments WHERE id = ? AND video_id = ? AND deleted_at IS NULL"
        ))
        .bind(id.to_string())
        .bind(video.to_string())
        .fetch_optional(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        row.ok_or_else(|| comment_not_found(id))?.try_into()
    }

    async fn insert_comment(&self, comment: &Comment) -> Result<()> {
        sqlx::query(concat!(
            "INSERT INTO comments (",
            comment_columns!(),
            ") VALUES (?, ?, ?, ?, ?, ?, ?)"
        ))
        .bind(comment.id.to_string())
        .bind(comment.video.to_string())
        .bind(comment.start_ms)
        .bind(comment.end_ms)
        .bind(&comment.body)
        .bind(comment.created_at)
        .bind(comment.updated_at)
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        Ok(())
    }

    async fn update_comment(&self, comment: &Comment) -> Result<()> {
        let result = sqlx::query(
            "UPDATE comments SET start_ms = ?, end_ms = ?, body = ?, updated_at = ? \
             WHERE id = ? AND video_id = ? AND deleted_at IS NULL",
        )
        .bind(comment.start_ms)
        .bind(comment.end_ms)
        .bind(&comment.body)
        .bind(comment.updated_at)
        .bind(comment.id.to_string())
        .bind(comment.video.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(comment_not_found(comment.id));
        }
        Ok(())
    }

    async fn delete_comment(&self, video: VideoId, id: CommentId) -> Result<()> {
        let now = Utc::now();
        let result = sqlx::query(
            "UPDATE comments SET deleted_at = ?, updated_at = ? \
             WHERE id = ? AND video_id = ? AND deleted_at IS NULL",
        )
        .bind(now)
        .bind(now)
        .bind(id.to_string())
        .bind(video.to_string())
        .execute(&self.pool)
        .await
        .map_err(DomainError::storage)?;
        if result.rows_affected() == 0 {
            return Err(comment_not_found(id));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use segno_domain::{
        BeatGrid, HarmonyChord, HarmonySection, LoopRange, MarkerFields, MarkerKind, StepUnit,
        VideoSource, VideoStatus,
    };

    use super::*;

    fn sample(title: &str) -> Video {
        let mut video = Video::new_importing(VideoSource::Youtube, title, None).unwrap();
        video.source_url = Some(format!("https://youtu.be/{}", video.id));
        video.fps = Some(59.94);
        video.width = Some(1920);
        video.height = Some(1080);
        video.media_file = Some(format!("media/{}/original.mp4", video.id));
        video
    }

    #[tokio::test]
    async fn migrations_are_applied() {
        let store = SqliteStore::in_memory().await.unwrap();
        assert!(store.schema_version().await.unwrap() > 0);
    }

    #[tokio::test]
    async fn inserted_videos_are_listed_newest_first() {
        let store = SqliteStore::in_memory().await.unwrap();
        let first = sample("First");
        let second = sample("Second");
        store.insert(&first).await.unwrap();
        store.insert(&second).await.unwrap();

        let titles: Vec<_> = store
            .list()
            .await
            .unwrap()
            .into_iter()
            .map(|v| v.title)
            .collect();
        assert_eq!(titles, ["Second", "First"]);
    }

    #[tokio::test]
    async fn a_video_survives_the_round_trip() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Round trip");
        store.insert(&video).await.unwrap();

        let loaded = store.get(video.id).await.unwrap();
        assert_eq!(loaded, video);
        assert_eq!(loaded.status, VideoStatus::Importing);
    }

    #[tokio::test]
    async fn unknown_videos_are_not_found() {
        let store = SqliteStore::in_memory().await.unwrap();
        let err = store.get(VideoId::new()).await.unwrap_err();
        assert!(matches!(err, DomainError::NotFound { .. }));
    }

    #[tokio::test]
    async fn updates_save_every_field() {
        let store = SqliteStore::in_memory().await.unwrap();
        let mut video = sample("Prepared");
        store.insert(&video).await.unwrap();

        video.proxy_file = Some(format!("media/{}/proxy.mp4", video.id));
        video.thumbnails_file = Some(format!("media/{}/thumbnails.jpg", video.id));
        video.peaks_file = Some(format!("media/{}/peaks.json", video.id));
        video.attacks_file = Some(format!("media/{}/attacks.json", video.id));
        video.preparation_error = Some("no encoder".into());
        video.status = VideoStatus::Ready;
        store.update(&video).await.unwrap();

        assert_eq!(store.get(video.id).await.unwrap(), video);
    }

    #[tokio::test]
    async fn updating_an_unknown_video_is_not_found() {
        let store = SqliteStore::in_memory().await.unwrap();
        let err = store.update(&sample("Ghost")).await.unwrap_err();
        assert!(matches!(err, DomainError::NotFound { .. }));
    }

    #[tokio::test]
    async fn every_library_has_its_own_lasting_identity() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let id = SqliteStore::open(&path)
            .await
            .unwrap()
            .library_id()
            .await
            .unwrap();
        assert_eq!(id.len(), 32);

        let reopened = SqliteStore::open(&path).await.unwrap();
        assert_eq!(reopened.library_id().await.unwrap(), id);

        let other = SqliteStore::in_memory().await.unwrap();
        assert_ne!(other.library_id().await.unwrap(), id);
    }

    #[tokio::test]
    async fn tags_and_import_errors_are_saved_with_the_video() {
        let store = SqliteStore::in_memory().await.unwrap();
        let mut video = sample("Tagged");
        video.tags = vec!["Jazz".into(), "To learn".into()];
        store.insert(&video).await.unwrap();
        assert_eq!(
            store.get(video.id).await.unwrap().tags,
            ["Jazz", "To learn"]
        );

        video.tags = vec!["Ballad".into()];
        video.import_error = Some("Video unavailable".into());
        video.artist = Some("Thelonious Monk".into());
        video.year = Some(1965);
        video.movement = Some("Jazz".into());
        video.style = Some("Stride".into());
        video.key = Some("Ab major".into());
        video.other_keys = vec!["F minor".into(), "Db major".into()];
        video.sheet_music_file = Some(format!("media/{}/sheet-music.pdf", video.id));
        video.sheet_music_source = Some("https://imslp.org/".into());
        store.update(&video).await.unwrap();
        let loaded = store.list().await.unwrap();
        assert_eq!(loaded, vec![video]);
    }

    #[tokio::test]
    async fn migrations_leave_one_off_jobs_until_they_are_done() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let store = SqliteStore::open(&path).await.unwrap();
        assert!(store.pending("guess_songs").await.unwrap());
        assert!(!store.pending("unknown").await.unwrap());
        store.done("guess_songs").await.unwrap();
        let reopened = SqliteStore::open(&path).await.unwrap();
        assert!(!reopened.pending("guess_songs").await.unwrap());
    }

    #[tokio::test]
    async fn deleted_videos_leave_the_library() {
        let store = SqliteStore::in_memory().await.unwrap();
        let (kept, gone) = (sample("Kept"), sample("Gone"));
        store.insert(&kept).await.unwrap();
        store.insert(&gone).await.unwrap();
        store.delete(gone.id).await.unwrap();
        assert_eq!(store.list().await.unwrap(), vec![kept]);
        assert!(store.get(gone.id).await.is_err());
        assert!(matches!(
            store.delete(gone.id).await,
            Err(DomainError::NotFound { .. })
        ));
    }

    #[tokio::test]
    async fn studied_videos_tell_where_they_were_left_and_their_trim() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Studied");
        store.insert(&video).await.unwrap();
        assert!(store.studied().await.unwrap().is_empty());
        let mut state = VideoState {
            position_ms: 61_500,
            ..VideoState::default()
        };
        store.save_state(video.id, &state).await.unwrap();
        let studied = store.studied().await.unwrap();
        assert_eq!(studied.len(), 1);
        assert_eq!(
            (studied[0].video, studied[0].position_ms, studied[0].trim),
            (video.id, 61_500, None)
        );

        let trim = Trim {
            start_ms: 3840,
            end_ms: 135_000,
        };
        state.trim = Some(trim);
        store.save_state(video.id, &state).await.unwrap();
        assert_eq!(store.studied().await.unwrap()[0].trim, Some(trim));
    }

    #[tokio::test]
    async fn video_states_are_saved_and_replaced() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Stateful");
        store.insert(&video).await.unwrap();
        assert_eq!(store.get_state(video.id).await.unwrap(), None);

        let mut state = VideoState {
            position_ms: 42_000,
            speed: 0.8,
            step_unit: StepUnit::Beat,
            beat_grid: Some(BeatGrid {
                beats_ms: vec![500, 1100, 1700],
                beats_per_bar: 3,
                downbeat: 0,
            }),
            loop_range: Some(LoopRange {
                start_ms: 1000,
                end_ms: 9000,
                enabled: true,
            }),
            ..VideoState::default()
        };
        store.save_state(video.id, &state).await.unwrap();
        assert_eq!(
            store.get_state(video.id).await.unwrap().as_ref(),
            Some(&state)
        );

        state.position_ms = 1;
        store.save_state(video.id, &state).await.unwrap();
        assert_eq!(
            store
                .get_state(video.id)
                .await
                .unwrap()
                .unwrap()
                .position_ms,
            1
        );
    }

    #[tokio::test]
    async fn harmonic_analyses_are_saved_replaced_and_removed() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Analysed");
        store.insert(&video).await.unwrap();
        assert_eq!(store.get_harmony(video.id).await.unwrap(), None);
        assert!(store.analysed_videos().await.unwrap().is_empty());

        let mut analysis = HarmonyAnalysis {
            summary: "Two chords.".into(),
            time_signature: Some("4/4".into()),
            sources: Vec::new(),
            sections: vec![HarmonySection {
                label: "A".into(),
                first_bar: 1,
                last_bar: 2,
                key: "C major".into(),
                page: None,
                summary: None,
                chords: vec![HarmonyChord {
                    bar: 1,
                    beat: 1.0,
                    symbol: "C".into(),
                    numeral: Some("I".into()),
                    function: None,
                    key: None,
                    note: None,
                }],
                cadences: Vec::new(),
                modulations: Vec::new(),
                non_chord_tones: Vec::new(),
                voice_leading: Vec::new(),
            }],
        };
        let saved_at = store.save_harmony(video.id, &analysis).await.unwrap();
        let saved = store.get_harmony(video.id).await.unwrap().unwrap();
        assert_eq!(saved.analysis, analysis);
        assert_eq!(saved.updated_at, saved_at);
        assert_eq!(store.analysed_videos().await.unwrap(), [video.id]);

        analysis.summary = "Still two chords.".into();
        store.save_harmony(video.id, &analysis).await.unwrap();
        let saved = store.get_harmony(video.id).await.unwrap().unwrap();
        assert_eq!(saved.analysis.summary, "Still two chords.");

        assert!(store.delete_harmony(video.id).await.unwrap());
        assert!(!store.delete_harmony(video.id).await.unwrap());
        assert_eq!(store.get_harmony(video.id).await.unwrap(), None);
    }

    #[tokio::test]
    async fn markers_are_listed_in_time_order_until_deleted() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Marked");
        store.insert(&video).await.unwrap();
        let marker = |kind, start_ms, end_ms: Option<i64>| {
            Marker::new(
                video.id,
                kind,
                MarkerFields {
                    start_ms,
                    end_ms,
                    label: format!("at {start_ms}"),
                    color: None,
                },
            )
            .unwrap()
        };
        let late = marker(MarkerKind::Point, 9000, None);
        let mut section = marker(MarkerKind::Section, 1000, Some(5000));
        for item in [&late, &section] {
            store.insert_marker(item).await.unwrap();
        }

        let starts: Vec<i64> = store
            .list_markers(video.id)
            .await
            .unwrap()
            .iter()
            .map(|m| m.start_ms)
            .collect();
        assert_eq!(starts, [1000, 9000]);

        section
            .change(MarkerFields {
                start_ms: 2000,
                end_ms: Some(6000),
                label: "Chorus".into(),
                color: Some("#ff0000".into()),
            })
            .unwrap();
        store.update_marker(&section).await.unwrap();
        assert_eq!(
            store.get_marker(video.id, section.id).await.unwrap(),
            section
        );

        store.delete_marker(video.id, late.id).await.unwrap();
        assert_eq!(store.list_markers(video.id).await.unwrap(), vec![section]);
        assert!(matches!(
            store.delete_marker(video.id, late.id).await,
            Err(DomainError::NotFound { .. })
        ));
    }

    #[tokio::test]
    async fn comments_are_listed_in_time_order_until_deleted() {
        let store = SqliteStore::in_memory().await.unwrap();
        let video = sample("Commented");
        store.insert(&video).await.unwrap();
        let comment = |start_ms, end_ms, body: &str| {
            Comment::new(
                video.id,
                segno_domain::CommentFields {
                    start_ms,
                    end_ms,
                    body: body.into(),
                },
            )
            .unwrap()
        };
        let late = comment(50_000, None, "Fingering: 1-3-5");
        let mut range = comment(10_000, Some(20_000), "Pedal through the bridge");
        store.insert_comment(&late).await.unwrap();
        store.insert_comment(&range).await.unwrap();

        let bodies: Vec<String> = store
            .list_comments(video.id)
            .await
            .unwrap()
            .into_iter()
            .map(|c| c.body)
            .collect();
        assert_eq!(bodies, ["Pedal through the bridge", "Fingering: 1-3-5"]);

        range
            .change(segno_domain::CommentFields {
                start_ms: 11_000,
                end_ms: None,
                body: "**Pedal** here".into(),
            })
            .unwrap();
        store.update_comment(&range).await.unwrap();
        assert_eq!(store.get_comment(video.id, range.id).await.unwrap(), range);

        store.delete_comment(video.id, late.id).await.unwrap();
        assert_eq!(store.list_comments(video.id).await.unwrap(), vec![range]);
        assert!(store.get_comment(video.id, late.id).await.is_err());
    }

    #[tokio::test]
    async fn markers_belong_to_their_video() {
        let store = SqliteStore::in_memory().await.unwrap();
        let (mine, other) = (sample("Mine"), sample("Other"));
        store.insert(&mine).await.unwrap();
        store.insert(&other).await.unwrap();
        let marker = Marker::new(
            mine.id,
            MarkerKind::Point,
            MarkerFields {
                start_ms: 0,
                end_ms: None,
                label: String::new(),
                color: None,
            },
        )
        .unwrap();
        store.insert_marker(&marker).await.unwrap();
        assert!(store.get_marker(other.id, marker.id).await.is_err());
        assert!(store.delete_marker(other.id, marker.id).await.is_err());
    }

    #[tokio::test]
    async fn the_database_file_is_created_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let store = SqliteStore::open(&path).await.unwrap();
        store.insert(&sample("On disk")).await.unwrap();
        assert!(path.exists());
    }

    #[tokio::test]
    async fn making_the_job_tables_again_keeps_their_rows() {
        use segno_domain::{
            Artifact, ArtifactKind, ArtifactRepository, Author, Job, JobKind, JobRepository,
            NoteRevision, NoteRevisionRepository, TranscriptionParams,
        };

        // A library from before analyses, with a transcription and its notes.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let before = sqlx::migrate::Migrator {
            migrations: MIGRATOR
                .migrations
                .iter()
                .filter(|migration| migration.version < 20261208000000)
                .cloned()
                .collect(),
            ..sqlx::migrate::Migrator::DEFAULT
        };
        before.run(&pool).await.unwrap();
        let old = SqliteStore { pool };
        // Its columns then: the store writes newer ones.
        let video = sample("Before analyses");
        sqlx::query(
            "INSERT INTO videos (id, source, title, status, created_at, updated_at) \
             VALUES (?, 'youtube', ?, 'ready', ?, ?)",
        )
        .bind(video.id.to_string())
        .bind(&video.title)
        .bind(video.created_at)
        .bind(video.updated_at)
        .execute(&old.pool)
        .await
        .unwrap();
        let job = Job::transcription(video.id, TranscriptionParams::default()).unwrap();
        old.insert_job(&job).await.unwrap();
        let notes = Artifact::new(
            video.id,
            ArtifactKind::Notes,
            "notes/v1",
            "segno-engine 0.1.0",
            Some(job.id),
            format!("artifacts/{}/{}/notes.json", video.id, job.id),
        );
        old.insert_artifact(&notes).await.unwrap();
        let revision = NoteRevision::after(None, video.id, Author::Auto, notes.id, None);
        old.insert_revision(&revision).await.unwrap();
        old.pool.close().await;

        let store = SqliteStore::open(&path).await.unwrap();
        assert_eq!(store.get_job(job.id).await.unwrap(), job);
        assert_eq!(store.get_artifact(notes.id).await.unwrap(), notes);
        assert_eq!(
            store.latest_revision(video.id).await.unwrap(),
            Some(revision)
        );
        // The new kinds are allowed, and the keys still hold.
        store.insert_job(&Job::analysis(video.id)).await.unwrap();
        assert_eq!(store.latest_jobs(JobKind::Analysis).await.unwrap().len(), 1);
        let problems: Vec<(String,)> =
            sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        assert!(problems.is_empty());
        let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(foreign_keys, 1);
        let orphan = Job::analysis(VideoId::new());
        assert!(store.insert_job(&orphan).await.is_err());
    }

    #[tokio::test]
    async fn narrow_pipeline_updates_preserve_concurrent_user_edits() {
        let store = SqliteStore::in_memory().await.unwrap();
        let mut video = Video::new_importing(
            VideoSource::Youtube,
            "YouTube 7A12z9S4F8U",
            Some("https://www.youtube.com/watch?v=7A12z9S4F8U".into()),
        )
        .unwrap();
        store.insert(&video).await.unwrap();

        // User edits title, artist, year, key, tags and attaches sheet music while download runs.
        let tags = vec!["Jazz".to_owned(), "Stride".to_owned()];
        video
            .edit(segno_domain::VideoChanges {
                title: Some("My Nocturne"),
                artist: Some(Some("Chopin")),
                year: Some(Some(1832)),
                key: Some(Some("Eb major")),
                tags: Some(&tags),
                ..segno_domain::VideoChanges::default()
            })
            .unwrap();
        store.update_details(&video).await.unwrap();
        store
            .set_sheet_music(
                video.id,
                Some(&format!("media/{}/sheet-music.pdf", video.id)),
                Some("https://imslp.org/"),
            )
            .await
            .unwrap();

        // Download details, result and preparation updates arrive afterward.
        store
            .set_download_details(
                video.id,
                &DownloadDetails {
                    initial_title: "YouTube 7A12z9S4F8U".into(),
                    title: Some("Fetched Title".into()),
                    artist: Some("Fetched Artist".into()),
                    channel: Some("PianoChannel".into()),
                    duration_ms: Some(120_000),
                },
            )
            .await
            .unwrap();
        store
            .set_download_result(
                video.id,
                &DownloadResult {
                    media_file: format!("media/{}/original.mp4", video.id),
                    duration_ms: 120_500,
                    fps: Some(60.0),
                    width: Some(1920),
                    height: Some(1080),
                },
            )
            .await
            .unwrap();
        store
            .set_preparation_files(
                video.id,
                &PreparationFiles {
                    peaks_file: Some(format!("media/{}/peaks.json", video.id)),
                    ..PreparationFiles::default()
                },
            )
            .await
            .unwrap();

        let loaded = store.get(video.id).await.unwrap();
        assert_eq!(loaded.title, "My Nocturne");
        assert_eq!(loaded.artist.as_deref(), Some("Chopin"));
        assert_eq!(loaded.year, Some(1832));
        assert_eq!(loaded.key.as_deref(), Some("Eb major"));
        assert_eq!(loaded.tags, ["Jazz", "Stride"]);
        assert!(loaded.sheet_music_file.is_some());
        assert_eq!(
            loaded.sheet_music_source.as_deref(),
            Some("https://imslp.org/")
        );
        assert_eq!(loaded.channel.as_deref(), Some("PianoChannel"));
        assert_eq!(loaded.status, VideoStatus::Ready);
        assert!(loaded.peaks_file.is_some());
    }

    #[tokio::test]
    async fn point_lookups_unique_source_url_and_deleted_filtering_work() {
        let store = SqliteStore::in_memory().await.unwrap();
        let url = "https://www.youtube.com/watch?v=7A12z9S4F8U";
        let mut video =
            Video::new_importing(VideoSource::Youtube, "Song", Some(url.into())).unwrap();
        video.tags = vec!["Jazz".into()];
        store.insert(&video).await.unwrap();

        // Duplicate active source_url is rejected by the partial unique index.
        let dup = Video::new_importing(VideoSource::Youtube, "Dup", Some(url.into())).unwrap();
        assert!(matches!(
            store.insert(&dup).await,
            Err(DomainError::Conflict(_))
        ));
        assert_eq!(
            store.find_by_source_url(url).await.unwrap().map(|v| v.id),
            Some(video.id)
        );

        let state = VideoState {
            position_ms: 4_000,
            ..VideoState::default()
        };
        store.save_state(video.id, &state).await.unwrap();
        assert_eq!(
            store
                .studied_of(video.id)
                .await
                .unwrap()
                .map(|s| s.position_ms),
            Some(4_000)
        );

        let harmony = HarmonyAnalysis {
            summary: "Simple.".into(),
            time_signature: None,
            sources: Vec::new(),
            sections: vec![HarmonySection {
                label: "A".into(),
                first_bar: 1,
                last_bar: 1,
                key: "C major".into(),
                page: None,
                summary: None,
                chords: Vec::new(),
                cadences: Vec::new(),
                modulations: Vec::new(),
                non_chord_tones: Vec::new(),
                voice_leading: Vec::new(),
            }],
        };
        store.save_harmony(video.id, &harmony).await.unwrap();
        assert!(store.has_harmony(video.id).await.unwrap());

        // Soft-deleting hides the video from point lookups, aggregates, and unique constraint.
        store.delete(video.id).await.unwrap();
        assert!(store.find_by_source_url(url).await.unwrap().is_none());
        assert!(store.studied_of(video.id).await.unwrap().is_none());
        assert!(store.studied().await.unwrap().is_empty());
        assert!(!store.has_harmony(video.id).await.unwrap());
        assert!(store.analysed_videos().await.unwrap().is_empty());
        assert!(store.tags(None).await.unwrap().is_empty());

        // Re-inserting the same URL after soft-delete succeeds.
        let readded =
            Video::new_importing(VideoSource::Youtube, "Song Again", Some(url.into())).unwrap();
        store.insert(&readded).await.unwrap();
    }
}
