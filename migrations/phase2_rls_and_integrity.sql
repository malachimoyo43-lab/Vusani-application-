-- Phase 02 / Phase 04 / Phase 10 (Claude M5, H1, M1):
-- Row-Level Security on every table + unique video media URL + one-report-per-user index.
-- Run against a backed-up database during a maintenance window.

-- 1. Enable RLS on every application table (default-deny for non-owner/PostgREST roles).
-- Backend Express connects with a privileged DB role; exposed public/anon roles get zero rows.
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;

-- 2. Claude H1: Prevent two video rows from claiming the same uploaded local media URL.
-- Preflight duplicates before creating the unique index:
SELECT video_url, COUNT(*) AS dup_count
FROM videos
WHERE video_url IS NOT NULL AND video_url <> ''
GROUP BY video_url
HAVING COUNT(*) > 1;

CREATE UNIQUE INDEX IF NOT EXISTS videos_unique_media_url_idx
  ON videos (video_url)
  WHERE video_url IS NOT NULL AND video_url <> '';

-- 3. Claude M1: Enforce at most one moderation report per (reporter, target_type, target_id).
CREATE UNIQUE INDEX IF NOT EXISTS moderation_reports_unique_user_target_idx
  ON moderation_reports (reporter_user_id, target_type, target_id);
