//! The notes of a video. Notes are the musical source of truth: MIDI files, playback, the
//! score and the analysis all come from the latest revision of the note set. Each
//! transcription or saved correction makes a new revision, and older ones are kept.
//!
//! The notes themselves live in files the pipelines make (artifacts, never changed), in the
//! `notes/v1` format of `schemas/artifacts/notes.v1.json`.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::ids::entity_id;
use crate::{DomainError, JobId, Result, VideoId};

entity_id!(
    /// Identifier of an artifact.
    ArtifactId,
    "artifact"
);

entity_id!(
    /// Identifier of a revision of a video's notes.
    RevisionId,
    "note revision"
);

/// What an artifact holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactKind {
    /// Where the keyboard is in the picture, and which key is which (`keyboard/v1`).
    Keyboard,
    /// The notes played (`notes/v1`).
    Notes,
}

impl ArtifactKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Keyboard => "keyboard",
            Self::Notes => "notes",
        }
    }
}

impl FromStr for ArtifactKind {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "keyboard" => Ok(Self::Keyboard),
            "notes" => Ok(Self::Notes),
            other => Err(DomainError::Invalid(format!(
                "unknown artifact kind: {other}"
            ))),
        }
    }
}

/// A file a pipeline made, never changed afterwards.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Artifact {
    pub id: ArtifactId,
    pub video: VideoId,
    pub kind: ArtifactKind,
    /// JSON Schema of the file, as `notes/v1`.
    pub schema: String,
    /// What made it, with its version: `segno-engine 0.1.0`, or `user` for an edit.
    pub producer: String,
    /// The job that made it, if a job did.
    pub job: Option<JobId>,
    /// Library-relative path of the file.
    pub path: String,
    pub created_at: DateTime<Utc>,
}

impl Artifact {
    pub fn new(
        video: VideoId,
        kind: ArtifactKind,
        producer: &str,
        job: Option<JobId>,
        path: String,
    ) -> Self {
        let schema = match kind {
            ArtifactKind::Keyboard => "keyboard/v1",
            ArtifactKind::Notes => "notes/v1",
        };
        Self {
            id: ArtifactId::new(),
            video,
            kind,
            schema: schema.into(),
            producer: producer.into(),
            job,
            path,
            created_at: Utc::now(),
        }
    }
}

/// Who made a revision of the notes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Author {
    /// A transcription.
    Auto,
    /// The user, correcting the notes.
    User,
}

impl Author {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::User => "user",
        }
    }
}

impl FromStr for Author {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "auto" => Ok(Self::Auto),
            "user" => Ok(Self::User),
            other => Err(DomainError::Invalid(format!(
                "unknown revision author: {other}"
            ))),
        }
    }
}

/// One version of a video's notes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteRevision {
    pub id: RevisionId,
    pub video: VideoId,
    /// 1 for the first; each new revision takes the next number.
    pub number: u32,
    /// The revision it was made from.
    pub parent: Option<RevisionId>,
    pub author: Author,
    /// The `notes/v1` artifact.
    pub notes: ArtifactId,
    /// The `keyboard/v1` artifact of the transcription it comes from.
    pub keyboard: Option<ArtifactId>,
    pub created_at: DateTime<Utc>,
}

impl NoteRevision {
    /// The revision after `latest` (the first if there is none).
    pub fn after(
        latest: Option<&NoteRevision>,
        video: VideoId,
        author: Author,
        notes: ArtifactId,
        keyboard: Option<ArtifactId>,
    ) -> Self {
        Self {
            id: RevisionId::new(),
            video,
            number: latest.map_or(1, |latest| latest.number + 1),
            parent: latest.map(|latest| latest.id),
            author,
            notes,
            keyboard,
            created_at: Utc::now(),
        }
    }
}

/// Port: persistence of the artifacts.
#[async_trait]
pub trait ArtifactRepository: Send + Sync {
    async fn insert_artifact(&self, artifact: &Artifact) -> Result<()>;

    /// One artifact, or [`DomainError::NotFound`].
    async fn get_artifact(&self, id: ArtifactId) -> Result<Artifact>;
}

/// Port: persistence of the revisions of the notes.
#[async_trait]
pub trait NoteRevisionRepository: Send + Sync {
    /// Fails with [`DomainError::Conflict`] if the video already has a revision with its number.
    async fn insert_revision(&self, revision: &NoteRevision) -> Result<()>;

    /// The newest revision of a video's notes, if it has any.
    async fn latest_revision(&self, video: VideoId) -> Result<Option<NoteRevision>>;

    /// A video's revision by number, or [`DomainError::NotFound`].
    async fn get_revision(&self, video: VideoId, number: u32) -> Result<NoteRevision>;

    /// The number of the newest revision of every video that has notes.
    async fn latest_revision_numbers(&self) -> Result<Vec<(VideoId, u32)>>;
}

/// Which hand plays a note.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Hand {
    #[serde(rename = "L")]
    Left,
    #[serde(rename = "R")]
    Right,
}

/// What found a note.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteSource {
    Vision,
    Audio,
}

/// One note of `notes/v1`. Times are seconds from the start of the video.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Note {
    /// Unique within the note set, as `n_0412`.
    pub id: String,
    /// MIDI note number (60 is middle C).
    pub pitch: u8,
    pub onset: f64,
    pub offset: f64,
    /// How hard it was played, 1 to 127; `None` when unknown (vision alone).
    pub velocity: Option<u8>,
    /// `None` when the hands are not told apart.
    pub hand: Option<Hand>,
    /// The colour the video drew the note in, numbered from the lowest-pitched one.
    pub track: Option<u32>,
    /// 0 for a guess, 1 for certain.
    pub confidence: f64,
    pub sources: Vec<NoteSource>,
}

/// A `notes/v1` document: the notes played in a video, by onset then pitch.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoteSet {
    /// Always `notes/v1`.
    pub schema: String,
    pub notes: Vec<Note>,
}

impl NoteSet {
    pub const SCHEMA: &'static str = "notes/v1";

    /// The notes if they make sense, or [`DomainError::Invalid`] saying what does not.
    pub fn validated(self) -> Result<Self> {
        let invalid = |what: String| Err(DomainError::Invalid(what));
        if self.schema != Self::SCHEMA {
            return invalid(format!("not a {} document: {}", Self::SCHEMA, self.schema));
        }
        let mut ids = std::collections::HashSet::new();
        for note in &self.notes {
            if note.pitch > 127 || note.velocity.is_some_and(|v| !(1..=127).contains(&v)) {
                return invalid(format!("note {}: pitch or velocity out of range", note.id));
            }
            if !(note.onset >= 0.0 && note.offset >= note.onset) {
                return invalid(format!("note {}: it must end after it starts", note.id));
            }
            if !(0.0..=1.0).contains(&note.confidence) || note.sources.is_empty() {
                return invalid(format!("note {}: confidence or sources missing", note.id));
            }
            if !ids.insert(note.id.as_str()) {
                return invalid(format!("note {} appears twice", note.id));
            }
        }
        Ok(self)
    }
}

/// The range of keys of the keyboard a transcription found, from a `keyboard/v1` document.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeyRange {
    pub lowest: u8,
    pub highest: u8,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, pitch: u8, onset: f64, offset: f64) -> Note {
        Note {
            id: id.into(),
            pitch,
            onset,
            offset,
            velocity: None,
            hand: Some(Hand::Right),
            track: Some(1),
            confidence: 0.95,
            sources: vec![NoteSource::Vision],
        }
    }

    #[test]
    fn reads_the_engines_notes() {
        let json = r#"{"schema": "notes/v1", "notes": [{"id": "n_0001", "pitch": 63,
            "onset": 12.345, "offset": 12.89, "velocity": null, "hand": "L", "track": 0,
            "confidence": 0.98, "sources": ["vision"]}]}"#;
        let set: NoteSet = serde_json::from_str(json).unwrap();
        let set = set.validated().unwrap();
        assert_eq!(set.notes[0].hand, Some(Hand::Left));
        assert_eq!(set.notes[0].pitch, 63);
    }

    #[test]
    fn nonsense_is_rejected() {
        let set = |notes| NoteSet {
            schema: "notes/v1".into(),
            notes,
        };
        for bad in [
            set(vec![note("a", 128, 0.0, 1.0)]),
            set(vec![note("a", 60, 2.0, 1.0)]),
            set(vec![note("a", 60, 0.0, 1.0), note("a", 62, 0.0, 1.0)]),
            NoteSet {
                schema: "notes/v2".into(),
                notes: vec![],
            },
        ] {
            assert!(bad.validated().is_err());
        }
    }

    #[test]
    fn revisions_are_numbered_from_one_after_their_parent() {
        let video = VideoId::new();
        let first = NoteRevision::after(None, video, Author::Auto, ArtifactId::new(), None);
        assert_eq!((first.number, first.parent), (1, None));
        let second =
            NoteRevision::after(Some(&first), video, Author::User, ArtifactId::new(), None);
        assert_eq!((second.number, second.parent), (2, Some(first.id)));
    }
}
