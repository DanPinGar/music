//! Jobs on the Python analysis engine.
//!
//! The core hands the engine the work that needs it (transcription first) over the job
//! protocol: JSON Lines on the standard input and output of a worker process
//! (`segno-engine worker --stdio`), defined in `schemas/protocol/`. Each job gets a worker of
//! its own: stopping the job stops its process, and nothing outlives it.

mod install;
mod program;
mod protocol;
mod transcriber;

pub use install::{EngineBundle, EngineInstall, InstallStage};
pub use program::{EngineProgram, dev_engine_bundle, dev_engine_root};
pub use transcriber::EngineTranscriber;
