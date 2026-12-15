//! The notes of a video. Notes are the musical source of truth: MIDI files, playback, the
//! score and the analysis all come from the latest revision of the note set. Each
//! transcription or saved correction makes a new revision, and older ones are kept.
//!
//! The notes themselves live in files (artifacts, never changed): the engine writes them in the
//! `notes/v1` format of `schemas/artifacts/notes.v1.json`, and the note editor saves the user's
//! revisions in `notes/v2` (`schemas/artifacts/notes.v2.json`), where a note may come from the
//! user.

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
    /// The notes played (`notes/v1` or `notes/v2`).
    Notes,
    /// The pedals heard with the notes (`pedals/v1`).
    Pedals,
    /// The beats and bars of the sound (`beats/v1`).
    Beats,
    /// The sections of the piece, as its sound suggests them (`sections/v1`).
    Sections,
}

impl ArtifactKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Keyboard => "keyboard",
            Self::Notes => "notes",
            Self::Pedals => "pedals",
            Self::Beats => "beats",
            Self::Sections => "sections",
        }
    }
}

impl FromStr for ArtifactKind {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "keyboard" => Ok(Self::Keyboard),
            "notes" => Ok(Self::Notes),
            "pedals" => Ok(Self::Pedals),
            "beats" => Ok(Self::Beats),
            "sections" => Ok(Self::Sections),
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
    /// The engine's `keyboard/v1` documents.
    pub const KEYBOARD_SCHEMA: &'static str = "keyboard/v1";
    /// The engine's `pedals/v1` documents.
    pub const PEDALS_SCHEMA: &'static str = "pedals/v1";
    /// The engine's `beats/v1` documents.
    pub const BEATS_SCHEMA: &'static str = "beats/v1";
    /// The engine's `sections/v1` documents.
    pub const SECTIONS_SCHEMA: &'static str = "sections/v1";
    /// What made the artifacts of the note editor.
    pub const USER: &'static str = "user";

    pub fn new(
        video: VideoId,
        kind: ArtifactKind,
        schema: &str,
        producer: &str,
        job: Option<JobId>,
        path: String,
    ) -> Self {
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
    /// The notes artifact (`notes/v1` or `notes/v2`).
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

/// How a new note revision relates to the video's existing revisions during an atomic commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RevisionParent {
    /// Automatic transcription: stacks on top of whatever revision is newest when the
    /// transaction begins (`MAX(number) + 1`), keeping the supplied `keyboard`.
    Latest,
    /// User edit: requires the newest revision number to still equal `expected` (`None` when the
    /// video has no revisions yet), failing with [`DomainError::Conflict`] otherwise, and
    /// inherits the parent revision's `keyboard` when `keyboard` is `None`.
    Expected(Option<u32>),
}

/// Port: persistence of the artifacts.
#[async_trait]
pub trait ArtifactRepository: Send + Sync {
    async fn insert_artifact(&self, artifact: &Artifact) -> Result<()>;

    /// Inserts every artifact in `artifacts` atomically inside one transaction.
    async fn insert_artifacts(&self, artifacts: &[Artifact]) -> Result<()>;

    /// One artifact, or [`DomainError::NotFound`].
    async fn get_artifact(&self, id: ArtifactId) -> Result<Artifact>;

    /// A video's newest artifact of `kind`, if it has one.
    async fn latest_artifact(&self, video: VideoId, kind: ArtifactKind)
    -> Result<Option<Artifact>>;
}

/// Port: persistence of the revisions of the notes.
#[async_trait]
pub trait NoteRevisionRepository: Send + Sync {
    /// Fails with [`DomainError::Conflict`] if the video already has a revision with its number.
    async fn insert_revision(&self, revision: &NoteRevision) -> Result<()>;

    /// Atomically inserts `artifacts` and appends a new note revision in one transaction,
    /// returning the committed revision.
    async fn commit_revision(
        &self,
        video: VideoId,
        artifacts: &[Artifact],
        author: Author,
        notes: ArtifactId,
        keyboard: Option<ArtifactId>,
        parent: RevisionParent,
    ) -> Result<NoteRevision>;

    /// The newest revision of a video's notes, if it has any.
    async fn latest_revision(&self, video: VideoId) -> Result<Option<NoteRevision>>;

    /// Every revision of a video's notes with its notes artifact producer, newest first.
    async fn revisions_of(&self, video: VideoId) -> Result<Vec<(NoteRevision, String)>>;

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
    /// The user, who added or corrected it in the note editor (`notes/v2` only).
    User,
}

/// One note of `notes/v1` or `notes/v2`. Times are seconds from the start of the video.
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

/// A `notes/v1` or `notes/v2` document: the notes played in a video, by onset then pitch.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoteSet {
    /// `notes/v1` or `notes/v2`.
    pub schema: String,
    pub notes: Vec<Note>,
}

impl NoteSet {
    /// What the engine writes.
    pub const V1: &'static str = "notes/v1";
    /// What the note editor saves: `notes/v1`, where a note may also come from the user.
    pub const V2: &'static str = "notes/v2";

    /// A `notes/v2` document of these notes, put in order: by onset, then pitch.
    pub fn edited(mut notes: Vec<Note>) -> Self {
        notes.sort_by(|a, b| a.onset.total_cmp(&b.onset).then(a.pitch.cmp(&b.pitch)));
        Self {
            schema: Self::V2.into(),
            notes,
        }
    }

    /// The notes if they make sense, or [`DomainError::Invalid`] saying what does not.
    pub fn validated(self) -> Result<Self> {
        let invalid = |what: String| Err(DomainError::Invalid(what));
        if self.schema != Self::V1 && self.schema != Self::V2 {
            return invalid(format!("not a notes document: {}", self.schema));
        }
        let mut ids = std::collections::HashSet::new();
        for note in &self.notes {
            if note.id.is_empty() || note.id.len() > 64 {
                return invalid(format!("note id {:?}: empty or too long", note.id));
            }
            if note.pitch > 127 || note.velocity.is_some_and(|v| !(1..=127).contains(&v)) {
                return invalid(format!("note {}: pitch or velocity out of range", note.id));
            }
            if !(note.onset >= 0.0 && note.offset >= note.onset && note.offset.is_finite()) {
                return invalid(format!("note {}: it must end after it starts", note.id));
            }
            if !(0.0..=1.0).contains(&note.confidence) || note.sources.is_empty() {
                return invalid(format!("note {}: confidence or sources missing", note.id));
            }
            if self.schema == Self::V1 && note.sources.contains(&NoteSource::User) {
                return invalid(format!(
                    "note {}: notes/v1 has no notes by the user",
                    note.id
                ));
            }
            if !ids.insert(note.id.as_str()) {
                return invalid(format!("note {} appears twice", note.id));
            }
        }
        Ok(self)
    }
}

/// A pedal of the piano.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PedalKind {
    /// The right pedal (MIDI controller 64): notes go on sounding after their keys are let go.
    Sustain,
    /// The left pedal (MIDI controller 67): softer notes.
    Soft,
}

/// A pedal held down, in seconds from the start of the video.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pedal {
    pub pedal: PedalKind,
    pub onset: f64,
    pub offset: f64,
}

/// A `pedals/v1` document: the pedals heard in a video's sound, by onset.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedalSet {
    pub schema: String,
    pub pedals: Vec<Pedal>,
}

impl PedalSet {
    /// The pedals if they make sense, or [`DomainError::Invalid`] saying what does not.
    pub fn validated(self) -> Result<Self> {
        if self.schema != Artifact::PEDALS_SCHEMA {
            return Err(DomainError::Invalid(format!(
                "not a pedals document: {}",
                self.schema
            )));
        }
        if let Some(wrong) = self.pedals.iter().find(|pedal| {
            !(pedal.onset >= 0.0 && pedal.offset >= pedal.onset && pedal.offset.is_finite())
        }) {
            return Err(DomainError::Invalid(format!(
                "a pedal held from {} to {} s",
                wrong.onset, wrong.offset
            )));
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
            set(vec![note("", 60, 0.0, 1.0)]),
            set(vec![Note {
                sources: vec![NoteSource::User],
                ..note("a", 60, 0.0, 1.0)
            }]),
            NoteSet {
                schema: "notes/v3".into(),
                notes: vec![],
            },
        ] {
            assert!(bad.validated().is_err());
        }
    }

    #[test]
    fn the_users_notes_are_notes_v2_in_order() {
        let edited = NoteSet::edited(vec![
            Note {
                sources: vec![NoteSource::Vision, NoteSource::User],
                ..note("b", 64, 1.0, 2.0)
            },
            note("c", 67, 0.5, 1.0),
            note("a", 60, 1.0, 1.5),
        ]);
        assert_eq!(edited.schema, "notes/v2");
        let ids: Vec<&str> = edited.notes.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, ["c", "a", "b"]);
        let json = serde_json::to_string(&edited).unwrap();
        assert!(json.contains(r#""sources":["vision","user"]"#), "{json}");
        assert!(edited.validated().is_ok());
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
