# 0003. Job protocol between the core and the engine

- Status: accepted
- Date: 2026-12-07

## Context

The Rust core owns state and orchestration; the Python engine turns input files into artifacts
(PLAN §2, principle 4). Phase 2 runs the vision transcription from the app, and later the audio
model, the score and the analysis will run the same way. The core needs to start work, follow
its progress, cancel it and get its files, the same on the desktop (a child process) and later
in the cloud (workers behind a queue). Jobs take from seconds to minutes, use every CPU core,
and the engine is NumPy code that cannot be interrupted halfway through a computation.

Options considered:

- An HTTP server in the engine (FastAPI): another port to secure and a server to keep alive.
- A long-lived pool of workers with cancel messages: a worker busy in NumPy cannot read the
  cancel until the computation returns, and state may leak from one job to the next.
- JSON Lines over the standard input and output of a worker process, one job at a time.

## Decision

- **Transport:** JSON Lines on a worker's stdin and stdout (`segno-engine worker --stdio`);
  logs go to stderr. Each message is a JSON object with a `type`.
- **Contract:** the messages are Pydantic models in the engine (`segno_engine/protocol.py`),
  whose JSON Schemas are committed in `schemas/protocol/` (`requests.v1`, `replies.v1`); a test
  fails when they are out of date. The core mirrors them with serde types, ignoring fields it
  does not use, so a newer engine still talks to it.
- **Conversation:** the worker says `hello` (engine version, protocol version, the job kinds it
  runs). The core sends `job.start` (`job_id`, `kind`, `inputs`, `params`, `out_dir`); the
  worker answers with `job.progress` messages (stage and progress of the whole job, a few times
  a second at most), then `job.result` (the files it wrote into `out_dir`) or `job.failed` (a
  code the UI can explain, and the details). A request it cannot read gets an `error`.
- **One worker per job:** the core starts a worker for each job and asks it to shut down after.
  To cancel a job, it stops the worker's process. Starting Python and NumPy costs about a second
  against the minutes a transcription takes.
- **Files, not payloads:** the engine writes artifacts (`keyboard/v1`, `notes/v1`) into the
  folder the core chose; messages only carry their names. The core records them as immutable
  artifacts and the notes as a new revision.

## Consequences

- Cancelling is immediate and certain, and nothing survives from one job to the next.
- The same messages can travel over a queue (Redis Streams, NATS, SQS) to cloud workers; only the
  transport changes.
- One job at a time per worker: parallel jobs need more workers, which the core can start when a
  second kind of job (the audio model) arrives.
- A job kind is added by a new `kind` with its own `inputs` and `params` models; the protocol
  version only changes for incompatible changes to the conversation itself.
