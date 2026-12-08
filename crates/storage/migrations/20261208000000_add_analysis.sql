-- Analyses of a video's sound (its beats and bars, and the sections they make) as jobs, and
-- their files as artifacts, with the pedals a transcription hears. SQLite cannot change a CHECK
-- constraint, so both tables are made again and their rows copied, as its documentation says
-- (https://www.sqlite.org/lang_altertable.html#otheralter). Migrations run with the foreign
-- keys off (see `SqliteStore::connect`): the rows keep their ids, so every reference to them
-- still holds.

CREATE TABLE jobs_new (
    id            TEXT PRIMARY KEY NOT NULL,
    video_id      TEXT NOT NULL REFERENCES videos (id),
    kind          TEXT NOT NULL CHECK (kind IN ('transcription', 'analysis')),
    status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    -- The job's parameters, as a JSON object.
    params        TEXT NOT NULL,
    error_code    TEXT,
    error_message TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    finished_at   TEXT
) STRICT;

INSERT INTO jobs_new (
    id, video_id, kind, status, params, error_code, error_message, created_at, updated_at,
    finished_at
)
SELECT
    id, video_id, kind, status, params, error_code, error_message, created_at, updated_at,
    finished_at
FROM jobs;

DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;
CREATE INDEX jobs_by_video ON jobs (video_id, created_at);

CREATE TABLE artifacts_new (
    id         TEXT PRIMARY KEY NOT NULL,
    video_id   TEXT NOT NULL REFERENCES videos (id),
    kind       TEXT NOT NULL
               CHECK (kind IN ('keyboard', 'notes', 'pedals', 'beats', 'sections')),
    -- JSON Schema of the file, as 'notes/v1'.
    schema     TEXT NOT NULL,
    -- What made it, with its version: 'segno-engine 0.1.0', or 'user' for an edit.
    producer   TEXT NOT NULL,
    job_id     TEXT REFERENCES jobs (id),
    -- Library-relative path of the file.
    path       TEXT NOT NULL,
    created_at TEXT NOT NULL
) STRICT;

INSERT INTO artifacts_new (id, video_id, kind, schema, producer, job_id, path, created_at)
SELECT id, video_id, kind, schema, producer, job_id, path, created_at FROM artifacts;

DROP TABLE artifacts;
ALTER TABLE artifacts_new RENAME TO artifacts;
CREATE INDEX artifacts_by_video ON artifacts (video_id, created_at);
-- The newest artifact of a kind of a video (its pedals, its beats…).
CREATE INDEX artifacts_by_kind ON artifacts (video_id, kind, created_at);
