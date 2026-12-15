//! Segno domain model.
//!
//! Entities, business rules, use cases and ports (traits). Adapters such as `segno-storage`
//! and `segno-media` implement the ports; nothing here knows about SQLite, ffmpeg, HTTP or
//! Tauri.

pub mod analysis;
mod comment;
pub mod download;
pub mod editing;
mod error;
#[cfg(test)]
mod fakes;
mod harmony;
mod ids;
mod job;
pub mod library;
mod marker;
mod media;
mod musical_key;
mod notes;
mod song;
mod state;
pub mod transcription;
mod video;

pub use analysis::{
    AnalysisFiles, AnalysisRequest, Analyzer, BeatsDocument, SectionsDocument, SuggestedSection,
};
pub use comment::{Comment, CommentFields, CommentId, CommentRepository};
pub use error::{DomainError, Result};
pub use harmony::{
    Cadence, CadenceKind, HarmonicFunction, HarmonyAnalysis, HarmonyChord, HarmonyRepository,
    HarmonySection, HarmonySource, Modulation, ModulationKind, NonChordTone, NonChordToneKind,
    SavedHarmony, VoiceLeading, VoiceLeadingKind,
};
pub use job::{
    Job, JobError, JobErrorCode, JobId, JobKind, JobRepository, JobStatus, TranscriptionParams,
    cancel_job, resume_jobs,
};
pub use marker::{Marker, MarkerFields, MarkerId, MarkerKind, MarkerRepository};
pub use media::{
    MediaInfo, MediaPreparer, MediaProbe, MediaStore, PreparationInput, ThumbnailSprite,
};
pub use musical_key::{KEYS, MAX_OTHER_KEYS, clean_other_keys, parse_key};
pub use notes::{
    Artifact, ArtifactId, ArtifactKind, ArtifactRepository, Author, Hand, KeyRange, Note,
    NoteRevision, NoteRevisionRepository, NoteSet, NoteSource, Pedal, PedalKind, PedalSet,
    RevisionId, RevisionParent,
};
pub use song::{SongDetails, guess_song};
pub use state::{
    BeatGrid, LoopRange, MAX_SPEED, MIN_SPEED, MIN_TRIM_MS, Practice, SpeedTrainer, StepUnit,
    Studied, TimelineView, Trim, VideoState, VideoStateRepository,
};
pub use transcription::{Transcriber, TranscriptionFiles, TranscriptionRequest};
pub use video::{
    DownloadDetails, DownloadResult, PreparationFiles, Video, VideoChanges, VideoId,
    VideoRepository, VideoSource, VideoStatus, clean_tags,
};
