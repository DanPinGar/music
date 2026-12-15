use std::fmt;
use std::str::FromStr;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::musical_key::{clean_other_keys, parse_key};
use crate::{DomainError, MediaInfo, Result, SongDetails};

/// Identifier of a video in the library.
///
/// UUIDv7: time-ordered, so ids sort by creation and are safe to merge when
/// libraries are synchronised in the future.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct VideoId(Uuid);

impl VideoId {
    pub fn new() -> Self {
        Self(Uuid::now_v7())
    }

    pub fn from_uuid(uuid: Uuid) -> Self {
        Self(uuid)
    }

    pub fn as_uuid(&self) -> Uuid {
        self.0
    }
}

impl Default for VideoId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for VideoId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

impl FromStr for VideoId {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        Uuid::parse_str(s)
            .map(Self)
            .map_err(|_| DomainError::Invalid(format!("invalid video id: {s}")))
    }
}

/// Where a video came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VideoSource {
    Youtube,
    File,
}

impl VideoSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Youtube => "youtube",
            Self::File => "file",
        }
    }
}

impl FromStr for VideoSource {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "youtube" => Ok(Self::Youtube),
            "file" => Ok(Self::File),
            other => Err(DomainError::Invalid(format!(
                "unknown video source: {other}"
            ))),
        }
    }
}

/// Lifecycle of a library entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VideoStatus {
    /// Being downloaded, imported or prepared for navigation.
    Importing,
    /// Ready to be played.
    Ready,
    /// The import failed; the entry is kept so the user can retry or remove it.
    Failed,
}

impl VideoStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Importing => "importing",
            Self::Ready => "ready",
            Self::Failed => "failed",
        }
    }
}

impl FromStr for VideoStatus {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "importing" => Ok(Self::Importing),
            "ready" => Ok(Self::Ready),
            "failed" => Ok(Self::Failed),
            other => Err(DomainError::Invalid(format!(
                "unknown video status: {other}"
            ))),
        }
    }
}

/// A video in the library.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Video {
    pub id: VideoId,
    pub source: VideoSource,
    pub source_url: Option<String>,
    /// The song's title: what the library shows first.
    pub title: String,
    /// Who wrote or plays the song.
    pub artist: Option<String>,
    /// The year the song (or its album) was published: the library is sorted by it.
    pub year: Option<i32>,
    /// The artistic movement or period the song belongs to ("Barroco", "Jazz"…), in the user's
    /// words.
    pub movement: Option<String>,
    /// Its style or form within the movement ("Stride", "Nocturno"…), in the user's words.
    pub style: Option<String>,
    /// The key the song is written in: one of [`crate::KEYS`] ("Eb major").
    pub key: Option<String>,
    /// Other keys the song passes through, in order: each one of [`crate::KEYS`].
    pub other_keys: Vec<String>,
    /// The song's sheet music, a PDF, relative to the library folder.
    pub sheet_music_file: Option<String>,
    /// Where the sheet music came from (a web address), if known.
    pub sheet_music_source: Option<String>,
    /// The YouTube channel the video comes from.
    pub channel: Option<String>,
    pub duration_ms: Option<i64>,
    pub fps: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub status: VideoStatus,
    /// Playable media, relative to the library folder (e.g. `media/<id>/original.mp4`).
    pub media_file: Option<String>,
    /// Copy of the media re-encoded for instant seeking (frequent keyframes, no B-frames).
    pub proxy_file: Option<String>,
    /// Sprite of one thumbnail per second (see [`crate::ThumbnailSprite`]).
    pub thumbnails_file: Option<String>,
    /// Waveform peaks of the audio, as JSON.
    pub peaks_file: Option<String>,
    /// Attacks (note onsets) found in the audio, as JSON.
    pub attacks_file: Option<String>,
    /// Why preparing the media for navigation failed, if it did.
    pub preparation_error: Option<String>,
    /// Why the download or import failed, if it did (status failed).
    pub import_error: Option<String>,
    /// The user's labels for organising the library ("Jazz", "To learn"…).
    pub tags: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

const MAX_TAGS: usize = 20;
const MAX_TAG_CHARS: usize = 40;
const MAX_TITLE_CHARS: usize = 300;
const MAX_ARTIST_CHARS: usize = 200;
const MAX_MOVEMENT_CHARS: usize = 80;
const YEARS: std::ops::RangeInclusive<i32> = 1..=9999;

/// Changes to a video's details: each field only when given; `Some(None)` clears it.
#[derive(Debug, Clone, Copy, Default)]
pub struct VideoChanges<'a> {
    pub title: Option<&'a str>,
    pub artist: Option<Option<&'a str>>,
    pub year: Option<Option<i32>>,
    pub movement: Option<Option<&'a str>>,
    pub style: Option<Option<&'a str>>,
    /// One of [`crate::KEYS`], however it is written ("e♭ major").
    pub key: Option<Option<&'a str>>,
    /// Replaces the other keys the song passes through.
    pub other_keys: Option<&'a [String]>,
    pub tags: Option<&'a [String]>,
}

/// An optional text change: trimmed, empty meaning none, at most `max` characters.
fn optional_text(
    change: Option<Option<&str>>,
    max: usize,
    what: &str,
) -> Result<Option<Option<String>>> {
    change
        .map(|text| {
            let text = text.map(str::trim).filter(|text| !text.is_empty());
            if text.is_some_and(|text| text.chars().count() > max) {
                return Err(DomainError::Invalid(format!(
                    "{what} has at most {max} characters"
                )));
            }
            Ok(text.map(str::to_owned))
        })
        .transpose()
}

/// Tags trimmed, without empty ones or repeats (ignoring case), in the order given.
pub fn clean_tags(tags: &[String]) -> Result<Vec<String>> {
    let mut clean: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.trim();
        if tag.is_empty() || clean.iter().any(|kept| kept.eq_ignore_ascii_case(tag)) {
            continue;
        }
        if tag.chars().count() > MAX_TAG_CHARS {
            return Err(DomainError::Invalid(format!(
                "tags are at most {MAX_TAG_CHARS} characters"
            )));
        }
        clean.push(tag.to_owned());
    }
    if clean.len() > MAX_TAGS {
        return Err(DomainError::Invalid(format!(
            "a video has at most {MAX_TAGS} tags"
        )));
    }
    Ok(clean)
}

impl Video {
    /// Whether the media still needs preparing for navigation (and has not failed already).
    pub fn needs_preparation(&self) -> bool {
        self.media_file.is_some()
            && self.preparation_error.is_none()
            && (self.proxy_file.is_none()
                || self.thumbnails_file.is_none()
                || self.peaks_file.is_none()
                || self.attacks_file.is_none())
    }

    /// Changes the song's title, artist, year, movement, style and keys and replaces the tags,
    /// each only when given. The other keys never repeat the song's own key.
    /// Nothing changes if any of them is not valid.
    pub fn edit(&mut self, changes: VideoChanges<'_>) -> Result<()> {
        let title = changes
            .title
            .map(|title| {
                let title = title.trim();
                if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
                    return Err(DomainError::Invalid(format!(
                        "a title has between 1 and {MAX_TITLE_CHARS} characters"
                    )));
                }
                Ok(title.to_owned())
            })
            .transpose()?;
        let artist = optional_text(changes.artist, MAX_ARTIST_CHARS, "an artist")?;
        let movement = optional_text(changes.movement, MAX_MOVEMENT_CHARS, "a movement")?;
        let style = optional_text(changes.style, MAX_MOVEMENT_CHARS, "a style")?;
        if let Some(Some(year)) = changes.year
            && !YEARS.contains(&year)
        {
            return Err(DomainError::Invalid(format!(
                "a year is between {} and {}",
                YEARS.start(),
                YEARS.end()
            )));
        }
        let key = changes
            .key
            .map(|key| {
                key.filter(|key| !key.trim().is_empty())
                    .map(parse_key)
                    .transpose()
            })
            .transpose()?;
        let own_key = key.unwrap_or(self.key.as_deref());
        let other_keys = changes
            .other_keys
            .map(|keys| clean_other_keys(keys, own_key))
            .transpose()?;
        let tags = changes.tags.map(clean_tags).transpose()?;

        if let Some(title) = title {
            self.title = title;
        }
        if let Some(artist) = artist {
            self.artist = artist;
        }
        if let Some(year) = changes.year {
            self.year = year;
        }
        if let Some(movement) = movement {
            self.movement = movement;
        }
        if let Some(style) = style {
            self.style = style;
        }
        if let Some(key) = key {
            self.key = key.map(str::to_owned);
        }
        if let Some(other_keys) = other_keys {
            self.other_keys = other_keys;
        }
        let own_key = self.key.clone();
        self.other_keys
            .retain(|other| Some(other) != own_key.as_ref());
        if let Some(tags) = tags {
            self.tags = tags;
        }
        self.updated_at = Utc::now();
        Ok(())
    }

    /// Takes the song's title and artist from `song` (an empty title is not taken). The year
    /// stays as it is: only the user gives it.
    pub fn apply_song(&mut self, song: SongDetails) {
        let title = song.title.trim();
        if !title.is_empty() {
            self.title = title.chars().take(MAX_TITLE_CHARS).collect();
        }
        self.artist = song
            .artist
            .map(|artist| {
                artist
                    .trim()
                    .chars()
                    .take(MAX_ARTIST_CHARS)
                    .collect::<String>()
            })
            .filter(|artist| !artist.is_empty());
        self.updated_at = Utc::now();
    }

    /// Copies the technical facts of the media into the entry.
    pub fn apply_media_info(&mut self, info: &MediaInfo) {
        self.duration_ms = Some(info.duration_ms);
        self.fps = info.fps;
        self.width = info.width;
        self.height = info.height;
        self.updated_at = Utc::now();
    }

    /// Creates a library entry that is still being imported.
    pub fn new_importing(
        source: VideoSource,
        title: &str,
        source_url: Option<String>,
    ) -> Result<Self> {
        let title = title.trim();
        if title.is_empty() {
            return Err(DomainError::Invalid("a video needs a title".into()));
        }
        let now = Utc::now();
        Ok(Self {
            id: VideoId::new(),
            source,
            source_url,
            title: title.to_owned(),
            artist: None,
            year: None,
            movement: None,
            style: None,
            key: None,
            other_keys: Vec::new(),
            sheet_music_file: None,
            sheet_music_source: None,
            channel: None,
            duration_ms: None,
            fps: None,
            width: None,
            height: None,
            status: VideoStatus::Importing,
            media_file: None,
            proxy_file: None,
            thumbnails_file: None,
            peaks_file: None,
            attacks_file: None,
            preparation_error: None,
            import_error: None,
            tags: Vec::new(),
            created_at: now,
            updated_at: now,
        })
    }
}

/// Narrow update for derived preparation files: only non-`None` fields are written, leaving
/// user-edited metadata, keys, tags and sheet music untouched.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PreparationFiles {
    pub peaks_file: Option<String>,
    pub attacks_file: Option<String>,
    pub proxy_file: Option<String>,
    pub thumbnails_file: Option<String>,
}

/// Narrow update recorded once YouTube metadata is fetched: fills the title only if it has not
/// been edited away from `initial_title`, fills the artist only if still unset, and never
/// touches user tags, keys, year, movement, style or sheet music.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DownloadDetails {
    /// The title the video had when the download started (typically `"YouTube <id>"`).
    pub initial_title: String,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub channel: Option<String>,
    pub duration_ms: Option<i64>,
}

/// Narrow update recorded once a YouTube download finishes probing: sets media metadata and
/// status without touching user-edited fields.
#[derive(Debug, Clone, PartialEq)]
pub struct DownloadResult {
    pub media_file: String,
    pub duration_ms: i64,
    pub fps: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

/// Port: persistence of the videos in the library.
#[async_trait]
pub trait VideoRepository: Send + Sync {
    /// All videos that have not been deleted, newest first.
    async fn list(&self) -> Result<Vec<Video>>;

    /// One video, or [`DomainError::NotFound`].
    async fn get(&self, id: VideoId) -> Result<Video>;

    /// One non-deleted video with `source_url`, if any.
    async fn find_by_source_url(&self, source_url: &str) -> Result<Option<Video>>;

    async fn insert(&self, video: &Video) -> Result<()>;

    /// Saves every field of an existing video, as given (callers set `updated_at`).
    async fn update(&self, video: &Video) -> Result<()>;

    /// Saves only the user-editable song metadata and tags, without overwriting background
    /// pipeline columns or sheet music.
    async fn update_details(&self, video: &Video) -> Result<()>;

    /// Updates only `sheet_music_file` and `sheet_music_source`.
    async fn set_sheet_music(
        &self,
        id: VideoId,
        file: Option<&str>,
        source: Option<&str>,
    ) -> Result<()>;

    /// Updates only non-`None` preparation file columns (`peaks_file`, `attacks_file`,
    /// `proxy_file`, `thumbnails_file`).
    async fn set_preparation_files(&self, id: VideoId, files: &PreparationFiles) -> Result<()>;

    /// Updates only `preparation_error`.
    async fn set_preparation_error(&self, id: VideoId, error: Option<&str>) -> Result<()>;

    /// Updates only YouTube metadata fetched at the start of a download, preserving any
    /// concurrent user edits.
    async fn set_download_details(&self, id: VideoId, details: &DownloadDetails) -> Result<()>;

    /// Updates only the downloaded media file, technical facts, and `ready` status.
    async fn set_download_result(&self, id: VideoId, result: &DownloadResult) -> Result<()>;

    /// Marks a download as failed (`status = failed`, `import_error`, `media_file = NULL`).
    async fn set_download_failed(&self, id: VideoId, error: &str) -> Result<()>;

    /// Resets a failed download back to `importing` with `import_error = NULL`.
    async fn set_download_retrying(&self, id: VideoId) -> Result<()>;

    /// Removes a video from the library (softly, for future sync), or
    /// [`DomainError::NotFound`].
    async fn delete(&self, id: VideoId) -> Result<()>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_videos_start_importing_with_a_trimmed_title() {
        let video = Video::new_importing(VideoSource::File, "  Nocturne  ", None).unwrap();
        assert_eq!(video.title, "Nocturne");
        assert_eq!(video.status, VideoStatus::Importing);
        assert_eq!(video.created_at, video.updated_at);
    }

    #[test]
    fn a_title_is_required() {
        let err = Video::new_importing(VideoSource::File, "   ", None).unwrap_err();
        assert!(matches!(err, DomainError::Invalid(_)));
    }

    #[test]
    fn tags_are_trimmed_and_kept_once() {
        let tags: Vec<String> = ["  Jazz ", "jazz", "", "To learn", "JAZZ"]
            .map(String::from)
            .to_vec();
        assert_eq!(clean_tags(&tags).unwrap(), ["Jazz", "To learn"]);
        assert!(clean_tags(&["x".repeat(41)]).is_err());
    }

    #[test]
    fn videos_are_renamed_and_tagged() {
        let mut video = Video::new_importing(VideoSource::File, "clip", None).unwrap();
        let tags = ["Ballad".to_owned()];
        video
            .edit(VideoChanges {
                title: Some("  Dinah  "),
                artist: Some(Some(" Thelonious Monk ")),
                year: Some(Some(1965)),
                movement: Some(Some(" Jazz ")),
                style: Some(Some("Stride")),
                tags: Some(&tags),
                ..VideoChanges::default()
            })
            .unwrap();
        assert_eq!(
            (
                video.title.as_str(),
                video.artist.as_deref(),
                video.year,
                video.tags.as_slice()
            ),
            (
                "Dinah",
                Some("Thelonious Monk"),
                Some(1965),
                tags.as_slice()
            )
        );
        assert_eq!(
            (video.movement.as_deref(), video.style.as_deref()),
            (Some("Jazz"), Some("Stride"))
        );

        video.edit(VideoChanges::default()).unwrap();
        assert_eq!(
            (video.title.as_str(), video.artist.as_deref()),
            ("Dinah", Some("Thelonious Monk"))
        );
        video
            .edit(VideoChanges {
                artist: Some(Some("  ")),
                year: Some(None),
                style: Some(None),
                ..VideoChanges::default()
            })
            .unwrap();
        assert_eq!((video.artist.as_deref(), video.year), (None, None));
        assert_eq!(
            (video.movement.as_deref(), video.style.as_deref()),
            (Some("Jazz"), None),
            "only what is given changes"
        );

        for wrong in [
            VideoChanges {
                title: Some("  "),
                ..VideoChanges::default()
            },
            VideoChanges {
                title: Some("Kept?"),
                year: Some(Some(12_000)),
                ..VideoChanges::default()
            },
            VideoChanges {
                title: Some("Kept?"),
                movement: Some(Some(&"x".repeat(81))),
                ..VideoChanges::default()
            },
        ] {
            assert!(video.edit(wrong).is_err());
        }
        assert_eq!(video.title, "Dinah", "a refused edit changes nothing");
    }

    #[test]
    fn keys_are_set_cleared_and_never_repeated() {
        let mut video = Video::new_importing(VideoSource::File, "Nocturne", None).unwrap();
        let others = ["c minor".to_owned(), "Bb major".to_owned()];
        video
            .edit(VideoChanges {
                key: Some(Some("E♭ major")),
                other_keys: Some(&others),
                ..VideoChanges::default()
            })
            .unwrap();
        assert_eq!(video.key.as_deref(), Some("Eb major"));
        assert_eq!(video.other_keys, ["C minor", "Bb major"]);

        video
            .edit(VideoChanges {
                key: Some(Some("Bb major")),
                ..VideoChanges::default()
            })
            .unwrap();
        assert_eq!(
            video.other_keys,
            ["C minor"],
            "the new own key leaves the others"
        );

        let wrong = ["Dorian".to_owned()];
        assert!(
            video
                .edit(VideoChanges {
                    title: Some("Kept?"),
                    other_keys: Some(&wrong),
                    ..VideoChanges::default()
                })
                .is_err()
        );
        assert!(
            video
                .edit(VideoChanges {
                    key: Some(Some("H major")),
                    ..VideoChanges::default()
                })
                .is_err()
        );
        assert_eq!(video.title, "Nocturne");

        video
            .edit(VideoChanges {
                key: Some(Some(" ")),
                other_keys: Some(&[]),
                ..VideoChanges::default()
            })
            .unwrap();
        assert_eq!((video.key, video.other_keys), (None, Vec::<String>::new()));
    }

    #[test]
    fn ids_round_trip_through_text() {
        let id = VideoId::new();
        assert_eq!(id.to_string().parse::<VideoId>().unwrap(), id);
        assert!("not-a-uuid".parse::<VideoId>().is_err());
    }

    #[test]
    fn enums_round_trip_through_their_storage_names() {
        for source in [VideoSource::Youtube, VideoSource::File] {
            assert_eq!(source.as_str().parse::<VideoSource>().unwrap(), source);
        }
        for status in [
            VideoStatus::Importing,
            VideoStatus::Ready,
            VideoStatus::Failed,
        ] {
            assert_eq!(status.as_str().parse::<VideoStatus>().unwrap(), status);
        }
    }
}
