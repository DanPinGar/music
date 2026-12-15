-- Performance indexes and uniqueness constraints for active jobs and library videos.

-- Deduplicate any pre-existing concurrent active jobs before enforcing one active job per
-- (video_id, kind).
UPDATE jobs
SET status = 'cancelled',
    updated_at = COALESCE(updated_at, created_at),
    finished_at = COALESCE(finished_at, updated_at)
WHERE status IN ('queued', 'running')
  AND id NOT IN (
      SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (
              PARTITION BY video_id, kind
              ORDER BY created_at DESC, id DESC
          ) AS rn
          FROM jobs
          WHERE status IN ('queued', 'running')
      )
      WHERE rn = 1
  );

CREATE INDEX IF NOT EXISTS jobs_by_kind_video
    ON jobs (kind, video_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS jobs_by_status
    ON jobs (status, created_at, id);

CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_active_per_video_kind
    ON jobs (video_id, kind)
    WHERE status IN ('queued', 'running');

CREATE UNIQUE INDEX IF NOT EXISTS videos_unique_source_url
    ON videos (source_url)
    WHERE deleted_at IS NULL AND source_url IS NOT NULL;
