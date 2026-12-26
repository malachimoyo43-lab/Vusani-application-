-- Migration 005: Explicit Supabase RLS policy matrix & Storage bucket access rules
-- Safe, idempotent, non-destructive. Back up PostgreSQL before running.
-- Works on both Supabase (with auth.uid() & storage.objects) and plain Cloud SQL PostgreSQL.

-- 1. Ensure RLS is enabled on every public application table (default-deny for anon/public).
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;

-- 2. Explicit owner-scoped policies when Supabase's auth.uid() helper exists.
--    Note: Express backend connects using a privileged DB role (bypasses RLS) and enforces
--    strict server-side ownership checks on req.dbUser.id. These policies provide defense-in-depth
--    so PostgREST / anon / authenticated clients can never read or mutate other users' rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'uid'
  ) THEN
    -- Users: read/update only own row (no client-side delete or role escalation)
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' AND policyname = 'users_select_own') THEN
      EXECUTE 'CREATE POLICY users_select_own ON public.users FOR SELECT USING (uid = ''supabase_'' || auth.uid()::text)';
    END IF;

    -- Financial ledger & wallet ledger: strictly read-only to own user (writes are server/service-role only)
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'financial_ledger' AND policyname = 'financial_ledger_select_own') THEN
      EXECUTE 'CREATE POLICY financial_ledger_select_own ON public.financial_ledger FOR SELECT USING (user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'wallet_ledger' AND policyname = 'wallet_ledger_select_own') THEN
      EXECUTE 'CREATE POLICY wallet_ledger_select_own ON public.wallet_ledger FOR SELECT USING (user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;

    -- Marketplace orders: visible only to buyer or seller
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'marketplace_orders' AND policyname = 'orders_select_participant') THEN
      EXECUTE 'CREATE POLICY orders_select_participant ON public.marketplace_orders FOR SELECT USING (buyer_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text) OR seller_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;

    -- Private messages: visible only to sender or recipient
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'connect_messages' AND policyname = 'connect_messages_select_participant') THEN
      EXECUTE 'CREATE POLICY connect_messages_select_participant ON public.connect_messages FOR SELECT USING (sender_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text) OR recipient_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;

    -- Job applications: visible only to applicant
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'job_applications' AND policyname = 'job_applications_select_own') THEN
      EXECUTE 'CREATE POLICY job_applications_select_own ON public.job_applications FOR SELECT USING (applicant_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;

    -- Public marketplace catalog: approved listings readable publicly; writes owned by seller
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'marketplace_listings' AND policyname = 'listings_select_approved_or_owner') THEN
      EXECUTE 'CREATE POLICY listings_select_approved_or_owner ON public.marketplace_listings FOR SELECT USING (moderation_status = ''approved'' OR seller_user_id IN (SELECT id FROM public.users WHERE uid = ''supabase_'' || auth.uid()::text))';
    END IF;
  END IF;
END $$;

-- 3. Supabase Storage bucket RLS policies (separating public marketplace media from private documents).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    EXECUTE 'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY';

    -- Private documents bucket: strictly owner folder (<auth.uid()>/...)
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'private_docs_owner_select') THEN
      EXECUTE 'CREATE POLICY private_docs_owner_select ON storage.objects FOR SELECT USING (bucket_id = ''private-documents'' AND (storage.foldername(name))[1] = auth.uid()::text)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'private_docs_owner_insert') THEN
      EXECUTE 'CREATE POLICY private_docs_owner_insert ON storage.objects FOR INSERT WITH CHECK (bucket_id = ''private-documents'' AND (storage.foldername(name))[1] = auth.uid()::text)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'private_docs_owner_delete') THEN
      EXECUTE 'CREATE POLICY private_docs_owner_delete ON storage.objects FOR DELETE USING (bucket_id = ''private-documents'' AND (storage.foldername(name))[1] = auth.uid()::text)';
    END IF;

    -- Marketplace media bucket: authenticated owner writes/deletes only inside own folder prefix
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'marketplace_media_owner_insert') THEN
      EXECUTE 'CREATE POLICY marketplace_media_owner_insert ON storage.objects FOR INSERT WITH CHECK (bucket_id = ''marketplace-media'' AND (storage.foldername(name))[1] = auth.uid()::text)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'marketplace_media_owner_delete') THEN
      EXECUTE 'CREATE POLICY marketplace_media_owner_delete ON storage.objects FOR DELETE USING (bucket_id = ''marketplace-media'' AND (storage.foldername(name))[1] = auth.uid()::text)';
    END IF;
  END IF;
END $$;

-- 4. Record migration version if tracking table exists.
INSERT INTO schema_migrations (version, description)
SELECT '005_rls_policies_and_storage', 'Explicit RLS owner policies and Supabase Storage bucket access rules'
WHERE EXISTS (
  SELECT 1 FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name = 'schema_migrations'
)
ON CONFLICT (version) DO NOTHING;
