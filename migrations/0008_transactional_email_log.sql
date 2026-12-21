-- Transactional email log (welcome email, dll.) dengan kunci idempotensi 1x per (kind, uid).
-- 100% additive: hanya membuat tabel & index baru, tidak mengubah tabel eksisting.

CREATE TABLE IF NOT EXISTS transactional_email_log (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  provider TEXT,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  sent_at INTEGER,
  UNIQUE (kind, uid)
);

CREATE INDEX IF NOT EXISTS idx_transactional_email_log_created_at ON transactional_email_log (created_at);
CREATE INDEX IF NOT EXISTS idx_transactional_email_log_email_kind ON transactional_email_log (email, kind);

-- Rate limit per IP (fixed window). Kunci berupa hash SHA-256 IP, tidak menyimpan IP mentah.
CREATE TABLE IF NOT EXISTS transactional_rate_limit (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactional_rate_limit_window ON transactional_rate_limit (window_start);
