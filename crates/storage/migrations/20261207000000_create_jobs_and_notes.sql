-- Work the core hands to the analysis engine (transcription first), kept so that its state
-- survives a restart. Progress while running is kept in memory; the row says how it ended.
CREATE TABLE jobs (
    id            TEXT PRIMARY KEY NOT NULL,
    video_id      TEXT NOT NULL REFERENCES videos (id),
    kind          TEXT NOT NULL CHECK (kind IN ('transcription')),
    status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    -- The job's parameters, as a JSON object.
    params        TEXT NOT NULL,
    error_code    TEXT,
    error_message TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    finished_at   TEXT
) STRICT;

CREATE INDEX jobs_by_video ON jobs (video_id, created_at);

-- Files the pipelines make (the keyboard and the notes of a transcription…), under
-- artifacts/<video id>/. Never changed: a new version is a new artifact.
CREATE TABLE artifacts (
    id         TEXT PRIMARY KEY NOT NULL,
    video_id   TEXT NOT NULL REFERENCES videos (id),
    kind       TEXT NOT NULL CHECK (kind IN ('keyboard', 'notes')),
    -- JSON Schema of the file, as 'notes/v1'.
    schema     TEXT NOT NULL,
    -- What made it, with its version: 'segno-engine 0.1.0', or 'user' for an edit.
    producer   TEXT NOT NULL,
    job_id     TEXT REFERENCES jobs (id),
    -- Library-relative path of the file.
    path       TEXT NOT NULL,
    created_at TEXT NOT NULL
) STRICT;

CREATE INDEX artifacts_by_video ON artifacts (video_id, created_at);

-- The history of a video's notes: each transcription or saved correction is a revision,
-- numbered from 1. The latest one is the note set the player, the score and MIDI use.
CREATE TABLE note_revisions (
    id          TEXT PRIMARY KEY NOT NULL,
    video_id    TEXT NOT NULL REFERENCES videos (id),
    number      INTEGER NOT NULL CHECK (number >= 1),
    parent_id   TEXT REFERENCES note_revisions (id),
    author      TEXT NOT NULL CHECK (author IN ('auto', 'user')),
    notes_id    TEXT NOT NULL REFERENCES artifacts (id),
    keyboard_id TEXT REFERENCES artifacts (id),
    created_at  TEXT NOT NULL,
    UNIQUE (video_id, number)
) STRICT;
