const DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const LOCAL_PART_REGEX = /^[a-z0-9][a-z0-9._+-]{0,62}$/;

export function normalizeDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^@/, '')
    .replace(/\/.*$/, '')
    .replace(/\.+$/, '');
}

export function isValidDomain(domain) {
  return DOMAIN_REGEX.test(domain) && domain.length <= 253;
}

export function normalizeEmailAddress(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx <= 0) return null;
  const localPart = clean.slice(0, atIdx);
  const domain = normalizeDomain(clean.slice(atIdx + 1));
  if (!LOCAL_PART_REGEX.test(localPart) || !isValidDomain(domain)) return null;
  return { address: `${localPart}@${domain}`, localPart, domain };
}

function safeJsonParse(str, fallback = null) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const map = {
    retention_hours: '168',
    auto_register_domains: 'true',
    blocked_usernames: '',
  };
  for (const row of results || []) {
    map[row.key] = row.value;
  }
  return {
    retentionHours: Math.max(1, Math.min(8760, Number(map.retention_hours) || 168)),
    autoRegisterDomains: map.auto_register_domains !== 'false',
    blockedUsernames: String(map.blocked_usernames || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    blockedUsernamesRaw: String(map.blocked_usernames || ''),
  };
}

export async function updateSettings(db, patch) {
  const now = Date.now();
  const stmts = [];
  if (patch.retentionHours !== undefined) {
    const hrs = Math.max(1, Math.min(8760, Math.round(Number(patch.retentionHours) || 168)));
    stmts.push(
      db
        .prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        )
        .bind('retention_hours', String(hrs), now)
    );
  }
  if (patch.autoRegisterDomains !== undefined) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        )
        .bind('auto_register_domains', patch.autoRegisterDomains ? 'true' : 'false', now)
    );
  }
  if (patch.blockedUsernames !== undefined) {
    const cleaned = String(patch.blockedUsernames || '')
      .split(/[\n,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .join(',');
    stmts.push(
      db
        .prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        )
        .bind('blocked_usernames', cleaned, now)
    );
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return getSettings(db);
}

export async function listPublicDomains(db, { userId = null, isAdmin = false } = {}) {
  await ensureSubscriptionSchema(db);
  let query;
  let params = [];
  if (isAdmin) {
    query = `SELECT id, domain, is_default, mx_verified, tier, owner_user_id
             FROM domains
             WHERE status = 'active'
             ORDER BY
               CASE tier WHEN 'free' THEN 0 WHEN 'premium' THEN 1 ELSE 2 END,
               is_default DESC,
               domain ASC`;
  } else if (userId) {
    query = `SELECT id, domain, is_default, mx_verified, tier, owner_user_id
             FROM domains
             WHERE status = 'active'
               AND (owner_user_id IS NULL OR owner_user_id = '' OR owner_user_id = ?)
             ORDER BY
               CASE WHEN owner_user_id = ? THEN 0 WHEN tier = 'free' THEN 1 ELSE 2 END,
               is_default DESC,
               domain ASC`;
    params = [String(userId), String(userId)];
  } else {
    query = `SELECT id, domain, is_default, mx_verified, tier, owner_user_id
             FROM domains
             WHERE status = 'active'
               AND (owner_user_id IS NULL OR owner_user_id = '')
             ORDER BY
               CASE tier WHEN 'free' THEN 0 ELSE 1 END,
               is_default DESC,
               domain ASC`;
  }
  const stmt = params.length > 0 ? db.prepare(query).bind(...params) : db.prepare(query);
  const { results } = await stmt.all();
  return (results || []).map((r) => ({
    id: r.id,
    domain: r.domain,
    isDefault: Boolean(r.is_default),
    mxVerified: Boolean(r.mx_verified),
    tier: r.owner_user_id ? 'custom' : r.tier === 'free' ? 'free' : 'premium',
    ownerUserId: r.owner_user_id || null,
    isOwnedCustom: Boolean(userId && r.owner_user_id && String(r.owner_user_id) === String(userId)),
  }));
}

export async function listAdminDomains(db) {
  await ensureSubscriptionSchema(db);
  const { results } = await db
    .prepare(
      `SELECT
         d.id,
         d.domain,
         d.status,
         d.is_default,
         d.mx_verified,
         d.tier,
         d.owner_user_id,
         u.username AS owner_username,
         d.notes,
         d.created_at,
         d.updated_at,
         COUNT(e.id) AS total_emails,
         COALESCE(SUM(CASE WHEN e.is_bounce = 1 THEN 1 ELSE 0 END), 0) AS bounce_emails,
         MAX(e.received_at) AS last_received_at
       FROM domains d
       LEFT JOIN public_users u ON u.id = d.owner_user_id
       LEFT JOIN emails e ON e.domain = d.domain
       GROUP BY d.id
       ORDER BY
         CASE d.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
         CASE d.tier WHEN 'free' THEN 0 WHEN 'premium' THEN 1 ELSE 2 END,
         d.is_default DESC,
         d.domain ASC`
    )
    .all();

  return (results || []).map((r) => ({
    id: r.id,
    domain: r.domain,
    status: r.status,
    isDefault: Boolean(r.is_default),
    mxVerified: Boolean(r.mx_verified),
    tier: r.owner_user_id ? 'custom' : r.tier === 'free' ? 'free' : 'premium',
    ownerUserId: r.owner_user_id || null,
    ownerUsername: r.owner_username || null,
    notes: r.notes || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    totalEmails: Number(r.total_emails || 0),
    bounceEmails: Number(r.bounce_emails || 0),
    lastReceivedAt: r.last_received_at || null,
  }));
}

export async function addDomains(db, rawList, { status = 'active', notes = '', tier = 'premium', ownerUserId = null } = {}) {
  await ensureSubscriptionSchema(db);
  const validStatus = ['active', 'pending', 'disabled'].includes(status) ? status : 'active';
  const validTier = ['free', 'premium', 'custom'].includes(tier) ? tier : 'premium';
  const now = Date.now();
  const added = [];
  const skipped = [];
  const invalid = [];

  const uniqueDomains = [...new Set(rawList.map(normalizeDomain).filter(Boolean))];

  for (const domain of uniqueDomains) {
    if (!isValidDomain(domain)) {
      invalid.push(domain);
      continue;
    }
    const existing = await db.prepare('SELECT id FROM domains WHERE domain = ?').bind(domain).first();
    if (existing) {
      skipped.push(domain);
      continue;
    }
    const effectiveTier = ownerUserId
      ? 'custom'
      : FREE_TIER_DOMAINS.includes(domain)
        ? 'free'
        : validTier;
    await db
      .prepare(
        `INSERT INTO domains (domain, status, is_default, mx_verified, tier, owner_user_id, notes, created_at, updated_at)
         VALUES (?, ?, 0, 0, ?, ?, ?, ?, ?)`
      )
      .bind(domain, validStatus, effectiveTier, ownerUserId ? String(ownerUserId) : null, String(notes || '').slice(0, 300), now, now)
      .run();
    added.push(domain);
  }

  return { added, skipped, invalid };
}

export async function updateDomain(db, id, patch) {
  await ensureSubscriptionSchema(db);
  const existing = await db.prepare('SELECT * FROM domains WHERE id = ?').bind(id).first();
  if (!existing) return null;

  const now = Date.now();
  const nextStatus = ['active', 'pending', 'disabled'].includes(patch.status) ? patch.status : existing.status;
  const nextNotes = patch.notes !== undefined ? String(patch.notes || '').slice(0, 300) : existing.notes;
  const nextMx = patch.mxVerified !== undefined ? (patch.mxVerified ? 1 : 0) : existing.mx_verified;
  const nextTier = ['free', 'premium', 'custom'].includes(patch.tier) ? patch.tier : (existing.tier || 'premium');
  const nextOwner = patch.ownerUserId !== undefined ? (patch.ownerUserId ? String(patch.ownerUserId) : null) : (existing.owner_user_id || null);

  const stmts = [];
  let nextDefault = existing.is_default;
  if (patch.isDefault === true) {
    stmts.push(db.prepare('UPDATE domains SET is_default = 0'));
    nextDefault = 1;
  } else if (patch.isDefault === false) {
    nextDefault = 0;
  }

  stmts.push(
    db
      .prepare(
        `UPDATE domains
         SET status = ?, is_default = ?, mx_verified = ?, tier = ?, owner_user_id = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(nextStatus, nextDefault, nextMx, nextOwner ? 'custom' : nextTier, nextOwner, nextNotes, now, id)
  );

  await db.batch(stmts);
  return db.prepare('SELECT * FROM domains WHERE id = ?').bind(id).first();
}

export async function deleteDomain(db, id) {
  const existing = await db.prepare('SELECT * FROM domains WHERE id = ?').bind(id).first();
  if (!existing) return null;
  await db.prepare('DELETE FROM domains WHERE id = ?').bind(id).run();
  return existing;
}

export async function saveIncomingEmail(db, parsed) {
  const settings = await getSettings(db);
  const now = parsed.receivedAt || Date.now();
  const expiresAt = now + settings.retentionHours * 60 * 60 * 1000;

  if (!parsed.domain || !parsed.recipient) {
    throw new Error('Recipient email address is invalid or missing');
  }

  const domainRow = await db.prepare('SELECT id, status FROM domains WHERE domain = ?').bind(parsed.domain).first();
  if (!domainRow) {
    if (settings.autoRegisterDomains && isValidDomain(parsed.domain)) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO domains (domain, status, is_default, mx_verified, notes, created_at, updated_at)
           VALUES (?, 'active', 0, 1, 'Otomatis terdaftar dari email masuk', ?, ?)`
        )
        .bind(parsed.domain, now, now)
        .run();
    } else {
      return { saved: false, reason: 'domain_not_registered' };
    }
  } else if (domainRow.status === 'disabled') {
    return { saved: false, reason: 'domain_disabled' };
  } else if (domainRow.status === 'pending') {
    // Promote pending domains to active on first verified delivery.
    await db
      .prepare('UPDATE domains SET status = ?, mx_verified = 1, updated_at = ? WHERE id = ?')
      .bind('active', now, domainRow.id)
      .run();
  } else {
    await db
      .prepare('UPDATE domains SET mx_verified = 1 WHERE id = ? AND mx_verified = 0')
      .bind(domainRow.id)
      .run();
  }

  const stmts = [
    db
      .prepare(
        `INSERT INTO emails (
          id, recipient, local_part, domain, sender, from_name, from_address, header_to,
          subject, snippet, text_body, html_body, message_type, is_bounce, bounce_info,
          otp_code, auth_results, headers_json, raw_source, size_bytes, has_attachments,
          is_read, received_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        parsed.id,
        parsed.recipient,
        parsed.localPart,
        parsed.domain,
        parsed.sender,
        parsed.fromName,
        parsed.fromAddress,
        parsed.headerTo,
        parsed.subject,
        parsed.snippet,
        parsed.textBody,
        parsed.htmlBody,
        parsed.messageType,
        parsed.isBounce ? 1 : 0,
        parsed.bounceInfo ? JSON.stringify(parsed.bounceInfo) : null,
        parsed.otpCode || null,
        parsed.authResults ? JSON.stringify(parsed.authResults) : null,
        JSON.stringify(parsed.headers || []),
        parsed.rawSource || '',
        parsed.sizeBytes || 0,
        (parsed.attachments || []).length > 0 ? 1 : 0,
        now,
        expiresAt
      ),
  ];

  for (const att of parsed.attachments || []) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO attachments (id, email_id, filename, mime_type, size_bytes, content_base64, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(att.id, parsed.id, att.filename, att.mimeType, att.sizeBytes, att.contentBase64, now)
    );
  }

  await db.batch(stmts);
  return { saved: true, id: parsed.id };
}

function serializeListRow(r) {
  const bounceInfo = safeJsonParse(r.bounce_info, null);
  return {
    id: r.id,
    recipient: r.recipient,
    domain: r.domain,
    sender: r.sender,
    fromName: r.from_name,
    fromAddress: r.from_address,
    subject: r.subject,
    snippet: r.snippet,
    messageType: r.message_type,
    isBounce: Boolean(r.is_bounce),
    bounceSummary: bounceInfo
      ? {
          category: bounceInfo.category,
          severity: bounceInfo.severity,
          label: bounceInfo.label,
          smtpCode: bounceInfo.smtpCode,
          enhancedStatus: bounceInfo.enhancedStatus,
          finalRecipient: bounceInfo.finalRecipient,
        }
      : null,
    otpCode: r.otp_code || null,
    hasAttachments: Boolean(r.has_attachments),
    isRead: Boolean(r.is_read),
    sizeBytes: Number(r.size_bytes || 0),
    receivedAt: r.received_at,
    expiresAt: r.expires_at,
  };
}

export async function listInbox(db, recipient, { filter = 'all', q = '', limit = 50 } = {}) {
  const now = Date.now();
  const conditions = ['recipient = ?', 'expires_at > ?'];
  const params = [recipient, now];

  if (filter === 'bounce') {
    conditions.push('is_bounce = 1');
  } else if (filter === 'otp') {
    conditions.push("message_type = 'otp'");
  } else if (filter === 'inbox') {
    conditions.push('is_bounce = 0');
  }

  if (q && q.trim()) {
    const like = `%${q.trim()}%`;
    conditions.push('(subject LIKE ? OR sender LIKE ? OR from_name LIKE ? OR from_address LIKE ? OR snippet LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  params.push(clampedLimit);

  const { results } = await db
    .prepare(
      `SELECT id, recipient, domain, sender, from_name, from_address, subject, snippet,
              message_type, is_bounce, bounce_info, otp_code, has_attachments, is_read,
              size_bytes, received_at, expires_at
       FROM emails
       WHERE ${conditions.join(' AND ')}
       ORDER BY received_at DESC
       LIMIT ?`
    )
    .bind(...params)
    .all();

  const counts = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN is_bounce = 1 THEN 1 ELSE 0 END), 0) AS bounce,
         COALESCE(SUM(CASE WHEN message_type = 'otp' THEN 1 ELSE 0 END), 0) AS otp,
         COALESCE(SUM(CASE WHEN is_bounce = 0 THEN 1 ELSE 0 END), 0) AS inbox,
         COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unread
       FROM emails
       WHERE recipient = ? AND expires_at > ?`
    )
    .bind(recipient, now)
    .first();

  return {
    messages: (results || []).map(serializeListRow),
    counts: {
      all: Number(counts?.total || 0),
      inbox: Number(counts?.inbox || 0),
      bounce: Number(counts?.bounce || 0),
      otp: Number(counts?.otp || 0),
      unread: Number(counts?.unread || 0),
    },
  };
}

export async function getEmailDetail(db, id, { expectedRecipient = null, markRead = true } = {}) {
  const row = await db.prepare('SELECT * FROM emails WHERE id = ?').bind(id).first();
  if (!row) return null;
  if (expectedRecipient && row.recipient !== expectedRecipient) {
    return null;
  }

  if (markRead && !row.is_read) {
    await db.prepare('UPDATE emails SET is_read = 1 WHERE id = ?').bind(id).run();
    row.is_read = 1;
  }

  const { results: attRows } = await db
    .prepare('SELECT id, filename, mime_type, size_bytes, (content_base64 IS NOT NULL) AS downloadable FROM attachments WHERE email_id = ?')
    .bind(id)
    .all();

  return {
    id: row.id,
    recipient: row.recipient,
    localPart: row.local_part,
    domain: row.domain,
    sender: row.sender,
    fromName: row.from_name,
    fromAddress: row.from_address,
    headerTo: row.header_to,
    subject: row.subject,
    snippet: row.snippet,
    textBody: row.text_body,
    htmlBody: row.html_body,
    messageType: row.message_type,
    isBounce: Boolean(row.is_bounce),
    bounceInfo: safeJsonParse(row.bounce_info, null),
    otpCode: row.otp_code || null,
    authResults: safeJsonParse(row.auth_results, null),
    headers: safeJsonParse(row.headers_json, []),
    rawSource: row.raw_source,
    sizeBytes: Number(row.size_bytes || 0),
    isRead: Boolean(row.is_read),
    receivedAt: row.received_at,
    expiresAt: row.expires_at,
    attachments: (attRows || []).map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mime_type,
      sizeBytes: Number(a.size_bytes || 0),
      downloadable: Boolean(a.downloadable),
    })),
  };
}

export async function getAttachmentWithOwner(db, attachmentId) {
  return db
    .prepare(
      `SELECT a.id, a.email_id, a.filename, a.mime_type, a.size_bytes, a.content_base64, e.recipient
       FROM attachments a
       JOIN emails e ON e.id = a.email_id
       WHERE a.id = ?`
    )
    .bind(attachmentId)
    .first();
}

// Delete linked attachment rows explicitly so cleanup holds even if foreign keys are disabled.
export async function deleteEmail(db, id, expectedRecipient = null) {
  if (expectedRecipient) {
    const exists = await db
      .prepare('SELECT id FROM emails WHERE id = ? AND recipient = ?')
      .bind(id, expectedRecipient)
      .first();
    if (!exists) return false;
    await db.batch([
      db.prepare('DELETE FROM attachments WHERE email_id = ?').bind(id),
      db.prepare('DELETE FROM emails WHERE id = ? AND recipient = ?').bind(id, expectedRecipient),
    ]);
    return true;
  }
  const exists = await db.prepare('SELECT id FROM emails WHERE id = ?').bind(id).first();
  if (!exists) return false;
  await db.batch([
    db.prepare('DELETE FROM attachments WHERE email_id = ?').bind(id),
    db.prepare('DELETE FROM emails WHERE id = ?').bind(id),
  ]);
  return true;
}

export async function clearInbox(db, recipient) {
  await db
    .prepare('DELETE FROM attachments WHERE email_id IN (SELECT id FROM emails WHERE recipient = ?)')
    .bind(recipient)
    .run();
  const res = await db.prepare('DELETE FROM emails WHERE recipient = ?').bind(recipient).run();
  return Number(res.meta?.changes || 0);
}

export async function listAdminMessages(db, { domain = '', type = 'all', q = '', limit = 50, offset = 0 } = {}) {
  const conditions = ['1 = 1'];
  const params = [];

  if (domain && domain !== 'all') {
    conditions.push('domain = ?');
    params.push(normalizeDomain(domain));
  }
  if (type === 'bounce') {
    conditions.push('is_bounce = 1');
  } else if (type === 'otp') {
    conditions.push("message_type = 'otp'");
  } else if (type === 'inbox') {
    conditions.push('is_bounce = 0');
  }
  if (q && q.trim()) {
    const like = `%${q.trim()}%`;
    conditions.push(
      '(recipient LIKE ? OR subject LIKE ? OR sender LIKE ? OR from_address LIKE ? OR snippet LIKE ? OR bounce_info LIKE ?)'
    );
    params.push(like, like, like, like, like, like);
  }

  const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const clampedOffset = Math.max(0, Number(offset) || 0);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM emails WHERE ${conditions.join(' AND ')}`)
    .bind(...params)
    .first();

  const { results } = await db
    .prepare(
      `SELECT id, recipient, domain, sender, from_name, from_address, subject, snippet,
              message_type, is_bounce, bounce_info, otp_code, has_attachments, is_read,
              size_bytes, received_at, expires_at
       FROM emails
       WHERE ${conditions.join(' AND ')}
       ORDER BY received_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, clampedLimit, clampedOffset)
    .all();

  return {
    total: Number(countRow?.total || 0),
    messages: (results || []).map(serializeListRow),
  };
}

const ensuredDbs = new WeakSet();

export async function ensureMailboxesTable(db) {
  if (ensuredDbs.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS mailboxes (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         address TEXT NOT NULL UNIQUE,
         local_part TEXT NOT NULL,
         domain TEXT NOT NULL,
         label TEXT NOT NULL DEFAULT '',
         status TEXT NOT NULL DEFAULT 'active',
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_mailboxes_domain ON mailboxes (domain, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_mailboxes_status ON mailboxes (status, created_at DESC)'),
  ]);

  // One-time migration backfill so already-received live emails remain readable
  // until Admin edits or removes them.
  const flag = await db.prepare("SELECT value FROM settings WHERE key = 'mailboxes_initialized'").first();
  if (!flag) {
    const now = Date.now();
    const existing = await db
      .prepare('SELECT DISTINCT recipient, domain FROM emails WHERE recipient IS NOT NULL AND domain IS NOT NULL')
      .all();
    const rows = existing.results || [];
    for (const row of rows) {
      const normalized = normalizeEmailAddress(row.recipient);
      if (!normalized) continue;
      await db
        .prepare(
          `INSERT OR IGNORE INTO mailboxes (address, local_part, domain, label, status, created_at, updated_at)
           VALUES (?, ?, ?, 'Email terdaftar sebelum pembaruan', 'active', ?, ?)`
        )
        .bind(normalized.address, normalized.localPart, normalized.domain, now, now)
        .run();
    }
    await db
      .prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('mailboxes_initialized', '1', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
      )
      .bind(now)
      .run();
  }

  if (!(await tableHasColumn(db, 'mailboxes', 'access_key'))) {
    await db.prepare('ALTER TABLE mailboxes ADD COLUMN access_key TEXT DEFAULT NULL').run();
  }

  ensuredDbs.add(db);
}

function generateMailboxAccessKey() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let out = '';
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export async function getMailbox(db, rawAddress) {
  await ensureMailboxesTable(db);
  const normalized = normalizeEmailAddress(rawAddress);
  if (!normalized) return null;
  const row = await db
    .prepare('SELECT id, address, local_part, domain, label, status, access_key, created_at, updated_at FROM mailboxes WHERE address = ?')
    .bind(normalized.address)
    .first();
  if (!row) return null;
  return {
    id: row.id,
    address: row.address,
    localPart: row.local_part,
    domain: row.domain,
    label: row.label || '',
    status: row.status || 'active',
    accessKey: row.access_key || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAdminMailboxes(db, { domain = 'all', q = '' } = {}) {
  await ensureMailboxesTable(db);
  const conditions = ['1 = 1'];
  const params = [];

  if (domain && domain !== 'all') {
    conditions.push('m.domain = ?');
    params.push(normalizeDomain(domain));
  }
  if (q && q.trim()) {
    const like = `%${q.trim().toLowerCase()}%`;
    conditions.push('(LOWER(m.address) LIKE ? OR LOWER(m.label) LIKE ?)');
    params.push(like, like);
  }

  const { results } = await db
    .prepare(
      `SELECT
         m.id,
         m.address,
         m.local_part,
         m.domain,
         m.label,
         m.status,
         m.access_key,
         m.created_at,
         m.updated_at,
         COUNT(e.id) AS total_emails,
         COALESCE(SUM(CASE WHEN e.is_bounce = 1 THEN 1 ELSE 0 END), 0) AS bounce_emails,
         MAX(e.received_at) AS last_received_at
       FROM mailboxes m
       LEFT JOIN emails e ON e.recipient = m.address
       WHERE ${conditions.join(' AND ')}
       GROUP BY m.id
       ORDER BY m.created_at DESC, m.address ASC`
    )
    .bind(...params)
    .all();

  return (results || []).map((r) => ({
    id: r.id,
    address: r.address,
    localPart: r.local_part,
    domain: r.domain,
    label: r.label || '',
    status: r.status || 'active',
    accessKey: r.access_key || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    totalEmails: Number(r.total_emails || 0),
    bounceEmails: Number(r.bounce_emails || 0),
    lastReceivedAt: r.last_received_at || null,
  }));
}

export async function createMailboxes(db, rawEntries, { defaultDomain = '', label = '', status = 'active' } = {}) {
  await ensureMailboxesTable(db);
  const validStatus = ['active', 'disabled'].includes(status) ? status : 'active';
  const cleanLabel = String(label || '').trim().slice(0, 160);
  const fallbackDomain = normalizeDomain(defaultDomain);
  const now = Date.now();

  const added = [];
  const skipped = [];
  const invalid = [];

  const uniqueInputs = [...new Set((rawEntries || []).map((item) => String(item || '').trim().toLowerCase()).filter(Boolean))];

  for (const raw of uniqueInputs) {
    const candidate = raw.includes('@') ? raw : fallbackDomain ? `${raw}@${fallbackDomain}` : '';
    const normalized = normalizeEmailAddress(candidate);
    if (!normalized) {
      invalid.push(raw);
      continue;
    }

    const domainRow = await db.prepare('SELECT id, status FROM domains WHERE domain = ?').bind(normalized.domain).first();
    if (!domainRow || domainRow.status === 'disabled') {
      invalid.push(normalized.address);
      continue;
    }

    const existing = await db.prepare('SELECT id FROM mailboxes WHERE address = ?').bind(normalized.address).first();
    if (existing) {
      skipped.push(normalized.address);
      continue;
    }

    await db
      .prepare(
        `INSERT INTO mailboxes (address, local_part, domain, label, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(normalized.address, normalized.localPart, normalized.domain, cleanLabel, validStatus, now, now)
      .run();
    added.push(normalized.address);
  }

  return { added, skipped, invalid };
}

export async function updateMailbox(db, id, patch) {
  await ensureMailboxesTable(db);
  const existing = await db.prepare('SELECT * FROM mailboxes WHERE id = ?').bind(id).first();
  if (!existing) return null;

  const now = Date.now();
  const nextStatus = ['active', 'disabled'].includes(patch.status) ? patch.status : existing.status;
  const nextLabel = patch.label !== undefined ? String(patch.label || '').trim().slice(0, 160) : existing.label;
  let nextAccessKey = existing.access_key || null;
  if (patch.clearAccessKey === true) {
    nextAccessKey = null;
  } else if (patch.rotateAccessKey === true) {
    nextAccessKey = generateMailboxAccessKey();
  } else if (patch.accessKey !== undefined) {
    const cleanKey = String(patch.accessKey || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    nextAccessKey = cleanKey || null;
  }

  await db
    .prepare('UPDATE mailboxes SET status = ?, label = ?, access_key = ?, updated_at = ? WHERE id = ?')
    .bind(nextStatus, nextLabel, nextAccessKey, now, id)
    .run();

  return db.prepare('SELECT * FROM mailboxes WHERE id = ?').bind(id).first();
}

export async function deleteMailbox(db, id, { purgeMessages = false } = {}) {
  await ensureMailboxesTable(db);
  const existing = await db.prepare('SELECT * FROM mailboxes WHERE id = ?').bind(id).first();
  if (!existing) return null;

  if (purgeMessages) {
    await db
      .prepare('DELETE FROM attachments WHERE email_id IN (SELECT id FROM emails WHERE recipient = ?)')
      .bind(existing.address)
      .run();
    await db.prepare('DELETE FROM emails WHERE recipient = ?').bind(existing.address).run();
  }

  await db.prepare('DELETE FROM mailboxes WHERE id = ?').bind(id).run();
  return existing;
}

export async function getAdminStats(db) {
  await Promise.all([ensureMailboxesTable(db), ensureSentEmailsTable(db)]);
  const now = Date.now();
  const last24h = now - 24 * 60 * 60 * 1000;

  const [emailStats, domainStats, mailboxStats, sentStats] = await Promise.all([
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_emails,
           COALESCE(SUM(CASE WHEN is_bounce = 1 THEN 1 ELSE 0 END), 0) AS total_bounces,
           COALESCE(SUM(CASE WHEN message_type = 'otp' THEN 1 ELSE 0 END), 0) AS total_otps,
           COALESCE(SUM(CASE WHEN received_at >= ? THEN 1 ELSE 0 END), 0) AS emails_24h,
           COALESCE(SUM(CASE WHEN is_bounce = 1 AND received_at >= ? THEN 1 ELSE 0 END), 0) AS bounces_24h,
           COUNT(DISTINCT recipient) AS unique_mailboxes
         FROM emails`
      )
      .bind(last24h, last24h)
      .first(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_domains,
           COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active_domains,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_domains,
           COALESCE(SUM(CASE WHEN status = 'disabled' THEN 1 ELSE 0 END), 0) AS disabled_domains
         FROM domains`
      )
      .first(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_mailboxes,
           COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active_mailboxes
         FROM mailboxes`
      )
      .first(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_sent,
           COALESCE(SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END), 0) AS sent_ok,
           COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS sent_failed,
           COALESCE(SUM(CASE WHEN sent_at >= ? AND status = 'sent' THEN 1 ELSE 0 END), 0) AS sent_24h
         FROM sent_emails`
      )
      .bind(last24h)
      .first(),
  ]);

  return {
    totalEmails: Number(emailStats?.total_emails || 0),
    totalBounces: Number(emailStats?.total_bounces || 0),
    totalOtps: Number(emailStats?.total_otps || 0),
    emails24h: Number(emailStats?.emails_24h || 0),
    bounces24h: Number(emailStats?.bounces_24h || 0),
    uniqueMailboxes: Number(emailStats?.unique_mailboxes || 0),
    totalMailboxes: Number(mailboxStats?.total_mailboxes || 0),
    activeMailboxes: Number(mailboxStats?.active_mailboxes || 0),
    totalDomains: Number(domainStats?.total_domains || 0),
    activeDomains: Number(domainStats?.active_domains || 0),
    pendingDomains: Number(domainStats?.pending_domains || 0),
    disabledDomains: Number(domainStats?.disabled_domains || 0),
    totalSent: Number(sentStats?.total_sent || 0),
    sentOk: Number(sentStats?.sent_ok || 0),
    sentFailed: Number(sentStats?.sent_failed || 0),
    sent24h: Number(sentStats?.sent_24h || 0),
  };
}

const ensuredTotpShareDbs = new WeakSet();

export async function ensureTotpSharesTable(db) {
  if (ensuredTotpShareDbs.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS totp_shares (
         id TEXT PRIMARY KEY,
         label TEXT NOT NULL DEFAULT '',
         secret_b32 TEXT NOT NULL,
         digits INTEGER NOT NULL DEFAULT 6,
         period INTEGER NOT NULL DEFAULT 30,
         algorithm TEXT NOT NULL DEFAULT 'SHA-1',
         revoke_key TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_totp_shares_expires ON totp_shares (expires_at)'),
  ]);
  ensuredTotpShareDbs.add(db);
}

function randomUrlToken(byteLen = 12) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let str = '';
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (let i = 0; i < bytes.length; i++) {
    str += chars[bytes[i] % chars.length];
  }
  return str;
}

export async function createTotpShare(
  db,
  { label = '', secretBase32, digits = 6, period = 30, algorithm = 'SHA-1', expiresInHours = 24 }
) {
  await ensureTotpSharesTable(db);
  const now = Date.now();
  const validHours = [1, 24, 168].includes(Number(expiresInHours)) ? Number(expiresInHours) : 24;
  const expiresAt = now + validHours * 60 * 60 * 1000;
  const id = randomUrlToken(14);
  const revokeKey = randomUrlToken(18);
  const cleanLabel = String(label || 'Akun 2FA').trim().slice(0, 120) || 'Akun 2FA';

  await db
    .prepare(
      `INSERT INTO totp_shares (id, label, secret_b32, digits, period, algorithm, revoke_key, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, cleanLabel, secretBase32, digits, period, algorithm, revokeKey, now, expiresAt)
    .run();

  return {
    id,
    label: cleanLabel,
    digits,
    period,
    createdAt: now,
    expiresAt,
    revokeKey,
  };
}

export async function getTotpShare(db, id) {
  await ensureTotpSharesTable(db);
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const now = Date.now();
  const row = await db
    .prepare(
      'SELECT id, label, secret_b32, digits, period, algorithm, created_at, expires_at FROM totp_shares WHERE id = ?'
    )
    .bind(cleanId)
    .first();

  if (!row) return null;
  if (Number(row.expires_at) <= now) {
    await db.prepare('DELETE FROM totp_shares WHERE id = ?').bind(cleanId).run();
    return null;
  }

  return {
    id: row.id,
    label: row.label,
    secretBase32: row.secret_b32,
    digits: Number(row.digits || 6),
    period: Number(row.period || 30),
    algorithm: row.algorithm || 'SHA-1',
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
  };
}

export async function deleteTotpShare(db, id, revokeKey = '', { isAdmin = false } = {}) {
  await ensureTotpSharesTable(db);
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;

  const row = await db.prepare('SELECT id, revoke_key FROM totp_shares WHERE id = ?').bind(cleanId).first();
  if (!row) return false;
  if (!isAdmin && (!revokeKey || row.revoke_key !== revokeKey)) {
    return null;
  }

  await db.prepare('DELETE FROM totp_shares WHERE id = ?').bind(cleanId).run();
  return true;
}

export async function purgeExpiredEmails(db, olderThanHours = null) {
  await ensureTotpSharesTable(db);
  const now = Date.now();
  await db.prepare('DELETE FROM totp_shares WHERE expires_at <= ?').bind(now).run();
  let res;
  if (olderThanHours !== null && olderThanHours >= 0) {
    const cutoff = now - olderThanHours * 60 * 60 * 1000;
    await db
      .prepare('DELETE FROM attachments WHERE email_id IN (SELECT id FROM emails WHERE received_at < ?)')
      .bind(cutoff)
      .run();
    res = await db.prepare('DELETE FROM emails WHERE received_at < ?').bind(cutoff).run();
  } else {
    await db
      .prepare('DELETE FROM attachments WHERE email_id IN (SELECT id FROM emails WHERE expires_at <= ?)')
      .bind(now)
      .run();
    res = await db.prepare('DELETE FROM emails WHERE expires_at <= ?').bind(now).run();
  }
  return Number(res.meta?.changes || 0);
}

export async function getDomainByName(db, rawDomain) {
  const dom = normalizeDomain(rawDomain);
  if (!dom) return null;
  const row = await db
    .prepare('SELECT id, domain, status, is_default, mx_verified, notes FROM domains WHERE domain = ?')
    .bind(dom)
    .first();
  if (!row) return null;
  return {
    id: row.id,
    domain: row.domain,
    status: row.status,
    isDefault: Boolean(row.is_default),
    mxVerified: Boolean(row.mx_verified),
    notes: row.notes || '',
  };
}

const ensuredSentDbs = new WeakSet();

export async function ensureSentEmailsTable(db) {
  if (ensuredSentDbs.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sent_emails (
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
         status TEXT NOT NULL DEFAULT 'sent',
         error_message TEXT NOT NULL DEFAULT '',
         in_reply_to TEXT NOT NULL DEFAULT '',
         sent_at INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sent_emails_sent_at ON sent_emails (sent_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sent_emails_from ON sent_emails (from_address, sent_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sent_emails_domain ON sent_emails (from_domain, sent_at DESC)'),
  ]);
  ensuredSentDbs.add(db);
}

function serializeSentRow(r, { includeBodies = false } = {}) {
  const base = {
    id: r.id,
    fromAddress: r.from_address,
    fromName: r.from_name || '',
    fromDomain: r.from_domain,
    to: safeJsonParse(r.to_addresses, []),
    cc: safeJsonParse(r.cc_addresses, []),
    bcc: safeJsonParse(r.bcc_addresses, []),
    replyTo: r.reply_to || '',
    subject: r.subject || '(Tanpa Subjek)',
    snippet: r.snippet || '',
    attachments: safeJsonParse(r.attachments_json, []),
    provider: r.provider || 'cloudflare',
    providerMessageId: r.provider_message_id || '',
    status: r.status || 'sent',
    errorMessage: r.error_message || '',
    inReplyTo: r.in_reply_to || '',
    sentAt: Number(r.sent_at || 0),
  };
  if (includeBodies) {
    base.textBody = r.text_body || '';
    base.htmlBody = r.html_body || '';
  }
  return base;
}

export async function saveSentEmail(db, record) {
  await ensureSentEmailsTable(db);
  const id = record.id || crypto.randomUUID();
  const sentAt = record.sentAt || Date.now();
  const attachmentsMeta = (record.attachments || []).map((a) => ({
    filename: a.filename || a.name || 'lampiran',
    mimeType: a.mimeType || a.type || 'application/octet-stream',
    sizeBytes: Number(a.sizeBytes || 0),
  }));

  await db
    .prepare(
      `INSERT INTO sent_emails (
         id, from_address, from_name, from_domain, to_addresses, cc_addresses, bcc_addresses,
         reply_to, subject, snippet, text_body, html_body, attachments_json,
         provider, provider_message_id, status, error_message, in_reply_to, sent_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      record.fromAddress,
      record.fromName || '',
      record.fromDomain,
      JSON.stringify(record.to || []),
      JSON.stringify(record.cc || []),
      JSON.stringify(record.bcc || []),
      record.replyTo || '',
      record.subject || '(Tanpa Subjek)',
      record.snippet || '',
      String(record.textBody || '').slice(0, 200000),
      String(record.htmlBody || '').slice(0, 300000),
      JSON.stringify(attachmentsMeta),
      record.provider || 'cloudflare',
      record.providerMessageId || '',
      record.status === 'failed' ? 'failed' : 'sent',
      String(record.errorMessage || '').slice(0, 1000),
      record.inReplyTo || '',
      sentAt
    )
    .run();

  return {
    id,
    fromAddress: record.fromAddress,
    fromName: record.fromName || '',
    fromDomain: record.fromDomain,
    to: record.to || [],
    cc: record.cc || [],
    bcc: record.bcc || [],
    replyTo: record.replyTo || '',
    subject: record.subject || '(Tanpa Subjek)',
    snippet: record.snippet || '',
    attachments: attachmentsMeta,
    provider: record.provider || 'cloudflare',
    providerMessageId: record.providerMessageId || '',
    status: record.status === 'failed' ? 'failed' : 'sent',
    errorMessage: record.errorMessage || '',
    inReplyTo: record.inReplyTo || '',
    sentAt,
  };
}

export async function listSentEmails(db, { domain = 'all', status = 'all', q = '', limit = 50, offset = 0 } = {}) {
  await ensureSentEmailsTable(db);
  const conditions = ['1 = 1'];
  const params = [];

  if (domain && domain !== 'all') {
    conditions.push('from_domain = ?');
    params.push(normalizeDomain(domain));
  }
  if (status === 'sent' || status === 'failed') {
    conditions.push('status = ?');
    params.push(status);
  }
  if (q && q.trim()) {
    const like = `%${q.trim()}%`;
    conditions.push(
      '(from_address LIKE ? OR from_name LIKE ? OR to_addresses LIKE ? OR subject LIKE ? OR snippet LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const clampedOffset = Math.max(0, Number(offset) || 0);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM sent_emails WHERE ${conditions.join(' AND ')}`)
    .bind(...params)
    .first();

  const { results } = await db
    .prepare(
      `SELECT id, from_address, from_name, from_domain, to_addresses, cc_addresses, bcc_addresses,
              reply_to, subject, snippet, attachments_json, provider, provider_message_id,
              status, error_message, in_reply_to, sent_at
       FROM sent_emails
       WHERE ${conditions.join(' AND ')}
       ORDER BY sent_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, clampedLimit, clampedOffset)
    .all();

  return {
    total: Number(countRow?.total || 0),
    messages: (results || []).map((r) => serializeSentRow(r, { includeBodies: false })),
  };
}

export async function getSentEmailDetail(db, id) {
  await ensureSentEmailsTable(db);
  const row = await db.prepare('SELECT * FROM sent_emails WHERE id = ?').bind(id).first();
  if (!row) return null;
  return serializeSentRow(row, { includeBodies: true });
}

export async function deleteSentEmail(db, id) {
  await ensureSentEmailsTable(db);
  const res = await db.prepare('DELETE FROM sent_emails WHERE id = ?').bind(id).run();
  return Number(res.meta?.changes || 0) > 0;
}

function maskSecretPreview(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export async function getOutboundSettings(db, env = {}) {
  const { results } = await db
    .prepare("SELECT key, value FROM settings WHERE key LIKE 'outbound_%'")
    .all();
  const map = {};
  for (const row of results || []) {
    map[row.key] = row.value;
  }

  const providerRaw = String(map.outbound_provider || env?.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
  const provider = ['auto', 'cloudflare', 'brevo', 'resend', 'smtp'].includes(providerRaw) ? providerRaw : 'auto';

  const brevoDbKey = String(map.outbound_brevo_api_key || '').trim();
  const brevoEnvKey = String(env?.BREVO_API_KEY || '').trim();
  const resendDbKey = String(map.outbound_resend_api_key || '').trim();
  const resendEnvKey = String(env?.RESEND_API_KEY || '').trim();
  const smtpDbHost = String(map.outbound_smtp_host || '').trim();
  const smtpEnvHost = String(env?.SMTP_HOST || '').trim();
  const smtpDbPort = String(map.outbound_smtp_port || '').trim();
  const smtpEnvPort = String(env?.SMTP_PORT || '').trim();
  const smtpDbUser = String(map.outbound_smtp_user || '').trim();
  const smtpEnvUser = String(env?.SMTP_USER || '').trim();
  const smtpDbPass = String(map.outbound_smtp_pass || '');
  const smtpEnvPass = String(env?.SMTP_PASS || '');

  return {
    provider,
    defaultFromName: String(map.outbound_default_from_name || env?.EMAIL_FROM_NAME || 'Al Muthi Creative').trim(),
    brevoApiKey: brevoDbKey || brevoEnvKey,
    brevoKeySource: brevoDbKey ? 'settings' : brevoEnvKey ? 'env' : 'none',
    resendApiKey: resendDbKey || resendEnvKey,
    resendKeySource: resendDbKey ? 'settings' : resendEnvKey ? 'env' : 'none',
    smtpHost: smtpDbHost || smtpEnvHost,
    smtpPort: Math.max(1, Math.min(65535, Number(smtpDbPort || smtpEnvPort || 465) || 465)),
    smtpUser: smtpDbUser || smtpEnvUser,
    smtpPass: smtpDbPass || smtpEnvPass,
    smtpPassSource: smtpDbPass ? 'settings' : smtpEnvPass ? 'env' : 'none',
    smtpSecure: String(map.outbound_smtp_secure || 'auto').trim().toLowerCase(),
  };
}

export function serializeOutboundPublicConfig(config, availability) {
  return {
    provider: config.provider,
    effectiveProvider: availability.provider,
    defaultFromName: config.defaultFromName,
    hasCloudflareBinding: availability.hasCloudflareBinding,
    configuredProviders: availability.configuredProviders,
    hasBrevoKey: Boolean(config.brevoApiKey),
    brevoKeyPreview: maskSecretPreview(config.brevoApiKey),
    brevoKeySource: config.brevoKeySource,
    hasResendKey: Boolean(config.resendApiKey),
    resendKeyPreview: maskSecretPreview(config.resendApiKey),
    resendKeySource: config.resendKeySource,
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpUser: config.smtpUser,
    hasSmtpPass: Boolean(config.smtpPass),
    smtpPassSource: config.smtpPassSource,
    smtpSecure: config.smtpSecure,
  };
}

export async function updateOutboundSettings(db, patch = {}) {
  const now = Date.now();
  const stmts = [];
  const upsert = (key, value) =>
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .bind(key, String(value ?? ''), now);

  if (patch.provider !== undefined) {
    const p = String(patch.provider || 'auto').trim().toLowerCase();
    const valid = ['auto', 'cloudflare', 'brevo', 'resend', 'smtp'].includes(p) ? p : 'auto';
    stmts.push(upsert('outbound_provider', valid));
  }
  if (patch.defaultFromName !== undefined) {
    stmts.push(upsert('outbound_default_from_name', String(patch.defaultFromName || '').trim().slice(0, 120)));
  }
  if (patch.clearBrevoKey === true) {
    stmts.push(upsert('outbound_brevo_api_key', ''));
  } else if (typeof patch.brevoApiKey === 'string' && patch.brevoApiKey.trim()) {
    stmts.push(upsert('outbound_brevo_api_key', patch.brevoApiKey.trim().slice(0, 300)));
  }
  if (patch.clearResendKey === true) {
    stmts.push(upsert('outbound_resend_api_key', ''));
  } else if (typeof patch.resendApiKey === 'string' && patch.resendApiKey.trim()) {
    stmts.push(upsert('outbound_resend_api_key', patch.resendApiKey.trim().slice(0, 300)));
  }
  if (patch.smtpHost !== undefined) {
    stmts.push(upsert('outbound_smtp_host', String(patch.smtpHost || '').trim().slice(0, 200)));
  }
  if (patch.smtpPort !== undefined) {
    const port = Math.max(1, Math.min(65535, Number(patch.smtpPort) || 465));
    stmts.push(upsert('outbound_smtp_port', String(port)));
  }
  if (patch.smtpUser !== undefined) {
    stmts.push(upsert('outbound_smtp_user', String(patch.smtpUser || '').trim().slice(0, 200)));
  }
  if (patch.clearSmtpPass === true) {
    stmts.push(upsert('outbound_smtp_pass', ''));
  } else if (typeof patch.smtpPass === 'string' && patch.smtpPass.length > 0) {
    stmts.push(upsert('outbound_smtp_pass', patch.smtpPass.slice(0, 300)));
  }
  if (patch.smtpSecure !== undefined) {
    const sec = ['auto', 'tls', 'starttls'].includes(String(patch.smtpSecure || '').toLowerCase())
      ? String(patch.smtpSecure).toLowerCase()
      : 'auto';
    stmts.push(upsert('outbound_smtp_secure', sec));
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

/* ==========================================================================
   Public User Accounts & Cross-Device 2FA Vault (Cloudflare D1)
   ========================================================================== */
const PUBLIC_USERNAME_REGEX = /^[a-z0-9][a-z0-9._@+-]{2,63}$/;
const ensuredPublicUserDbs = new WeakSet();

export function normalizePublicUsername(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!PUBLIC_USERNAME_REGEX.test(clean)) return '';
  return clean;
}

export async function ensurePublicUsersTables(db) {
  if (ensuredPublicUserDbs.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS public_users (
         id TEXT PRIMARY KEY,
         username TEXT NOT NULL UNIQUE,
         display_name TEXT NOT NULL DEFAULT '',
         email TEXT DEFAULT NULL,
         password_hash TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL,
         last_login_at INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_public_users_username ON public_users (username)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_public_users_email ON public_users (email)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_totp_keys (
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
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_user_totp_user ON user_totp_keys (user_id, created_at DESC)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_user_totp_user_fp ON user_totp_keys (user_id, secret_fingerprint)'),
  ]);
  ensuredPublicUserDbs.add(db);
}

// amc.web.id sengaja tidak gratis: akun Gratis hanya bisa membuka inbox yang sudah ada di sana.
export const FREE_TIER_DOMAINS = [
  'bluebot.biz.id',
  'zizi.web.id',
  'simanis.biz.id',
  'amcreative.web.id',
  'zaelzo.biz.id',
];

export const FREE_MONTHLY_EMAIL_LIMIT = 10;

export const SUBSCRIPTION_PLANS = {
  free: {
    code: 'free',
    name: 'Gratis (Free)',
    badge: 'Mulai Gratis',
    priceIdr: 0,
    periodLabel: 'selamanya',
    durationDays: 0,
    monthlyEmailLimit: FREE_MONTHLY_EMAIL_LIMIT,
    allPublicDomains: false,
    customDomainIncluded: false,
    freeDomains: FREE_TIER_DOMAINS,
    features: [
      'Maksimal 10 pembuatan email per bulan',
      `Akses ${FREE_TIER_DOMAINS.length} domain gratis: ${FREE_TIER_DOMAINS.join(', ')}`,
      'Kotak masuk real-time & deteksi OTP otomatis',
      'Sinkronisasi 2FA lintas perangkat + Scan QR gratis',
    ],
  },
  premium: {
    code: 'premium',
    name: 'AMC Mail Premium',
    badge: 'Paling Populer',
    priceIdr: 49000,
    periodLabel: '/ bulan',
    durationDays: 30,
    monthlyEmailLimit: null,
    allPublicDomains: true,
    customDomainIncluded: false,
    features: [
      'Pembuatan alamat email Unlimited tanpa batas bulanan',
      'Akses SEMUA domain aktif yang tersedia di website AMC Mail',
      'Termasuk seluruh domain baru yang ditambahkan AMC',
      'Sinkronisasi 2FA lintas perangkat + prioritas dukungan CS',
    ],
  },
  ultra: {
    code: 'ultra',
    name: 'AMC Mail Ultra Custom Domain',
    badge: 'Eksklusif',
    priceIdr: 499000,
    periodLabel: '/ tahun',
    durationDays: 365,
    monthlyEmailLimit: null,
    allPublicDomains: true,
    customDomainIncluded: true,
    features: [
      'Semua fitur Premium (Unlimited email & semua domain website)',
      'Custom Domain Eksklusif (.com, .co.id, .id, .net, atau TLD apa pun)',
      'Dibantu pendaftaran/setup Cloudflare Email Routing oleh tim AMC',
      'Domain custom khusus hanya untuk akun Anda (tidak dipakai pengguna lain)',
    ],
  },
};

const ensuredSubscriptionDbs = new WeakSet();

export function getCurrentWibMonthKey(ts = Date.now()) {
  const wib = new Date(ts + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function resolveEffectivePlan(storedPlan, expiresAt, now = Date.now()) {
  const cleanPlan = ['free', 'premium', 'ultra'].includes(storedPlan) ? storedPlan : 'free';
  if (cleanPlan === 'free') {
    return { storedPlan: 'free', effectivePlan: 'free', isExpired: false, expiresAt: null };
  }
  const exp = Number(expiresAt || 0) || null;
  if (exp && exp < now) {
    return { storedPlan: cleanPlan, effectivePlan: 'free', isExpired: true, expiresAt: exp };
  }
  return { storedPlan: cleanPlan, effectivePlan: cleanPlan, isExpired: false, expiresAt: exp };
}

async function tableHasColumn(db, tableName, colName) {
  const { results } = await db.prepare(`PRAGMA table_info(${tableName})`).all();
  return (results || []).some((row) => String(row.name || '').toLowerCase() === String(colName).toLowerCase());
}

export async function ensureSubscriptionSchema(db) {
  if (ensuredSubscriptionDbs.has(db)) return;
  await ensureMailboxesTable(db);
  await ensurePublicUsersTables(db);

  const now = Date.now();

  if (!(await tableHasColumn(db, 'public_users', 'plan'))) {
    await db.prepare("ALTER TABLE public_users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'").run();
  }
  if (!(await tableHasColumn(db, 'public_users', 'plan_expires_at'))) {
    await db.prepare('ALTER TABLE public_users ADD COLUMN plan_expires_at INTEGER DEFAULT NULL').run();
  }
  if (!(await tableHasColumn(db, 'public_users', 'plan_updated_at'))) {
    await db.prepare('ALTER TABLE public_users ADD COLUMN plan_updated_at INTEGER DEFAULT NULL').run();
  }
  if (!(await tableHasColumn(db, 'domains', 'tier'))) {
    await db.prepare("ALTER TABLE domains ADD COLUMN tier TEXT NOT NULL DEFAULT 'premium'").run();
  }
  if (!(await tableHasColumn(db, 'domains', 'owner_user_id'))) {
    await db.prepare('ALTER TABLE domains ADD COLUMN owner_user_id TEXT DEFAULT NULL').run();
  }
  if (!(await tableHasColumn(db, 'mailboxes', 'owner_user_id'))) {
    await db.prepare('ALTER TABLE mailboxes ADD COLUMN owner_user_id TEXT DEFAULT NULL').run();
  }

  const stmts = [
    db.prepare('CREATE INDEX IF NOT EXISTS idx_domains_tier_status ON domains (tier, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_domains_owner ON domains (owner_user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_mailboxes_owner ON mailboxes (owner_user_id, created_at DESC)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_mailbox_creations (
         id TEXT PRIMARY KEY,
         user_id TEXT NOT NULL,
         address TEXT NOT NULL,
         domain TEXT NOT NULL,
         month_key TEXT NOT NULL,
         created_at INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_user_mb_creations_quota ON user_mailbox_creations (user_id, month_key)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS subscription_orders (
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
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_orders_user ON subscription_orders (user_id, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_orders_status ON subscription_orders (status, created_at DESC)'),
  ];

  for (const freeDomain of FREE_TIER_DOMAINS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO domains (domain, status, is_default, mx_verified, tier, owner_user_id, notes, created_at, updated_at)
           VALUES (?, 'active', 0, 0, 'free', NULL, 'Domain Paket Gratis AMC Mail', ?, ?)`
        )
        .bind(freeDomain, now, now)
    );
    stmts.push(
      db
        .prepare("UPDATE domains SET tier = 'free' WHERE domain = ? AND (owner_user_id IS NULL OR owner_user_id = '')")
        .bind(freeDomain)
    );
  }

  const defaultSettings = [
    ['sub_qris_premium', '/assets/qris-premium-49k.png'],
    ['sub_qris_ultra', '/assets/qris-ultra-499k.png'],
    ['sub_qris_premium_is_exact', 'true'],
    ['sub_qris_ultra_is_exact', 'true'],
    ['sub_wa_cs', '6285117120101'],
  ];
  for (const [k, v] of defaultSettings) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, now)
    );
  }
  // Auto-upgrade legacy fallback placeholder to the official cropped 49k/499k dynamic QRIS assets
  stmts.push(
    db
      .prepare("UPDATE settings SET value = '/assets/qris-premium-49k.png', updated_at = ? WHERE key = 'sub_qris_premium' AND (value = '/assets/qris-amc.png' OR value = '')")
      .bind(now)
  );
  stmts.push(
    db
      .prepare("UPDATE settings SET value = 'true', updated_at = ? WHERE key = 'sub_qris_premium_is_exact' AND EXISTS (SELECT 1 FROM settings WHERE key = 'sub_qris_premium' AND value = '/assets/qris-premium-49k.png')")
      .bind(now)
  );
  stmts.push(
    db
      .prepare("UPDATE settings SET value = '/assets/qris-ultra-499k.png', updated_at = ? WHERE key = 'sub_qris_ultra' AND (value = '/assets/qris-amc.png' OR value = '')")
      .bind(now)
  );
  stmts.push(
    db
      .prepare("UPDATE settings SET value = 'true', updated_at = ? WHERE key = 'sub_qris_ultra_is_exact' AND EXISTS (SELECT 1 FROM settings WHERE key = 'sub_qris_ultra' AND value = '/assets/qris-ultra-499k.png')")
      .bind(now)
  );

  await db.batch(stmts);
  ensuredSubscriptionDbs.add(db);
}

function serializePublicUserRow(row) {
  if (!row) return null;
  const planInfo = resolveEffectivePlan(row.plan || 'free', row.plan_expires_at || null);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    email: row.email || null,
    plan: planInfo.effectivePlan,
    storedPlan: planInfo.storedPlan,
    planExpiresAt: planInfo.expiresAt,
    isPlanExpired: planInfo.isExpired,
    planUpdatedAt: Number(row.plan_updated_at || 0) || null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
    lastLoginAt: Number(row.last_login_at || 0),
  };
}

export async function getPublicUserByUsername(db, rawUsername) {
  await ensureSubscriptionSchema(db);
  const username = normalizePublicUsername(rawUsername);
  if (!username) return null;
  const row = await db
    .prepare(
      `SELECT id, username, display_name, email, password_hash, plan, plan_expires_at, plan_updated_at, created_at, updated_at, last_login_at
       FROM public_users
       WHERE username = ?`
    )
    .bind(username)
    .first();
  if (!row) return null;
  return {
    ...serializePublicUserRow(row),
    passwordHash: row.password_hash,
  };
}

export async function getPublicUserById(db, userId) {
  await ensureSubscriptionSchema(db);
  const cleanId = String(userId || '').trim();
  if (!cleanId) return null;
  const row = await db
    .prepare(
      `SELECT id, username, display_name, email, plan, plan_expires_at, plan_updated_at, created_at, updated_at, last_login_at
       FROM public_users
       WHERE id = ?`
    )
    .bind(cleanId)
    .first();
  return serializePublicUserRow(row);
}

export async function createPublicUser(db, { username, displayName = '', passwordHash }) {
  await ensureSubscriptionSchema(db);
  const normalized = normalizePublicUsername(username);
  if (!normalized) {
    throw new Error('Username/email tidak valid.');
  }
  const existing = await db.prepare('SELECT id FROM public_users WHERE username = ?').bind(normalized).first();
  if (existing) {
    return { created: false, reason: 'USERNAME_TAKEN' };
  }

  const now = Date.now();
  const id = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const cleanDisplay = String(displayName || '').trim().slice(0, 60) || normalized.split('@')[0];
  const emailVal = normalized.includes('@') ? normalized : null;

  await db
    .prepare(
      `INSERT INTO public_users (id, username, display_name, email, password_hash, plan, plan_expires_at, plan_updated_at, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, 'free', NULL, ?, ?, ?, ?)`
    )
    .bind(id, normalized, cleanDisplay, emailVal, passwordHash, now, now, now, now)
    .run();

  return {
    created: true,
    user: {
      id,
      username: normalized,
      displayName: cleanDisplay,
      email: emailVal,
      plan: 'free',
      storedPlan: 'free',
      planExpiresAt: null,
      isPlanExpired: false,
      planUpdatedAt: now,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    },
  };
}

export async function touchPublicUserLogin(db, userId) {
  await ensureSubscriptionSchema(db);
  const now = Date.now();
  await db
    .prepare('UPDATE public_users SET last_login_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, String(userId))
    .run();
}

export async function countUserTotpKeys(db, userId) {
  await ensurePublicUsersTables(db);
  const row = await db
    .prepare('SELECT COUNT(*) AS total FROM user_totp_keys WHERE user_id = ?')
    .bind(String(userId))
    .first();
  return Number(row?.total || 0);
}

export async function listUserTotpKeyRows(db, userId) {
  await ensurePublicUsersTables(db);
  const { results } = await db
    .prepare(
      `SELECT id, user_id, label, secret_enc, digits, period, algorithm, created_at, updated_at
       FROM user_totp_keys
       WHERE user_id = ?
       ORDER BY created_at DESC, updated_at DESC`
    )
    .bind(String(userId))
    .all();
  return results || [];
}

export async function upsertUserTotpKey(
  db,
  {
    userId,
    label = '',
    secretEnc,
    secretFingerprint,
    digits = 6,
    period = 30,
    algorithm = 'SHA-1',
    createdAt = null,
  }
) {
  await ensurePublicUsersTables(db);
  const now = Date.now();
  const cleanLabel = String(label || 'Akun 2FA').trim().slice(0, 120) || 'Akun 2FA';
  const cleanDigits = Number(digits) === 8 ? 8 : 6;
  const cleanPeriod = Math.max(10, Math.min(120, Number(period) || 30));
  const cleanAlgo = ['SHA-1', 'SHA-256', 'SHA-512'].includes(algorithm) ? algorithm : 'SHA-1';

  const existing = await db
    .prepare('SELECT id, created_at FROM user_totp_keys WHERE user_id = ? AND secret_fingerprint = ?')
    .bind(String(userId), secretFingerprint)
    .first();

  if (existing) {
    await db
      .prepare(
        `UPDATE user_totp_keys
         SET label = ?, secret_enc = ?, digits = ?, period = ?, algorithm = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(cleanLabel, secretEnc, cleanDigits, cleanPeriod, cleanAlgo, now, existing.id, String(userId))
      .run();
    return {
      id: existing.id,
      created: false,
      label: cleanLabel,
      digits: cleanDigits,
      period: cleanPeriod,
      algorithm: cleanAlgo,
      createdAt: Number(existing.created_at || now),
      updatedAt: now,
    };
  }

  const id = `k_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const tsCreated = Number(createdAt) > 0 ? Number(createdAt) : now;
  await db
    .prepare(
      `INSERT INTO user_totp_keys (
         id, user_id, label, secret_enc, secret_fingerprint, digits, period, algorithm, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, String(userId), cleanLabel, secretEnc, secretFingerprint, cleanDigits, cleanPeriod, cleanAlgo, tsCreated, now)
    .run();

  return {
    id,
    created: true,
    label: cleanLabel,
    digits: cleanDigits,
    period: cleanPeriod,
    algorithm: cleanAlgo,
    createdAt: tsCreated,
    updatedAt: now,
  };
}

export async function updateUserTotpKeyLabel(db, userId, keyId, label) {
  await ensurePublicUsersTables(db);
  const cleanLabel = String(label || '').trim().slice(0, 120);
  if (!cleanLabel) return null;
  const now = Date.now();
  const res = await db
    .prepare('UPDATE user_totp_keys SET label = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(cleanLabel, now, String(keyId), String(userId))
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function deleteUserTotpKey(db, userId, keyId) {
  await ensurePublicUsersTables(db);
  const res = await db
    .prepare('DELETE FROM user_totp_keys WHERE id = ? AND user_id = ?')
    .bind(String(keyId), String(userId))
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

/* ==========================================================================
   Subscriptions, Monthly Email Creation Quota, Self-Service Mailboxes & Orders
   ========================================================================== */
export async function getUserSubscriptionSummary(db, user) {
  await ensureSubscriptionSchema(db);
  const planInfo = resolveEffectivePlan(user.storedPlan || user.plan || 'free', user.planExpiresAt || null);
  const monthKey = getCurrentWibMonthKey();

  const [usageRow, mailboxRow, customDomainsRes] = await Promise.all([
    db
      .prepare('SELECT COUNT(*) AS total FROM user_mailbox_creations WHERE user_id = ? AND month_key = ?')
      .bind(String(user.id), monthKey)
      .first(),
    db
      .prepare('SELECT COUNT(*) AS total FROM mailboxes WHERE owner_user_id = ?')
      .bind(String(user.id))
      .first(),
    db
      .prepare("SELECT id, domain, status, mx_verified, notes, created_at FROM domains WHERE owner_user_id = ? ORDER BY created_at DESC")
      .bind(String(user.id))
      .all(),
  ]);

  const monthlyUsed = Number(usageRow?.total || 0);
  const monthlyLimit = planInfo.effectivePlan === 'free' ? FREE_MONTHLY_EMAIL_LIMIT : null;
  const monthlyRemaining = monthlyLimit === null ? null : Math.max(0, monthlyLimit - monthlyUsed);
  const planMeta = SUBSCRIPTION_PLANS[planInfo.effectivePlan] || SUBSCRIPTION_PLANS.free;

  return {
    effectivePlan: planInfo.effectivePlan,
    storedPlan: planInfo.storedPlan,
    planName: planMeta.name,
    isExpired: planInfo.isExpired,
    expiresAt: planInfo.expiresAt,
    monthKey,
    monthlyLimit,
    monthlyUsed,
    monthlyRemaining,
    mailboxCount: Number(mailboxRow?.total || 0),
    customDomains: (customDomainsRes.results || []).map((d) => ({
      id: d.id,
      domain: d.domain,
      status: d.status,
      mxVerified: Boolean(d.mx_verified),
      notes: d.notes || '',
      createdAt: Number(d.created_at || 0),
    })),
  };
}

export async function listUserMailboxes(db, userId) {
  await ensureSubscriptionSchema(db);
  const { results } = await db
    .prepare(
      `SELECT
         m.id,
         m.address,
         m.local_part,
         m.domain,
         m.label,
         m.status,
         m.access_key,
         m.created_at,
         m.updated_at,
         d.tier AS domain_tier,
         COUNT(e.id) AS total_emails,
         MAX(e.received_at) AS last_received_at
       FROM mailboxes m
       LEFT JOIN domains d ON d.domain = m.domain
       LEFT JOIN emails e ON e.recipient = m.address
       WHERE m.owner_user_id = ?
       GROUP BY m.id
       ORDER BY m.created_at DESC`
    )
    .bind(String(userId))
    .all();

  return (results || []).map((r) => ({
    id: r.id,
    address: r.address,
    localPart: r.local_part,
    domain: r.domain,
    label: r.label || '',
    status: r.status || 'active',
    domainTier: r.domain_tier || 'premium',
    createdAt: Number(r.created_at || 0),
    updatedAt: Number(r.updated_at || 0),
    totalEmails: Number(r.total_emails || 0),
    lastReceivedAt: r.last_received_at || null,
  }));
}

export async function createUserMailbox(db, user, { username = '', domain = '', label = '' }) {
  await ensureSubscriptionSchema(db);
  const summary = await getUserSubscriptionSummary(db, user);
  const cleanUserPart = String(username || '').trim().toLowerCase();
  const cleanDomain = normalizeDomain(domain);
  const candidate = cleanUserPart.includes('@') ? cleanUserPart : cleanDomain ? `${cleanUserPart}@${cleanDomain}` : '';
  const normalized = normalizeEmailAddress(candidate);

  if (!normalized) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_EMAIL',
      error: 'Format username atau domain email tidak valid. Gunakan huruf kecil, angka, titik, strip, atau underscore.',
    };
  }

  const settings = await getSettings(db);
  if (settings.blockedUsernames.includes(normalized.localPart)) {
    return {
      ok: false,
      status: 400,
      code: 'USERNAME_BLOCKED',
      error: `Username "${normalized.localPart}" dibatasi oleh Admin. Silakan pilih username lain.`,
    };
  }

  const domainRow = await db
    .prepare('SELECT id, domain, status, tier, owner_user_id FROM domains WHERE domain = ?')
    .bind(normalized.domain)
    .first();

  if (!domainRow || domainRow.status !== 'active') {
    return {
      ok: false,
      status: 400,
      code: 'DOMAIN_UNAVAILABLE',
      error: `Domain @${normalized.domain} belum aktif atau tidak tersedia.`,
    };
  }

  const domainTier = domainRow.owner_user_id ? 'custom' : domainRow.tier === 'free' ? 'free' : 'premium';

  // Enforce ownership for custom domains.
  if (domainTier === 'custom') {
    if (String(domainRow.owner_user_id) !== String(user.id)) {
      return {
        ok: false,
        status: 403,
        code: 'CUSTOM_DOMAIN_FORBIDDEN',
        error: `Domain @${normalized.domain} adalah Custom Domain eksklusif milik pengguna lain.`,
      };
    }
    if (summary.effectivePlan !== 'ultra') {
      return {
        ok: false,
        status: 403,
        code: 'PLAN_EXPIRED',
        error: `Paket Ultra Custom Domain Anda sudah berakhir. Perpanjang untuk membuat email baru di @${normalized.domain}.`,
      };
    }
  } else if (summary.effectivePlan === 'free' && domainTier !== 'free') {
    return {
      ok: false,
      status: 403,
      code: 'DOMAIN_REQUIRES_PREMIUM',
      error: `Domain @${normalized.domain} khusus paket Premium/Ultra (Rp 49.000/bulan). Akun Gratis hanya dapat menggunakan domain: ${FREE_TIER_DOMAINS.join(', ')}.`,
    };
  }

  // Enforce monthly creation quota for Free accounts.
  if (summary.monthlyLimit !== null && summary.monthlyUsed >= summary.monthlyLimit) {
    return {
      ok: false,
      status: 403,
      code: 'MONTHLY_QUOTA_EXCEEDED',
      error: `Kuota pembuatan email akun Gratis bulan ini sudah habis (${summary.monthlyUsed}/${summary.monthlyLimit} email). Upgrade ke Premium (Rp 49.000/bulan) untuk email Unlimited & semua domain.`,
    };
  }

  const existing = await db.prepare('SELECT id FROM mailboxes WHERE address = ?').bind(normalized.address).first();
  if (existing) {
    return {
      ok: false,
      status: 409,
      code: 'MAILBOX_EXISTS',
      error: `Alamat email ${normalized.address} sudah digunakan. Silakan pilih username lain.`,
    };
  }

  const now = Date.now();
  const cleanLabel = String(label || '').trim().slice(0, 160);
  const ledgerId = `mbc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  await db.batch([
    db
      .prepare(
        `INSERT INTO mailboxes (address, local_part, domain, label, status, owner_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`
      )
      .bind(normalized.address, normalized.localPart, normalized.domain, cleanLabel, String(user.id), now, now),
    db
      .prepare(
        `INSERT INTO user_mailbox_creations (id, user_id, address, domain, month_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(ledgerId, String(user.id), normalized.address, normalized.domain, summary.monthKey, now),
  ]);

  const [mailboxes, nextSubscription] = await Promise.all([
    listUserMailboxes(db, user.id),
    getUserSubscriptionSummary(db, user),
  ]);

  return {
    ok: true,
    address: normalized.address,
    mailboxes,
    subscription: nextSubscription,
  };
}

export async function deleteUserMailbox(db, userId, mailboxId) {
  await ensureSubscriptionSchema(db);
  const existing = await db
    .prepare('SELECT id, address FROM mailboxes WHERE id = ? AND owner_user_id = ?')
    .bind(Number(mailboxId), String(userId))
    .first();
  if (!existing) return null;

  await db.prepare('DELETE FROM mailboxes WHERE id = ? AND owner_user_id = ?').bind(existing.id, String(userId)).run();
  return existing;
}

export async function getSubscriptionQrisConfig(db) {
  await ensureSubscriptionSchema(db);
  const { results } = await db
    .prepare(
      `SELECT key, value FROM settings
       WHERE key IN ('sub_qris_premium', 'sub_qris_ultra', 'sub_qris_premium_is_exact', 'sub_qris_ultra_is_exact', 'sub_wa_cs')`
    )
    .all();
  const map = {};
  for (const r of results || []) map[r.key] = r.value;

  const premiumQrisUrl = String(map.sub_qris_premium || '').trim() || '/assets/qris-premium-49k.png';
  const ultraQrisUrl = String(map.sub_qris_ultra || '').trim() || '/assets/qris-ultra-499k.png';
  const waCs = String(map.sub_wa_cs || '6285117120101').replace(/[^\d]/g, '') || '6285117120101';

  return {
    premiumQrisUrl,
    premiumQrisIsExact: map.sub_qris_premium_is_exact !== 'false',
    ultraQrisUrl,
    ultraQrisIsExact: map.sub_qris_ultra_is_exact !== 'false',
    waCs,
  };
}

export async function updateSubscriptionQrisConfig(db, patch = {}) {
  await ensureSubscriptionSchema(db);
  const now = Date.now();
  const stmts = [];
  const upsert = (k, v) =>
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .bind(k, String(v), now);

  if (patch.premiumQrisUrl !== undefined) {
    const clean = String(patch.premiumQrisUrl || '').trim() || '/assets/qris-premium-49k.png';
    if (clean.length > 900000) throw new Error('Ukuran gambar QRIS Premium terlalu besar (maks ~650KB).');
    stmts.push(upsert('sub_qris_premium', clean));
  }
  if (patch.premiumQrisIsExact !== undefined) {
    stmts.push(upsert('sub_qris_premium_is_exact', patch.premiumQrisIsExact ? 'true' : 'false'));
  }
  if (patch.ultraQrisUrl !== undefined) {
    const clean = String(patch.ultraQrisUrl || '').trim() || '/assets/qris-ultra-499k.png';
    if (clean.length > 900000) throw new Error('Ukuran gambar QRIS Ultra terlalu besar (maks ~650KB).');
    stmts.push(upsert('sub_qris_ultra', clean));
  }
  if (patch.ultraQrisIsExact !== undefined) {
    stmts.push(upsert('sub_qris_ultra_is_exact', patch.ultraQrisIsExact ? 'true' : 'false'));
  }
  if (patch.waCs !== undefined) {
    const cleanWa = String(patch.waCs || '').replace(/[^\d]/g, '');
    if (cleanWa.length >= 9 && cleanWa.length <= 16) {
      stmts.push(upsert('sub_wa_cs', cleanWa));
    }
  }

  if (stmts.length > 0) await db.batch(stmts);
  return getSubscriptionQrisConfig(db);
}

function serializeOrderRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    invoiceCode: r.invoice_code,
    userId: r.user_id,
    username: r.username,
    planCode: r.plan_code,
    planName: r.plan_name,
    amountIdr: Number(r.amount_idr || 0),
    durationDays: Number(r.duration_days || 30),
    customDomain: r.custom_domain || null,
    customDomainMode: r.custom_domain_mode || null,
    whatsapp: r.whatsapp || '',
    notes: r.notes || '',
    status: r.status,
    paymentNote: r.payment_note || '',
    adminNote: r.admin_note || '',
    createdAt: Number(r.created_at || 0),
    updatedAt: Number(r.updated_at || 0),
    confirmedAt: Number(r.confirmed_at || 0) || null,
    approvedAt: Number(r.approved_at || 0) || null,
  };
}

function generateInvoiceCode() {
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `AMCM-${y}${m}${d}-${rand}`;
}

export async function createSubscriptionOrder(
  db,
  user,
  { planCode = 'premium', customDomain = '', customDomainMode = 'buy_and_setup', whatsapp = '', notes = '' }
) {
  await ensureSubscriptionSchema(db);
  const code = planCode === 'ultra' ? 'ultra' : planCode === 'premium' ? 'premium' : '';
  if (!code) {
    return { ok: false, status: 400, code: 'INVALID_PLAN', error: 'Pilih paket Premium (Rp 49.000) atau Ultra Custom Domain (Rp 499.000).' };
  }

  const plan = SUBSCRIPTION_PLANS[code];
  let cleanCustomDomain = null;
  let cleanMode = null;

  if (code === 'ultra') {
    const normalizedDom = normalizeDomain(customDomain);
    if (!normalizedDom || !isValidDomain(normalizedDom)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CUSTOM_DOMAIN',
        error: 'Masukkan nama Custom Domain yang valid (contoh: bisnisku.com atau toko.co.id).',
      };
    }
    const existingDom = await db
      .prepare('SELECT id, owner_user_id FROM domains WHERE domain = ?')
      .bind(normalizedDom)
      .first();
    if (existingDom && String(existingDom.owner_user_id || '') !== String(user.id)) {
      return {
        ok: false,
        status: 409,
        code: 'DOMAIN_ALREADY_USED',
        error: `Domain ${normalizedDom} sudah terdaftar di AMC Mail. Silakan pilih nama domain lain.`,
      };
    }
    cleanCustomDomain = normalizedDom;
    cleanMode = customDomainMode === 'own_domain' ? 'own_domain' : 'buy_and_setup';
  }

  const now = Date.now();
  const id = `ord_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const invoiceCode = generateInvoiceCode();
  const cleanWa = String(whatsapp || '').trim().slice(0, 32);
  const cleanNotes = String(notes || '').trim().slice(0, 300);

  await db
    .prepare(
      `INSERT INTO subscription_orders (
         id, invoice_code, user_id, username, plan_code, plan_name, amount_idr, duration_days,
         custom_domain, custom_domain_mode, whatsapp, notes, status, payment_note, admin_note,
         created_at, updated_at, confirmed_at, approved_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?, ?, NULL, NULL)`
    )
    .bind(
      id,
      invoiceCode,
      String(user.id),
      String(user.username),
      plan.code,
      plan.name,
      plan.priceIdr,
      plan.durationDays,
      cleanCustomDomain,
      cleanMode,
      cleanWa,
      cleanNotes,
      now,
      now
    )
    .run();

  const row = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(id).first();
  return { ok: true, order: serializeOrderRow(row) };
}

export async function listUserSubscriptionOrders(db, userId) {
  await ensureSubscriptionSchema(db);
  const { results } = await db
    .prepare('SELECT * FROM subscription_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .bind(String(userId))
    .all();
  return (results || []).map(serializeOrderRow);
}

export async function confirmUserSubscriptionOrder(db, userId, orderId, { paymentNote = '', whatsapp = '' } = {}) {
  await ensureSubscriptionSchema(db);
  const existing = await db
    .prepare('SELECT * FROM subscription_orders WHERE id = ? AND user_id = ?')
    .bind(String(orderId), String(userId))
    .first();
  if (!existing) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  if (existing.status === 'approved') return { ok: false, status: 400, error: 'Pesanan ini sudah disetujui dan aktif.' };
  if (existing.status === 'cancelled' || existing.status === 'rejected') {
    return { ok: false, status: 400, error: 'Pesanan ini sudah dibatalkan atau ditolak.' };
  }

  const now = Date.now();
  const nextWa = String(whatsapp || '').trim().slice(0, 32) || existing.whatsapp || '';
  const cleanNote = String(paymentNote || '').trim().slice(0, 240);

  await db
    .prepare(
      `UPDATE subscription_orders
       SET status = 'waiting_confirmation', payment_note = ?, whatsapp = ?, confirmed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(cleanNote, nextWa, now, now, existing.id, String(userId))
    .run();

  const updated = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(existing.id).first();
  return { ok: true, order: serializeOrderRow(updated) };
}

export async function cancelUserSubscriptionOrder(db, userId, orderId) {
  await ensureSubscriptionSchema(db);
  const existing = await db
    .prepare('SELECT * FROM subscription_orders WHERE id = ? AND user_id = ?')
    .bind(String(orderId), String(userId))
    .first();
  if (!existing) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  if (existing.status === 'approved') return { ok: false, status: 400, error: 'Pesanan yang sudah aktif tidak bisa dibatalkan.' };

  const now = Date.now();
  await db
    .prepare("UPDATE subscription_orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(now, existing.id, String(userId))
    .run();
  return { ok: true };
}

export async function listAdminSubscriptionOverview(db) {
  await ensureSubscriptionSchema(db);
  const monthKey = getCurrentWibMonthKey();
  const [ordersRes, usersRes, qrisConfig] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM subscription_orders
         ORDER BY
           CASE status WHEN 'waiting_confirmation' THEN 0 WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END,
           created_at DESC
         LIMIT 150`
      )
      .all(),
    db
      .prepare(
        `SELECT
           u.id,
           u.username,
           u.display_name,
           u.email,
           u.plan,
           u.plan_expires_at,
           u.plan_updated_at,
           u.created_at,
           u.last_login_at,
           (SELECT COUNT(*) FROM mailboxes m WHERE m.owner_user_id = u.id) AS mailbox_count,
           (SELECT COUNT(*) FROM user_mailbox_creations c WHERE c.user_id = u.id AND c.month_key = ?) AS monthly_used,
           (SELECT GROUP_CONCAT(d.domain, ', ') FROM domains d WHERE d.owner_user_id = u.id) AS custom_domains
         FROM public_users u
         ORDER BY u.created_at DESC
         LIMIT 200`
      )
      .bind(monthKey)
      .all(),
    getSubscriptionQrisConfig(db),
  ]);

  const orders = (ordersRes.results || []).map(serializeOrderRow);
  const users = (usersRes.results || []).map((r) => {
    const base = serializePublicUserRow(r);
    return {
      ...base,
      mailboxCount: Number(r.mailbox_count || 0),
      monthlyUsed: Number(r.monthly_used || 0),
      customDomains: r.custom_domains ? String(r.custom_domains).split(', ').filter(Boolean) : [],
    };
  });

  const stats = {
    pendingOrders: orders.filter((o) => o.status === 'pending' || o.status === 'waiting_confirmation').length,
    waitingConfirmation: orders.filter((o) => o.status === 'waiting_confirmation').length,
    totalUsers: users.length,
    premiumUsers: users.filter((u) => u.plan === 'premium').length,
    ultraUsers: users.filter((u) => u.plan === 'ultra').length,
    freeUsers: users.filter((u) => u.plan === 'free').length,
  };

  return { orders, users, qrisConfig, stats, monthKey };
}

export async function approveSubscriptionOrder(db, orderId, { customDomain = '', adminNote = '' } = {}) {
  await ensureSubscriptionSchema(db);
  const order = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(String(orderId)).first();
  if (!order) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  if (order.status === 'approved') return { ok: false, status: 400, error: 'Pesanan ini sudah disetujui sebelumnya.' };

  const user = await getPublicUserById(db, order.user_id);
  if (!user) return { ok: false, status: 404, error: 'Akun pengguna pemilik pesanan tidak ditemukan.' };

  const now = Date.now();
  const durationMs = Math.max(1, Number(order.duration_days || 30)) * 24 * 60 * 60 * 1000;
  // Extend existing unexpired term if renewing same/higher tier, otherwise start from now.
  const baseTs =
    user.planExpiresAt && user.planExpiresAt > now && (user.plan === order.plan_code || user.plan === 'ultra')
      ? user.planExpiresAt
      : now;
  const nextPlan = user.plan === 'ultra' && order.plan_code === 'premium' ? 'ultra' : order.plan_code;
  const nextExpiresAt = baseTs + durationMs;

  let assignedDomain = null;
  const requestedDom = normalizeDomain(customDomain || order.custom_domain || '');
  if (order.plan_code === 'ultra' && requestedDom) {
    if (!isValidDomain(requestedDom)) {
      return { ok: false, status: 400, error: `Format custom domain "${requestedDom}" tidak valid.` };
    }
    const existingDom = await db.prepare('SELECT id, owner_user_id FROM domains WHERE domain = ?').bind(requestedDom).first();
    if (existingDom && existingDom.owner_user_id && String(existingDom.owner_user_id) !== String(user.id)) {
      return { ok: false, status: 409, error: `Domain ${requestedDom} sudah dimiliki pengguna lain.` };
    }
    if (existingDom) {
      await db
        .prepare(
          `UPDATE domains SET status = 'active', tier = 'custom', owner_user_id = ?, notes = ?, updated_at = ? WHERE id = ?`
        )
        .bind(String(user.id), `Custom Domain Ultra (@${user.username})`, now, existingDom.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO domains (domain, status, is_default, mx_verified, tier, owner_user_id, notes, created_at, updated_at)
           VALUES (?, 'active', 0, 0, 'custom', ?, ?, ?, ?)`
        )
        .bind(requestedDom, String(user.id), `Custom Domain Ultra (@${user.username})`, now, now)
        .run();
    }
    assignedDomain = requestedDom;
  }

  const cleanAdminNote = String(adminNote || '').trim().slice(0, 240);
  await db.batch([
    db
      .prepare('UPDATE public_users SET plan = ?, plan_expires_at = ?, plan_updated_at = ?, updated_at = ? WHERE id = ?')
      .bind(nextPlan, nextExpiresAt, now, now, String(user.id)),
    db
      .prepare(
        `UPDATE subscription_orders
         SET status = 'approved', custom_domain = ?, admin_note = ?, approved_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(assignedDomain || order.custom_domain || null, cleanAdminNote, now, now, order.id),
  ]);

  const updatedOrder = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(order.id).first();
  return { ok: true, order: serializeOrderRow(updatedOrder), assignedDomain };
}

export async function rejectSubscriptionOrder(db, orderId, { adminNote = '' } = {}) {
  await ensureSubscriptionSchema(db);
  const order = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(String(orderId)).first();
  if (!order) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  if (order.status === 'approved') return { ok: false, status: 400, error: 'Pesanan yang sudah disetujui tidak dapat ditolak.' };

  const now = Date.now();
  await db
    .prepare("UPDATE subscription_orders SET status = 'rejected', admin_note = ?, updated_at = ? WHERE id = ?")
    .bind(String(adminNote || '').trim().slice(0, 240), now, order.id)
    .run();

  const updated = await db.prepare('SELECT * FROM subscription_orders WHERE id = ?').bind(order.id).first();
  return { ok: true, order: serializeOrderRow(updated) };
}

export async function adminSetUserPlan(db, userId, { plan = 'free', durationDays = 30, customDomain = '' } = {}) {
  await ensureSubscriptionSchema(db);
  const user = await getPublicUserById(db, userId);
  if (!user) return { ok: false, status: 404, error: 'Akun pengguna tidak ditemukan.' };

  const cleanPlan = ['free', 'premium', 'ultra'].includes(plan) ? plan : 'free';
  const now = Date.now();
  const days = Math.max(1, Math.min(3650, Number(durationDays) || (cleanPlan === 'ultra' ? 365 : 30)));
  const expiresAt = cleanPlan === 'free' ? null : now + days * 24 * 60 * 60 * 1000;

  let assignedDomain = null;
  if (cleanPlan === 'ultra' && String(customDomain || '').trim()) {
    const dom = normalizeDomain(customDomain);
    if (!isValidDomain(dom)) {
      return { ok: false, status: 400, error: `Format custom domain "${dom}" tidak valid.` };
    }
    const existingDom = await db.prepare('SELECT id, owner_user_id FROM domains WHERE domain = ?').bind(dom).first();
    if (existingDom && existingDom.owner_user_id && String(existingDom.owner_user_id) !== String(user.id)) {
      return { ok: false, status: 409, error: `Domain ${dom} sudah dimiliki pengguna lain.` };
    }
    if (existingDom) {
      await db
        .prepare("UPDATE domains SET status = 'active', tier = 'custom', owner_user_id = ?, notes = ?, updated_at = ? WHERE id = ?")
        .bind(String(user.id), `Custom Domain Ultra (@${user.username})`, now, existingDom.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO domains (domain, status, is_default, mx_verified, tier, owner_user_id, notes, created_at, updated_at)
           VALUES (?, 'active', 0, 0, 'custom', ?, ?, ?, ?)`
        )
        .bind(dom, String(user.id), `Custom Domain Ultra (@${user.username})`, now, now)
        .run();
    }
    assignedDomain = dom;
  }

  await db
    .prepare('UPDATE public_users SET plan = ?, plan_expires_at = ?, plan_updated_at = ?, updated_at = ? WHERE id = ?')
    .bind(cleanPlan, expiresAt, now, now, String(user.id))
    .run();

  const updatedUser = await getPublicUserById(db, user.id);
  return { ok: true, user: updatedUser, assignedDomain };
}



