-- Run this migration in your Supabase SQL Editor to configure private media storage
-- for product photos (up to 15MB) and resumable video uploads (up to 500MB).

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'marketplace-media',
  'marketplace-media',
  false,
  524288000,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]
)
ON CONFLICT (id)
DO UPDATE SET
  public = false,
  file_size_limit = 524288000,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Users upload own marketplace media" ON storage.objects;
CREATE POLICY "Users upload own marketplace media"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'marketplace-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users view own marketplace media" ON storage.objects;
CREATE POLICY "Users view own marketplace media"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'marketplace-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users delete own marketplace media" ON storage.objects;
CREATE POLICY "Users delete own marketplace media"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'marketplace-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);
