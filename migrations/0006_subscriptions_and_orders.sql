-- Subscription plans, monthly email creation quota, domain tiers, custom domain ownership, and order queue.

ALTER TABLE public_users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';
ALTER TABLE public_users ADD COLUMN plan_expires_at INTEGER DEFAULT NULL;
ALTER TABLE public_users ADD COLUMN plan_updated_at INTEGER DEFAULT NULL;

ALTER TABLE domains ADD COLUMN tier TEXT NOT NULL DEFAULT 'premium';
ALTER TABLE domains ADD COLUMN owner_user_id TEXT DEFAULT NULL;

ALTER TABLE mailboxes ADD COLUMN owner_user_id TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_domains_tier_status ON domains (tier, status);
CREATE INDEX IF NOT EXISTS idx_domains_owner ON domains (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_mailboxes_owner ON mailboxes (owner_user_id, created_at DESC);

-- Ensure the 4 Free tier domains exist and are marked as 'free'.
INSERT OR IGNORE INTO domains (domain, status, is_default, mx_verified, notes, tier, owner_user_id, created_at, updated_at) VALUES
  ('simanis.biz.id', 'active', 0, 0, 'Domain Paket Gratis AMC Mail', 'free', NULL, strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('zizi.web.id',    'active', 0, 0, 'Domain Paket Gratis AMC Mail', 'free', NULL, strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('bluebot.biz.id', 'active', 0, 0, 'Domain Paket Gratis AMC Mail', 'free', NULL, strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('almuthi.web.id', 'active', 0, 0, 'Domain Paket Gratis AMC Mail', 'free', NULL, strftime('%s','now') * 1000, strftime('%s','now') * 1000);

UPDATE domains
SET tier = 'free'
WHERE domain IN ('simanis.biz.id', 'zizi.web.id', 'bluebot.biz.id', 'almuthi.web.id')
  AND owner_user_id IS NULL;

-- Monthly quota ledger so deleting a mailbox does not reset the Free 10/month creation limit.
CREATE TABLE IF NOT EXISTS user_mailbox_creations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  address TEXT NOT NULL,
  domain TEXT NOT NULL,
  month_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_mb_creations_quota ON user_mailbox_creations (user_id, month_key);

-- Subscription checkout orders (Premium Rp 49.000/bulan & Ultra Custom Domain Rp 499.000/tahun).
CREATE TABLE IF NOT EXISTS subscription_orders (
  id TEXT PRIMARY KEY,
  invoice_code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('premium', 'ultra')),
  plan_name TEXT NOT NULL,
  amount_idr INTEGER NOT NULL,
  duration_days INTEGER NOT NULL,
  custom_domain TEXT DEFAULT NULL,
  custom_domain_mode TEXT DEFAULT NULL,
  whatsapp TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'waiting_confirmation', 'approved', 'rejected', 'cancelled')),
  payment_note TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  confirmed_at INTEGER DEFAULT NULL,
  approved_at INTEGER DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_orders_user ON subscription_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sub_orders_status ON subscription_orders (status, created_at DESC);

INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('sub_qris_premium',          '/assets/qris-amc.png', strftime('%s','now') * 1000),
  ('sub_qris_ultra',            '/assets/qris-amc.png', strftime('%s','now') * 1000),
  ('sub_qris_premium_is_exact', 'false',                strftime('%s','now') * 1000),
  ('sub_qris_ultra_is_exact',   'false',                strftime('%s','now') * 1000),
  ('sub_wa_cs',                 '6285117120101',        strftime('%s','now') * 1000);
