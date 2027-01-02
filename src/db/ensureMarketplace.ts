import { sql } from 'drizzle-orm';
import { db, isTransientDbConnectionError, withDbRetry } from './index.ts';

export async function ensureMarketplaceSchema(): Promise<void> {
  // Fast check: runtime least-privilege roles (e.g. ai_studio_app_user) cannot run DDL.
  // Checking once avoids ~60 failing round-trips that slow down server startup and pre-warming.
  try {
    const priv = await withDbRetry(
      () =>
        db.execute(
          sql`SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create`
        ),
      3,
      400
    );
    const canCreate = Boolean((priv.rows?.[0] as { can_create?: boolean } | undefined)?.can_create);
    if (!canCreate) {
      return;
    }
  } catch (err: any) {
    if (isTransientDbConnectionError(err)) {
      console.warn('[Vusani] DB socket warming up during boot; skipping runtime DDL checks.');
      return;
    }
  }

  const runStep = async (label: string, query: ReturnType<typeof sql>) => {
    try {
      await withDbRetry(() => db.execute(query), 3, 500);
    } catch (err: any) {
      const code = err?.cause?.code || err?.code;
      if (code === '42501') {
        return; // Runtime DB role is least-privilege (no DDL rights); schema managed externally.
      }
      if (isTransientDbConnectionError(err)) {
        console.warn(`[Vusani] DB socket warming up during boot (${label}); will retry on demand.`);
        return;
      }
      console.warn(`[Vusani] Migration step skipped (${label}):`, err?.message || err);
    }
  };

  await runStep(
    'marketplace_listings_cols',
    sql`
      ALTER TABLE marketplace_listings
        ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT 'Harare',
        ADD COLUMN IF NOT EXISTS stock integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS lat real,
        ADD COLUMN IF NOT EXISTS lng real
    `
  );

  await runStep(
    'marketplace_orders_cols',
    sql`
      ALTER TABLE marketplace_orders
        ADD COLUMN IF NOT EXISTS seller_user_id integer,
        ADD COLUMN IF NOT EXISTS amount_usd real NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS delivery_fee_usd real NOT NULL DEFAULT 2,
        ADD COLUMN IF NOT EXISTS seller_delivery_bonus_usd real NOT NULL DEFAULT 0.2,
        ADD COLUMN IF NOT EXISTS vusani_delivery_keep_usd real NOT NULL DEFAULT 1.8,
        ADD COLUMN IF NOT EXISTS buyer_lat real,
        ADD COLUMN IF NOT EXISTS buyer_lng real,
        ADD COLUMN IF NOT EXISTS delivery_address text DEFAULT ''
    `
  );

  await runStep(
    'delivery_tracking_table',
    sql`
      CREATE TABLE IF NOT EXISTS delivery_tracking (
        id serial PRIMARY KEY,
        order_id integer NOT NULL UNIQUE REFERENCES marketplace_orders(id) ON DELETE CASCADE,
        lat real NOT NULL,
        lng real NOT NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  // Legal & consent columns on users
  await runStep(
    'users_consent_cols',
    sql`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS terms_accepted_at timestamp,
        ADD COLUMN IF NOT EXISTS privacy_accepted_at timestamp,
        ADD COLUMN IF NOT EXISTS age_confirmed boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false
    `
  );

  // Database-level integrity checks (prevent negative prices, quantities, stock)
  await runStep(
    'chk_listings_price_nonneg',
    sql`DO $$ BEGIN ALTER TABLE marketplace_listings ADD CONSTRAINT chk_listings_price_nonneg CHECK (price_usd >= 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );
  await runStep(
    'chk_listings_stock_nonneg',
    sql`DO $$ BEGIN ALTER TABLE marketplace_listings ADD CONSTRAINT chk_listings_stock_nonneg CHECK (stock >= 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );
  await runStep(
    'chk_orders_qty_pos',
    sql`DO $$ BEGIN ALTER TABLE marketplace_orders ADD CONSTRAINT chk_orders_qty_pos CHECK (quantity > 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );
  await runStep(
    'chk_orders_amounts_nonneg',
    sql`DO $$ BEGIN ALTER TABLE marketplace_orders ADD CONSTRAINT chk_orders_amounts_nonneg CHECK (amount_usd >= 0 AND delivery_fee_usd >= 0 AND total_usd >= 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );
  await runStep(
    'chk_videos_price_nonneg',
    sql`DO $$ BEGIN ALTER TABLE videos ADD CONSTRAINT chk_videos_price_nonneg CHECK (price_usd >= 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );

  // Shopfront style & atomic server-side AI credits on users
  await runStep(
    'users_shop_credits_cols',
    sql`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS shopfront_style text NOT NULL DEFAULT 'grid',
        ADD COLUMN IF NOT EXISTS ai_credits integer NOT NULL DEFAULT 1500
    `
  );
  await runStep(
    'chk_users_credits_nonneg',
    sql`DO $$ BEGIN ALTER TABLE users ADD CONSTRAINT chk_users_credits_nonneg CHECK (ai_credits >= 0); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
  );

  // Extended marketplace listing columns (Rail, Front/Back photos, Variants, Cost, Views, Pause, Bundles)
  await runStep(
    'marketplace_listings_extended_cols',
    sql`
      ALTER TABLE marketplace_listings
        ADD COLUMN IF NOT EXISTS back_image_url text DEFAULT '',
        ADD COLUMN IF NOT EXISTS variants_json jsonb DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS cost_usd real DEFAULT 0,
        ADD COLUMN IF NOT EXISTS views integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS is_paused boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS is_bundle boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS bundle_items_json jsonb DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS bundle_discount_pct real DEFAULT 0,
        ADD COLUMN IF NOT EXISTS background_clean boolean NOT NULL DEFAULT false
    `
  );

  // Extended order columns (Idempotency key + selected size/colour variant)
  await runStep(
    'marketplace_orders_extended_cols',
    sql`
      ALTER TABLE marketplace_orders
        ADD COLUMN IF NOT EXISTS idempotency_key text,
        ADD COLUMN IF NOT EXISTS selected_size text DEFAULT '',
        ADD COLUMN IF NOT EXISTS selected_colour text DEFAULT ''
    `
  );
  await runStep(
    'idx_orders_idempotency_key',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key ON marketplace_orders (idempotency_key) WHERE idempotency_key IS NOT NULL`
  );

  // Unique constraint on paid video sales (prevents double charge / unlock)
  await runStep(
    'idx_video_sales_buyer_video_paid',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_video_sales_buyer_video_paid ON video_sales (buyer_user_id, video_id) WHERE status = 'paid'`
  );

  // Atomic credit event ledger (unique event_key stops double-earning from same reel/action)
  await runStep(
    'credit_events_table',
    sql`
      CREATE TABLE IF NOT EXISTS credit_events (
        id serial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        event_key text NOT NULL UNIQUE,
        delta integer NOT NULL,
        reason text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  // Generic idempotency keys table (double-tap / retry / webhook safety)
  await runStep(
    'idempotency_keys_table',
    sql`
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key text PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action text NOT NULL,
        response_json jsonb NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  // Mukando groups & verified membership records
  await runStep(
    'mukando_groups_table',
    sql`
      CREATE TABLE IF NOT EXISTS mukando_groups (
        id serial PRIMARY KEY,
        owner_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name text NOT NULL,
        contribution_usd real NOT NULL CHECK (contribution_usd > 0),
        cycle text NOT NULL CHECK (cycle IN ('weekly', 'monthly')),
        status text NOT NULL DEFAULT 'active',
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );
  await runStep(
    'mukando_group_members_table',
    sql`
      CREATE TABLE IF NOT EXISTS mukando_group_members (
        id serial PRIMARY KEY,
        group_id integer NOT NULL REFERENCES mukando_groups(id) ON DELETE CASCADE,
        member_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        member_ref text NOT NULL,
        role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (group_id, member_ref)
      )
    `
  );

  // Immutable wallet ledger (single source of truth for real money; append-only)
  await runStep(
    'wallet_ledger_table',
    sql`
      CREATE TABLE IF NOT EXISTS wallet_ledger (
        id serial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        group_id text,
        cycle_number integer,
        type text NOT NULL CHECK (type IN ('CONTRIBUTION', 'PAYOUT', 'FEE', 'REFUND')),
        direction text NOT NULL CHECK (direction IN ('CREDIT', 'DEBIT')),
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        reference text NOT NULL,
        metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (reference, type)
      )
    `
  );
  await runStep(
    'wallet_ledger_append_only_trigger',
    sql`
      DO $$
      BEGIN
        CREATE OR REPLACE FUNCTION prevent_wallet_ledger_mutation()
        RETURNS trigger AS $fn$
        BEGIN
          RAISE EXCEPTION 'wallet_ledger is append-only; entries cannot be updated or deleted';
        END;
        $fn$ LANGUAGE plpgsql;

        IF NOT EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgname = 'trg_wallet_ledger_no_update_delete'
        ) THEN
          CREATE TRIGGER trg_wallet_ledger_no_update_delete
          BEFORE UPDATE OR DELETE ON wallet_ledger
          FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();
        END IF;
      END $$;
    `
  );

  // Atomic Mukando cycle contributions & payouts (one payout per group per cycle)
  await runStep(
    'mukando_contributions_table',
    sql`
      CREATE TABLE IF NOT EXISTS mukando_contributions (
        id serial PRIMARY KEY,
        group_id text NOT NULL,
        cycle_number integer NOT NULL CHECK (cycle_number > 0),
        member_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        idempotency_key text UNIQUE,
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (group_id, cycle_number, member_user_id)
      )
    `
  );
  await runStep(
    'mukando_contributions_real_money_cols',
    sql`
      ALTER TABLE mukando_contributions
        ADD COLUMN IF NOT EXISTS reference text,
        ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'PENDING',
        ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'ecocash',
        ADD COLUMN IF NOT EXISTS phone text DEFAULT '',
        ADD COLUMN IF NOT EXISTS poll_url text DEFAULT '',
        ADD COLUMN IF NOT EXISTS paid_at timestamp
    `
  );
  await runStep(
    'idx_mukando_contributions_reference',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_mukando_contributions_reference ON mukando_contributions (reference) WHERE reference IS NOT NULL`
  );
  await runStep(
    'mukando_payouts_table',
    sql`
      CREATE TABLE IF NOT EXISTS mukando_payouts (
        id serial PRIMARY KEY,
        group_id text NOT NULL,
        cycle_number integer NOT NULL CHECK (cycle_number > 0),
        recipient_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        status text NOT NULL DEFAULT 'QUEUED',
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (group_id, cycle_number)
      )
    `
  );
  await runStep(
    'mukando_payouts_real_money_cols',
    sql`
      ALTER TABLE mukando_payouts
        ADD COLUMN IF NOT EXISTS gross_amount_usd real NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS fee_usd real NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD',
        ADD COLUMN IF NOT EXISTS payout_type text NOT NULL DEFAULT 'round',
        ADD COLUMN IF NOT EXISTS shortfall_applied boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS is_frozen boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS freeze_reason text DEFAULT '',
        ADD COLUMN IF NOT EXISTS reference text,
        ADD COLUMN IF NOT EXISTS receiver_phone text DEFAULT '',
        ADD COLUMN IF NOT EXISTS provider_reference text DEFAULT '',
        ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS last_error text DEFAULT '',
        ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now()
    `
  );
  await runStep(
    'idx_mukando_payouts_reference',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_mukando_payouts_reference ON mukando_payouts (reference) WHERE reference IS NOT NULL`
  );

  // Blocked users safety table
  await runStep(
    'blocked_users_table',
    sql`
      CREATE TABLE IF NOT EXISTS blocked_users (
        id serial PRIMARY KEY,
        blocker_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (blocker_user_id, blocked_user_id)
      )
    `
  );

  // Back-in-stock "Notify Me" product alerts
  await runStep(
    'product_alerts_table',
    sql`
      CREATE TABLE IF NOT EXISTS product_alerts (
        id serial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        listing_id integer NOT NULL REFERENCES marketplace_listings(id) ON DELETE CASCADE,
        created_at timestamp NOT NULL DEFAULT now(),
        UNIQUE (user_id, listing_id)
      )
    `
  );

  // Reel Factory / Question to Reel projects & performance tracking
  await runStep(
    'reel_factory_projects_table',
    sql`
      CREATE TABLE IF NOT EXISTS reel_factory_projects (
        id serial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        listing_id integer REFERENCES marketplace_listings(id) ON DELETE SET NULL,
        question text NOT NULL DEFAULT '',
        script_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
        style_template text NOT NULL DEFAULT 'market_hype',
        status text NOT NULL DEFAULT 'draft',
        credits_charged integer NOT NULL DEFAULT 0,
        views integer NOT NULL DEFAULT 0,
        clicks integer NOT NULL DEFAULT 0,
        orders_count integer NOT NULL DEFAULT 0,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  // Step 1: Marketplace order payment lifecycle, expiry (30 min), freeze & review flags
  await runStep(
    'marketplace_orders_payment_lifecycle_cols',
    sql`
      ALTER TABLE marketplace_orders
        ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD',
        ADD COLUMN IF NOT EXISTS expires_at timestamp,
        ADD COLUMN IF NOT EXISTS paid_at timestamp,
        ADD COLUMN IF NOT EXISTS poll_url text DEFAULT '',
        ADD COLUMN IF NOT EXISTS provider_reference text,
        ADD COLUMN IF NOT EXISTS payout_frozen boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS freeze_reason text DEFAULT '',
        ADD COLUMN IF NOT EXISTS needs_staff_review boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS refund_flagged_at timestamp
    `
  );
  await runStep(
    'idx_orders_provider_ref_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_provider_ref_unique ON marketplace_orders (provider_reference) WHERE provider_reference IS NOT NULL`
  );
  await runStep(
    'idx_orders_payment_ref_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON marketplace_orders (payment_ref) WHERE payment_ref IS NOT NULL AND payment_ref <> ''`
  );

  // Append-only marketplace payment attempts (pending | paid | failed | delayed | unmatched | amount_mismatch | reversed)
  await runStep(
    'marketplace_payment_attempts_table',
    sql`
      CREATE TABLE IF NOT EXISTS marketplace_payment_attempts (
        id serial PRIMARY KEY,
        order_id integer REFERENCES marketplace_orders(id) ON DELETE SET NULL,
        buyer_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        reference text NOT NULL UNIQUE,
        provider_reference text,
        method text NOT NULL,
        phone_masked text DEFAULT '',
        expected_amount_usd real NOT NULL DEFAULT 0,
        received_amount_usd real,
        currency text NOT NULL DEFAULT 'USD',
        status text NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'delayed', 'unmatched', 'amount_mismatch', 'reversed')),
        poll_url text DEFAULT '',
        instructions text DEFAULT '',
        reason text DEFAULT '',
        raw_status text DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `
  );
  await runStep(
    'idx_payment_attempts_provider_ref_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_attempts_provider_ref_unique ON marketplace_payment_attempts (provider_reference) WHERE provider_reference IS NOT NULL AND provider_reference <> ''`
  );

  // Maker-checker manual merchant record confirmation (no self-approval)
  await runStep(
    'manual_payment_claims_table',
    sql`
      CREATE TABLE IF NOT EXISTS manual_payment_claims (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        order_id integer NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
        provider_reference text NOT NULL UNIQUE,
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        currency text NOT NULL DEFAULT 'USD',
        evidence_note text NOT NULL,
        prepared_by_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'rejected')),
        rejection_reason text DEFAULT '',
        prepared_at timestamp NOT NULL DEFAULT now(),
        decided_at timestamp
      )
    `
  );

  // Step 2: Escrow holds, hashed handover codes (pickup & delivery), and marketplace disputes
  await runStep(
    'escrow_holds_table',
    sql`
      CREATE TABLE IF NOT EXISTS escrow_holds (
        id serial PRIMARY KEY,
        order_id integer NOT NULL UNIQUE REFERENCES marketplace_orders(id) ON DELETE RESTRICT,
        buyer_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        seller_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        reference text NOT NULL UNIQUE,
        currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
        amount_usd real NOT NULL CHECK (amount_usd >= 0),
        delivery_fee_usd real NOT NULL DEFAULT 0 CHECK (delivery_fee_usd >= 0),
        seller_delivery_bonus_usd real NOT NULL DEFAULT 0 CHECK (seller_delivery_bonus_usd >= 0),
        vusani_delivery_keep_usd real NOT NULL DEFAULT 0 CHECK (vusani_delivery_keep_usd >= 0),
        total_usd real NOT NULL CHECK (total_usd > 0),
        status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'frozen', 'refund_pending', 'refunded')),
        pickup_verified_at timestamp,
        pickup_verified_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        delivery_verified_at timestamp,
        delivery_verified_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        buyer_confirmed_at timestamp,
        inspection_ends_at timestamp,
        released_at timestamp,
        release_reference text UNIQUE,
        frozen_reason text DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  await runStep(
    'order_handover_codes_table',
    sql`
      CREATE TABLE IF NOT EXISTS order_handover_codes (
        id serial PRIMARY KEY,
        order_id integer NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
        escrow_hold_id integer NOT NULL REFERENCES escrow_holds(id) ON DELETE CASCADE,
        code_type text NOT NULL CHECK (code_type IN ('pickup', 'delivery')),
        holder_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        code_salt text NOT NULL,
        code_hash text NOT NULL,
        code_ciphertext text DEFAULT '',
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
        expires_at timestamp NOT NULL,
        locked_at timestamp,
        consumed_at timestamp,
        verified_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        invalidated_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  await runStep(
    'idx_handover_codes_active_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_handover_codes_active_unique ON order_handover_codes (order_id, code_type) WHERE consumed_at IS NULL AND invalidated_at IS NULL`
  );

  await runStep(
    'marketplace_disputes_table',
    sql`
      CREATE TABLE IF NOT EXISTS marketplace_disputes (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        order_id integer NOT NULL REFERENCES marketplace_orders(id) ON DELETE RESTRICT,
        escrow_hold_id integer NOT NULL REFERENCES escrow_holds(id) ON DELETE RESTRICT,
        opened_by_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        reason text NOT NULL,
        evidence_note text DEFAULT '',
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_release', 'resolved_refund', 'dismissed')),
        resolved_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        resolution_note text DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        resolved_at timestamp
      )
    `
  );

  await runStep(
    'idx_disputes_one_open_per_order',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_disputes_one_open_per_order ON marketplace_disputes (order_id) WHERE status = 'open'`
  );

  // Step 3: Append-only triggers on financial_ledger & admin_audit_logs + hash-chained audit_events
  await runStep(
    'financial_ledger_integrity_checks',
    sql`
      DO $$
      BEGIN
        IF to_regclass('public.financial_ledger') IS NOT NULL THEN
          BEGIN
            ALTER TABLE financial_ledger ADD CONSTRAINT chk_financial_ledger_usd_only CHECK (currency = 'USD');
          EXCEPTION WHEN duplicate_object THEN NULL;
          END;
          BEGIN
            ALTER TABLE financial_ledger ADD CONSTRAINT chk_financial_ledger_amount_pos CHECK (amount_cents > 0);
          EXCEPTION WHEN duplicate_object THEN NULL;
          END;
        END IF;
      END $$;
    `
  );

  await runStep(
    'financial_ledger_append_only_trigger',
    sql`
      DO $$
      BEGIN
        IF to_regclass('public.financial_ledger') IS NOT NULL THEN
          CREATE OR REPLACE FUNCTION prevent_financial_ledger_mutation()
          RETURNS trigger AS $fn$
          BEGIN
            RAISE EXCEPTION 'financial_ledger is append-only; use reversing entries instead of UPDATE or DELETE';
          END;
          $fn$ LANGUAGE plpgsql;

          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger WHERE tgname = 'trg_financial_ledger_no_update_delete'
          ) THEN
            CREATE TRIGGER trg_financial_ledger_no_update_delete
            BEFORE UPDATE OR DELETE ON financial_ledger
            FOR EACH ROW EXECUTE FUNCTION prevent_financial_ledger_mutation();
          END IF;
        END IF;
      END $$;
    `
  );

  await runStep(
    'admin_audit_logs_append_only_trigger',
    sql`
      DO $$
      BEGIN
        IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
          CREATE OR REPLACE FUNCTION prevent_admin_audit_mutation()
          RETURNS trigger AS $fn$
          BEGIN
            RAISE EXCEPTION 'admin_audit_logs is append-only; entries cannot be updated or deleted';
          END;
          $fn$ LANGUAGE plpgsql;

          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger WHERE tgname = 'trg_admin_audit_no_update_delete'
          ) THEN
            CREATE TRIGGER trg_admin_audit_no_update_delete
            BEFORE UPDATE OR DELETE ON admin_audit_logs
            FOR EACH ROW EXECUTE FUNCTION prevent_admin_audit_mutation();
          END IF;
        END IF;
      END $$;
    `
  );

  await runStep(
    'audit_events_table',
    sql`
      CREATE TABLE IF NOT EXISTS audit_events (
        id serial PRIMARY KEY,
        actor_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        actor_role text NOT NULL DEFAULT 'system',
        action text NOT NULL,
        entity_type text NOT NULL,
        entity_id text NOT NULL,
        reference text DEFAULT '',
        currency text NOT NULL DEFAULT 'USD',
        details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
        prev_hash text NOT NULL,
        event_hash text NOT NULL UNIQUE,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  await runStep(
    'audit_events_indexes',
    sql`
      DO $$
      BEGIN
        CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events (entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_audit_events_reference ON audit_events (reference) WHERE reference <> '';
        CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events (created_at DESC);
      END $$;
    `
  );

  await runStep(
    'audit_events_append_only_trigger',
    sql`
      DO $$
      BEGIN
        CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
        RETURNS trigger AS $fn$
        BEGIN
          RAISE EXCEPTION 'audit_events is append-only; hash-chained entries cannot be updated or deleted';
        END;
        $fn$ LANGUAGE plpgsql;

        IF NOT EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_events_no_update_delete'
        ) THEN
          CREATE TRIGGER trg_audit_events_no_update_delete
          BEFORE UPDATE OR DELETE ON audit_events
          FOR EACH ROW EXECUTE FUNCTION prevent_audit_events_mutation();
        END IF;
      END $$;
    `
  );

  // Step 4: Maker-checker marketplace seller payouts & buyer refunds (USD only, no self-approval)
  await runStep(
    'seller_payouts_table',
    sql`
      CREATE TABLE IF NOT EXISTS seller_payouts (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        escrow_hold_id integer NOT NULL REFERENCES escrow_holds(id) ON DELETE RESTRICT,
        order_id integer NOT NULL REFERENCES marketplace_orders(id) ON DELETE RESTRICT,
        seller_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
        method text NOT NULL CHECK (method IN ('ecocash', 'onemoney', 'innbucks', 'bank')),
        destination_phone_masked text DEFAULT '',
        destination_account_note text DEFAULT '',
        provider_reference text,
        evidence_note text DEFAULT '',
        status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'paid', 'rejected')),
        prepared_by_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        confirmed_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        rejection_reason text DEFAULT '',
        prepared_at timestamp NOT NULL DEFAULT now(),
        approved_at timestamp,
        paid_at timestamp,
        CONSTRAINT chk_seller_payouts_no_self_approval CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> prepared_by_user_id)
      )
    `
  );
  await runStep(
    'idx_seller_payouts_active_escrow_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_payouts_active_escrow_unique ON seller_payouts (escrow_hold_id) WHERE status IN ('pending_approval', 'approved', 'paid')`
  );
  await runStep(
    'idx_seller_payouts_provider_ref_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_payouts_provider_ref_unique ON seller_payouts (provider_reference) WHERE provider_reference IS NOT NULL AND provider_reference <> ''`
  );

  await runStep(
    'marketplace_refunds_table',
    sql`
      CREATE TABLE IF NOT EXISTS marketplace_refunds (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        order_id integer NOT NULL REFERENCES marketplace_orders(id) ON DELETE RESTRICT,
        escrow_hold_id integer REFERENCES escrow_holds(id) ON DELETE RESTRICT,
        buyer_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        amount_usd real NOT NULL CHECK (amount_usd > 0),
        currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
        reason text NOT NULL,
        refund_source text NOT NULL DEFAULT 'escrow' CHECK (refund_source IN ('escrow', 'late_payment', 'dispute', 'cancellation')),
        method text NOT NULL CHECK (method IN ('ecocash', 'onemoney', 'innbucks', 'bank', 'paynow_manual')),
        destination_phone_masked text DEFAULT '',
        provider_reference text,
        evidence_note text DEFAULT '',
        status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'paid', 'rejected')),
        prepared_by_user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        confirmed_by_user_id integer REFERENCES users(id) ON DELETE RESTRICT,
        rejection_reason text DEFAULT '',
        prepared_at timestamp NOT NULL DEFAULT now(),
        approved_at timestamp,
        paid_at timestamp,
        CONSTRAINT chk_marketplace_refunds_no_self_approval CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> prepared_by_user_id)
      )
    `
  );
  await runStep(
    'idx_marketplace_refunds_active_order_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_refunds_active_order_unique ON marketplace_refunds (order_id) WHERE status IN ('pending_approval', 'approved', 'paid')`
  );
  await runStep(
    'idx_marketplace_refunds_provider_ref_unique',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_refunds_provider_ref_unique ON marketplace_refunds (provider_reference) WHERE provider_reference IS NOT NULL AND provider_reference <> ''`
  );

  // Step 5: Persistent marketplace reconciliation runs & discrepancy work queue
  await runStep(
    'reconciliation_runs_table',
    sql`
      CREATE TABLE IF NOT EXISTS reconciliation_runs (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        run_type text NOT NULL CHECK (run_type IN ('scheduled', 'manual', 'statement_import')),
        status text NOT NULL CHECK (status IN ('HEALTHY', 'REVIEW_REQUIRED', 'DISCREPANCIES_FOUND')),
        currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
        discrepancy_count integer NOT NULL DEFAULT 0,
        high_severity_count integer NOT NULL DEFAULT 0,
        summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
        triggered_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `
  );

  await runStep(
    'reconciliation_exceptions_table',
    sql`
      CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
        id serial PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        run_id integer REFERENCES reconciliation_runs(id) ON DELETE SET NULL,
        exception_code text NOT NULL,
        severity text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
        entity_type text NOT NULL,
        entity_id text NOT NULL,
        order_reference text DEFAULT '',
        provider_reference text DEFAULT '',
        expected_usd real,
        actual_usd real,
        currency text NOT NULL DEFAULT 'USD',
        detail text NOT NULL,
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
        resolved_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        resolution_note text DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        resolved_at timestamp
      )
    `
  );

  await runStep(
    'idx_recon_exceptions_open_dedup',
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_recon_exceptions_open_dedup ON reconciliation_exceptions (exception_code, entity_type, entity_id, COALESCE(provider_reference, '')) WHERE status = 'open'`
  );
}
