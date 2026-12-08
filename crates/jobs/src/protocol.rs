//! The job protocol's messages, as the core writes and reads them. Their JSON Schemas, written
//! by the engine, are in `schemas/protocol/`.

use serde::{Deserialize, Serialize};

/// The protocol the core speaks; a worker announcing another one is not used.
pub const PROTOCOL_VERSION: u32 = 1;
/// The job that transcribes a video from its picture.
pub const VISION_TRANSCRIPTION: &str = "transcribe.vision";
/// The job that transcribes a video from its picture and its sound (the audio model, when the
/// engine has it), fused; engines before the audio model only run the other.
pub const TRANSCRIPTION: &str = "transcribe";
/// The job that finds the beats, bars and sections of a video's sound (the beat model).
pub const ANALYSIS: &str = "analyze";

/// Core → engine.
#[derive(Debug, Serialize)]
#[serde(tag = "type")]
pub enum Request<'a> {
    #[serde(rename = "job.start")]
    JobStart {
        job_id: String,
        kind: &'a str,
        inputs: VisionInputs<'a>,
        params: VisionParams,
        out_dir: &'a str,
    },
    #[serde(rename = "shutdown")]
    Shutdown,
}

#[derive(Debug, Serialize)]
pub struct VisionInputs<'a> {
    pub video: &'a str,
}

#[derive(Debug, Serialize)]
pub struct VisionParams {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lowest_key: Option<u8>,
}

/// Engine → core. Fields the core does not use are left out, so newer engines that add some
/// still talk to it.
#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
pub enum Reply {
    #[serde(rename = "hello")]
    Hello {
        engine_version: String,
        protocol_version: u32,
        #[serde(default)]
        jobs: Vec<String>,
    },
    #[serde(rename = "pong")]
    Pong {},
    #[serde(rename = "error")]
    Error { message: String },
    #[serde(rename = "job.progress")]
    Progress {
        job_id: String,
        stage: String,
        progress: f64,
    },
    #[serde(rename = "job.result")]
    Result {
        job_id: String,
        artifacts: Vec<ArtifactFile>,
    },
    #[serde(rename = "job.failed")]
    Failed {
        job_id: String,
        code: String,
        message: String,
    },
}

/// A file a job wrote into its folder.
#[derive(Debug, Deserialize)]
pub struct ArtifactFile {
    pub kind: String,
    pub path: String,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_job_start_is_what_the_engine_expects() {
        let request = Request::JobStart {
            job_id: "j1".into(),
            kind: VISION_TRANSCRIPTION,
            inputs: VisionInputs { video: "/v.mp4" },
            params: VisionParams {
                lowest_key: Some(21),
            },
            out_dir: "/out",
        };
        assert_eq!(
            serde_json::to_value(&request).unwrap(),
            json!({"type": "job.start", "job_id": "j1", "kind": "transcribe.vision",
                   "inputs": {"video": "/v.mp4"}, "params": {"lowest_key": 21}, "out_dir": "/out"})
        );
        let no_key = VisionParams { lowest_key: None };
        assert_eq!(serde_json::to_value(no_key).unwrap(), json!({}));
        assert_eq!(
            serde_json::to_value(Request::Shutdown).unwrap(),
            json!({"type": "shutdown"})
        );
    }

    #[test]
    fn reads_the_engines_replies() {
        let reply: Reply = serde_json::from_value(json!({"type": "hello",
            "engine_version": "0.1.0", "protocol_version": 1, "jobs": ["transcribe.vision"]}))
        .unwrap();
        assert!(matches!(
            reply,
            Reply::Hello {
                protocol_version: 1,
                ..
            }
        ));
        let reply: Reply = serde_json::from_value(json!({"type": "job.result", "job_id": "j1",
            "artifacts": [{"kind": "notes", "schema": "notes/v1", "path": "notes.json"}],
            "summary": {"notes": 3}}))
        .unwrap();
        let Reply::Result { artifacts, .. } = reply else {
            panic!("not a result")
        };
        assert_eq!(artifacts[0].path, "notes.json");
        let reply: Reply = serde_json::from_value(json!({"type": "job.failed", "job_id": "j1",
            "code": "no_keyboard", "message": "no keys"}))
        .unwrap();
        assert!(matches!(reply, Reply::Failed { .. }));
    }
}
