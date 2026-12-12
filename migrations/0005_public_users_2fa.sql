-- Public user accounts and cross-device encrypted 2FA TOTP vault for AMC Mail.

CREATE TABLE IF NOT EXISTS public_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  email TEXT DEFAULT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_public_users_username ON public_users (username);
CREATE INDEX IF NOT EXISTS idx_public_users_email ON public_users (email);

CREATE TABLE IF NOT EXISTS user_totp_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  secret_enc TEXT NOT NULL,
  secret_fingerprint TEXT NOT NULL,
  digits INTEGER NOT NULL DEFAULT 6,
  period INTEGER NOT NULL DEFAULT 30,
  algorithm TEXT NOT NULL DEFAULT 'SHA-1',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES public_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_totp_user ON user_totp_keys (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_totp_user_fp ON user_totp_keys (user_id, secret_fingerprint);
