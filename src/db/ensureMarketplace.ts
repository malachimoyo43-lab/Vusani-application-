import { sql } from 'drizzle-orm';
import { db, isTransientDbConnectionError, withDbRetry } from './index.ts';

export async function ensureMarketplaceSchema(): Promise<void> {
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
        ADD COLUMN IF NOT EXISTS fee_usd real NOT NULL DEFAULT 0.02,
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
}
