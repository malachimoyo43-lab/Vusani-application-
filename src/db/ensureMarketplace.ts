import { sql } from 'drizzle-orm';
import { db } from './index.ts';

export async function ensureMarketplaceSchema(): Promise<void> {
  const runStep = async (label: string, query: ReturnType<typeof sql>) => {
    try {
      await db.execute(query);
    } catch (err: any) {
      const code = err?.cause?.code || err?.code;
      if (code === '42501') {
        return; // Runtime DB role is least-privilege (no DDL rights); schema managed externally.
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
}
