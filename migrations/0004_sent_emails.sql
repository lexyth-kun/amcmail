CREATE TABLE IF NOT EXISTS sent_emails (
  id TEXT PRIMARY KEY,
  from_address TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  from_domain TEXT NOT NULL,
  to_addresses TEXT NOT NULL,
  cc_addresses TEXT NOT NULL DEFAULT '[]',
  bcc_addresses TEXT NOT NULL DEFAULT '[]',
  reply_to TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '(Tanpa Subjek)',
  snippet TEXT NOT NULL DEFAULT '',
  text_body TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT NOT NULL DEFAULT 'cloudflare',
  provider_message_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error_message TEXT NOT NULL DEFAULT '',
  in_reply_to TEXT NOT NULL DEFAULT '',
  sent_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sent_emails_sent_at ON sent_emails (sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_sent_emails_from ON sent_emails (from_address, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_sent_emails_domain ON sent_emails (from_domain, sent_at DESC);
