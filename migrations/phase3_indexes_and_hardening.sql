-- Phase 3 Database Index Hardening (Non-destructive)
-- Apply during a normal maintenance window after taking a database backup.
-- All statements use IF NOT EXISTS and only add secondary lookup indexes.

CREATE INDEX IF NOT EXISTS idx_users_guest_created
  ON users (is_guest, created_at);

CREATE INDEX IF NOT EXISTS idx_users_role_suspended
  ON users (role, is_suspended);

CREATE INDEX IF NOT EXISTS idx_video_sales_status
  ON video_sales (status);

CREATE INDEX IF NOT EXISTS idx_video_sales_buyer_created
  ON video_sales (buyer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_video_sales_seller_created
  ON video_sales (seller_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutorial_sales_status
  ON tutorial_sales (status);

CREATE INDEX IF NOT EXISTS idx_tutorial_sales_buyer_created
  ON tutorial_sales (buyer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutorial_sales_seller_created
  ON tutorial_sales (seller_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created
  ON withdrawals (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_withdrawals_status
  ON withdrawals (status);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read);

CREATE INDEX IF NOT EXISTS idx_connect_messages_sender_created
  ON connect_messages (sender_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_connect_messages_recipient_created
  ON connect_messages (recipient_business, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer_created
  ON marketplace_orders (buyer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_seller_created
  ON marketplace_orders (seller_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_status
  ON marketplace_orders (status);

CREATE INDEX IF NOT EXISTS idx_mukando_contributions_status
  ON mukando_contributions (status);

CREATE INDEX IF NOT EXISTS idx_mukando_contributions_member_created
  ON mukando_contributions (member_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mukando_payouts_status
  ON mukando_payouts (status);

CREATE INDEX IF NOT EXISTS idx_mukando_payouts_recipient_created
  ON mukando_payouts (recipient_user_id, created_at DESC);
