import { parseIncomingEmail } from './email-parser.js';
import {
  FREE_TIER_DOMAINS,
  SUBSCRIPTION_PLANS,
  addDomains,
  adminSetUserPlan,
  approveSubscriptionOrder,
  cancelUserSubscriptionOrder,
  clearInbox,
  confirmUserSubscriptionOrder,
  countUserTotpKeys,
  createMailboxes,
  createPublicUser,
  createSubscriptionOrder,
  createTotpShare,
  createUserMailbox,
  deleteDomain,
  deleteEmail,
  deleteMailbox,
  deleteSentEmail,
  deleteTotpShare,
  deleteUserMailbox,
  deleteUserTotpKey,
  getAdminStats,
  getAttachmentWithOwner,
  getDomainByName,
  getEmailDetail,
  getMailbox,
  getOutboundSettings,
  getPublicUserById,
  getPublicUserByUsername,
  getSentEmailDetail,
  getSettings,
  getSubscriptionQrisConfig,
  getTotpShare,
  getUserSubscriptionSummary,
  listAdminDomains,
  listAdminMailboxes,
  listAdminMessages,
  listAdminSubscriptionOverview,
  listInbox,
  listPublicDomains,
  listSentEmails,
  listUserMailboxes,
  listUserSubscriptionOrders,
  listUserTotpKeyRows,
  normalizeEmailAddress,
  normalizePublicUsername,
  purgeExpiredEmails,
  rejectSubscriptionOrder,
  saveIncomingEmail,
  saveSentEmail,
  serializeOutboundPublicConfig,
  touchPublicUserLogin,
  updateDomain,
  updateMailbox,
  updateOutboundSettings,
  updateSettings,
  updateSubscriptionQrisConfig,
  updateUserTotpKeyLabel,
  upsertUserTotpKey,
} from './db.js';
import {
  buildUserCookieHeader,
  computeSecretFingerprint,
  constantTimeEqual,
  createAdminToken,
  createUserToken,
  decryptVaultSecret,
  encryptVaultSecret,
  getAdminConfig,
  getUserSessionFromRequest,
  hashPassword,
  isAdminRequest,
  verifyAdminPin,
  verifyPassword,
} from './auth.js';
import { buildSimulatedEmail } from './simulator.js';
import { handleOtpRequest } from './otp.js';
import { handleResetRequest } from './reset.js';
import { handleReceiptRequest } from './receipt.js';
import { handleWelcomeRequest, purgeTransactionalRateLimits } from './transactional.js';
import { generateTotpCode, parseTotpInput } from './totp.js';
import {
  makeSentSnippet,
  resolveEffectiveProvider,
  sendOutboundEmail,
} from './email-sender.js';

const APP_VERSION = '3.2.0';

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function errorJson(message, status = 400, code = 'BAD_REQUEST') {
  return json({ ok: false, error: message, code }, status);
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function safeFilename(name) {
  return String(name || 'download')
    .replace(/[\r\n"\\]/g, '_')
    .slice(0, 140);
}

function isSimulatorAllowed(env) {
  return String(env?.ALLOW_SIMULATOR || '').toLowerCase() === 'true';
}

async function verifyPublicMailboxAccess(db, address, providedKey = '') {
  const mailbox = await getMailbox(db, address);
  if (!mailbox) {
    return {
      ok: false,
      response: errorJson(
        `Alamat email ${address} belum terdaftar. Hanya Admin yang dapat membuat alamat email baru.`,
        404,
        'MAILBOX_NOT_FOUND'
      ),
    };
  }
  if (mailbox.status !== 'active') {
    return {
      ok: false,
      response: errorJson(
        `Alamat email ${address} sedang dinonaktifkan oleh Admin.`,
        403,
        'MAILBOX_DISABLED'
      ),
    };
  }
  if (mailbox.accessKey) {
    const candidate = String(providedKey || '').trim();
    const matched = candidate ? await constantTimeEqual(candidate, mailbox.accessKey) : false;
    if (!matched) {
      return {
        ok: false,
        response: errorJson(
          `Kotak masuk ${address} diproteksi tautan khusus. Buka melalui tautan resmi dari Admin AMC.`,
          403,
          'MAILBOX_KEY_REQUIRED'
        ),
      };
    }
  }
  return { ok: true, mailbox };
}

async function requirePublicUser(request, env) {
  const sess = await getUserSessionFromRequest(request, env);
  if (!sess) {
    return { ok: false, response: errorJson('Silakan masuk ke akun publik terlebih dahulu.', 401, 'USER_UNAUTHORIZED') };
  }
  const user = await getPublicUserById(env.DB, sess.userId);
  if (!user) {
    return { ok: false, response: errorJson('Sesi akun tidak ditemukan. Silakan masuk ulang.', 401, 'USER_NOT_FOUND') };
  }
  return { ok: true, user };
}

async function listDecryptedUserTotpKeys(db, userId, env) {
  const rows = await listUserTotpKeyRows(db, userId);
  const out = [];
  for (const row of rows) {
    try {
      const secret = await decryptVaultSecret(row.secret_enc, env);
      out.push({
        id: row.id,
        label: row.label || 'Akun 2FA',
        secret,
        digits: Number(row.digits || 6),
        period: Number(row.period || 30),
        algorithm: row.algorithm || 'SHA-1',
        createdAt: Number(row.created_at || 0),
        updatedAt: Number(row.updated_at || 0),
        scope: 'cloud',
      });
    } catch {
      // Skip corrupted row without breaking the rest of the user's vault.
    }
  }
  return out;
}

async function handleApi(request, env, url) {
  const { pathname, searchParams } = url;
  const method = request.method.toUpperCase();

  // Endpoint transaksional punya CORS ketat sendiri, jadi dirutekan sebelum preflight global.
  if (pathname === '/api/transactional/welcome') {
    return handleWelcomeRequest(request, env);
  }
  // Struk lunas: server-ke-server dari amc-pay, tanpa CORS.
  if (pathname === '/api/transactional/receipt') {
    return handleReceiptRequest(request, env);
  }
  // Kode OTP email: server-ke-server dari amc-pay, tanpa CORS.
  if (pathname === '/api/transactional/otp') {
    return handleOtpRequest(request, env);
  }
  // Email lupa password: server-ke-server dari amc-pay, tanpa CORS.
  if (pathname === '/api/transactional/reset') {
    return handleResetRequest(request, env);
  }

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-User-Token, X-Mailbox-Key',
      },
    });
  }

  if (pathname === '/api/health' && method === 'GET') {
    return json({
      ok: true,
      app: env?.APP_NAME || 'AMC Mail',
      version: APP_VERSION,
      simulatorEnabled: isSimulatorAllowed(env),
      adminOnlyCreation: true,
      serverTime: Date.now(),
    });
  }

  if (pathname === '/api/domains' && method === 'GET') {
    const [isAdmin, userSess] = await Promise.all([
      isAdminRequest(request, env),
      getUserSessionFromRequest(request, env),
    ]);
    const domains = await listPublicDomains(env.DB, {
      userId: userSess?.userId || null,
      isAdmin,
    });
    const settings = await getSettings(env.DB);
    return json({
      ok: true,
      domains,
      freeDomains: FREE_TIER_DOMAINS,
      defaultDomain:
        domains.find((d) => d.isDefault)?.domain ||
        domains.find((d) => d.tier === 'free')?.domain ||
        domains[0]?.domain ||
        'simanis.biz.id',
      retentionHours: settings.retentionHours,
      blockedUsernames: settings.blockedUsernames,
      adminOnlyCreation: false,
    });
  }

  if (pathname === '/api/plans' && method === 'GET') {
    const [domains, qrisConfig] = await Promise.all([
      listPublicDomains(env.DB, { userId: null, isAdmin: false }),
      getSubscriptionQrisConfig(env.DB),
    ]);
    return json({
      ok: true,
      plans: SUBSCRIPTION_PLANS,
      freeDomains: FREE_TIER_DOMAINS,
      totalPublicDomains: domains.length,
      publicDomains: domains.map((d) => ({ domain: d.domain, tier: d.tier })),
      qrisConfig,
    });
  }

  if (pathname === '/api/inbox' && method === 'GET') {
    const addressRaw = searchParams.get('address') || '';
    const normalized = normalizeEmailAddress(addressRaw);
    if (!normalized) {
      return errorJson('Alamat email tidak valid. Gunakan format username@domain.', 400, 'INVALID_ADDRESS');
    }

    const isAdmin = await isAdminRequest(request, env);
    let mailbox = null;
    if (!isAdmin) {
      const providedKey = searchParams.get('key') || request.headers.get('X-Mailbox-Key') || '';
      const access = await verifyPublicMailboxAccess(env.DB, normalized.address, providedKey);
      if (!access.ok) return access.response;
      mailbox = access.mailbox;
    } else {
      mailbox = await getMailbox(env.DB, normalized.address);
    }

    const filter = searchParams.get('filter') || 'all';
    const q = searchParams.get('q') || '';
    const limit = Number(searchParams.get('limit') || 50);

    const data = await listInbox(env.DB, normalized.address, { filter, q, limit });
    return json({
      ok: true,
      address: normalized.address,
      domain: normalized.domain,
      localPart: normalized.localPart,
      mailboxRegistered: Boolean(mailbox),
      mailbox: mailbox
        ? { id: mailbox.id, label: mailbox.label, status: mailbox.status, protected: Boolean(mailbox.accessKey) }
        : null,
      ...data,
    });
  }

  if (pathname === '/api/inbox' && method === 'DELETE') {
    const isAdmin = await isAdminRequest(request, env);
    if (!isAdmin) {
      return errorJson('Hanya Admin yang dapat menghapus isi kotak masuk.', 401, 'UNAUTHORIZED');
    }
    const addressRaw = searchParams.get('address') || '';
    const normalized = normalizeEmailAddress(addressRaw);
    if (!normalized) {
      return errorJson('Alamat email tidak valid.', 400, 'INVALID_ADDRESS');
    }
    const deleted = await clearInbox(env.DB, normalized.address);
    return json({ ok: true, deleted });
  }

  const rawEmailMatch = pathname.match(/^\/api\/emails\/([^/]+)\/raw$/);
  if (rawEmailMatch && method === 'GET') {
    const emailId = decodeURIComponent(rawEmailMatch[1]);
    const isAdmin = await isAdminRequest(request, env);
    let expectedRecipient = null;
    if (!isAdmin) {
      const normalized = normalizeEmailAddress(searchParams.get('address') || '');
      if (!normalized) return errorJson('Parameter address diperlukan.', 400);
      const providedKey = searchParams.get('key') || request.headers.get('X-Mailbox-Key') || '';
      const access = await verifyPublicMailboxAccess(env.DB, normalized.address, providedKey);
      if (!access.ok) return access.response;
      expectedRecipient = normalized.address;
    }

    const detail = await getEmailDetail(env.DB, emailId, { expectedRecipient, markRead: false });
    if (!detail) return errorJson('Pesan tidak ditemukan.', 404, 'NOT_FOUND');

    return new Response(detail.rawSource || '', {
      status: 200,
      headers: {
        'Content-Type': 'message/rfc822; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFilename(`amc-mail-${detail.id.slice(0, 8)}.eml`)}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const singleEmailMatch = pathname.match(/^\/api\/emails\/([^/]+)$/);
  if (singleEmailMatch) {
    const emailId = decodeURIComponent(singleEmailMatch[1]);
    const isAdmin = await isAdminRequest(request, env);
    let expectedRecipient = null;
    if (!isAdmin) {
      const normalized = normalizeEmailAddress(searchParams.get('address') || '');
      if (!normalized) return errorJson('Parameter address diperlukan.', 400);
      const providedKey = searchParams.get('key') || request.headers.get('X-Mailbox-Key') || '';
      const access = await verifyPublicMailboxAccess(env.DB, normalized.address, providedKey);
      if (!access.ok) return access.response;
      expectedRecipient = normalized.address;
    }

    if (method === 'GET') {
      const detail = await getEmailDetail(env.DB, emailId, { expectedRecipient, markRead: !isAdmin });
      if (!detail) return errorJson('Pesan tidak ditemukan.', 404, 'NOT_FOUND');
      return json({ ok: true, email: detail });
    }

    if (method === 'DELETE') {
      if (!isAdmin) {
        return errorJson('Hanya Admin yang dapat menghapus pesan.', 401, 'UNAUTHORIZED');
      }
      const deleted = await deleteEmail(env.DB, emailId, null);
      if (!deleted) return errorJson('Pesan tidak ditemukan.', 404, 'NOT_FOUND');
      return json({ ok: true, deleted: true });
    }
  }

  const attachmentMatch = pathname.match(/^\/api\/attachments\/([^/]+)$/);
  if (attachmentMatch && method === 'GET') {
    const attId = decodeURIComponent(attachmentMatch[1]);
    const isAdmin = await isAdminRequest(request, env);
    const att = await getAttachmentWithOwner(env.DB, attId);
    if (!att) return errorJson('Lampiran tidak ditemukan.', 404, 'NOT_FOUND');

    if (!isAdmin) {
      const normalized = normalizeEmailAddress(searchParams.get('address') || '');
      if (!normalized || normalized.address !== att.recipient) {
        return errorJson('Akses lampiran ditolak.', 403, 'FORBIDDEN');
      }
      const providedKey = searchParams.get('key') || request.headers.get('X-Mailbox-Key') || '';
      const access = await verifyPublicMailboxAccess(env.DB, normalized.address, providedKey);
      if (!access.ok) return access.response;
    }

    if (!att.content_base64) {
      return errorJson('Lampiran melebihi batas penyimpanan inline database.', 413, 'TOO_LARGE');
    }

    const bytes = base64ToUint8Array(att.content_base64);
    const mime = att.mime_type || 'application/octet-stream';
    const wantInline = searchParams.get('inline') === '1' && /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(mime);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `${wantInline ? 'inline' : 'attachment'}; filename="${safeFilename(att.filename)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  if (pathname === '/api/simulate' && method === 'POST') {
    const isAdmin = await isAdminRequest(request, env);
    if (!isAdmin) {
      return errorJson('Hanya Admin yang dapat mengirim email uji coba.', 403, 'SIMULATOR_DISABLED');
    }

    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const normalized = normalizeEmailAddress(body.recipient || body.address || '');
    if (!normalized) {
      return errorJson('Alamat penerima simulasi tidak valid.', 400, 'INVALID_ADDRESS');
    }

    const scenario = String(body.scenario || 'welcome');
    const sim = buildSimulatedEmail(scenario, normalized.address, {
      failedTarget: body.failedTarget,
      from: body.from,
      subject: body.subject,
      body: body.body,
    });

    const parsed = await parseIncomingEmail({
      raw: sim.raw,
      envelopeFrom: sim.envelopeFrom,
      envelopeTo: sim.envelopeTo,
    });
    const saved = await saveIncomingEmail(env.DB, parsed);
    if (!saved.saved) {
      return errorJson(`Simulasi ditolak: ${saved.reason}`, 422, saved.reason);
    }

    return json({
      ok: true,
      id: saved.id,
      recipient: parsed.recipient,
      messageType: parsed.messageType,
      isBounce: parsed.isBounce,
      otpCode: parsed.otpCode,
      bounceSummary: parsed.bounceInfo
        ? {
            category: parsed.bounceInfo.category,
            severity: parsed.bounceInfo.severity,
            smtpCode: parsed.bounceInfo.smtpCode,
            enhancedStatus: parsed.bounceInfo.enhancedStatus,
          }
        : null,
    }, 201);
  }

  if (pathname === '/api/2fa/share' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const parsed = parseTotpInput(body.secret || '', body.label || '');
    if (!parsed.valid) {
      return errorJson(parsed.error, 400, 'INVALID_TOTP_SECRET');
    }

    const share = await createTotpShare(env.DB, {
      label: parsed.label || body.label || 'Akun 2FA',
      secretBase32: parsed.secret,
      digits: parsed.digits,
      period: parsed.period,
      algorithm: parsed.algorithm,
      expiresInHours: Number(body.expiresInHours || 24),
    });

    return json({ ok: true, share }, 201);
  }

  const totpShareMatch = pathname.match(/^\/api\/2fa\/share\/([a-z0-9_-]{6,40})$/i);
  if (totpShareMatch) {
    const shareId = totpShareMatch[1];
    if (method === 'GET') {
      const share = await getTotpShare(env.DB, shareId);
      if (!share) {
        return errorJson('Tautan kode 2FA tidak ditemukan atau sudah kedaluwarsa.', 404, 'SHARE_NOT_FOUND');
      }
      const generated = await generateTotpCode(share.secretBase32, {
        period: share.period,
        digits: share.digits,
        algorithm: share.algorithm,
      });
      return json({
        ok: true,
        share: {
          id: share.id,
          label: share.label,
          code: generated.code,
          digits: share.digits,
          expiresAt: share.expiresAt,
        },
      });
    }

    if (method === 'DELETE') {
      const isAdmin = await isAdminRequest(request, env);
      const revokeKey = searchParams.get('revokeKey') || '';
      const deleted = await deleteTotpShare(env.DB, shareId, revokeKey, { isAdmin });
      if (deleted === null) {
        return errorJson('Kunci pencabutan tidak cocok.', 403, 'FORBIDDEN');
      }
      if (!deleted) {
        return errorJson('Tautan kode 2FA tidak ditemukan.', 404, 'SHARE_NOT_FOUND');
      }
      return json({ ok: true, revoked: true });
    }
  }

  /* ========================================================================
     PUBLIC USER AUTH & CROSS-DEVICE 2FA VAULT API (/api/user/*)
     ======================================================================== */
  if (pathname === '/api/user/register' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const username = normalizePublicUsername(body.username || body.email || '');
    if (!username) {
      return errorJson(
        'Username atau email minimal 3 karakter dan hanya boleh huruf, angka, titik, garis bawah, tanda hubung, atau @.',
        400,
        'INVALID_USERNAME'
      );
    }

    const password = String(body.password || '');
    if (password.length < 6) {
      return errorJson('Password minimal 6 karakter.', 400, 'WEAK_PASSWORD');
    }
    if (password.length > 128) {
      return errorJson('Password terlalu panjang (maksimal 128 karakter).', 400, 'INVALID_PASSWORD');
    }

    const displayName = String(body.displayName || '').trim().slice(0, 60);
    const passwordHash = await hashPassword(password);
    const created = await createPublicUser(env.DB, { username, displayName, passwordHash });
    if (!created.created) {
      return errorJson(
        'Username atau email sudah terdaftar. Silakan masuk menggunakan akun tersebut.',
        409,
        'USERNAME_TAKEN'
      );
    }

    const [session, subscription] = await Promise.all([
      createUserToken(created.user, env),
      getUserSubscriptionSummary(env.DB, created.user),
    ]);
    return json(
      {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        user: created.user,
        keysCount: 0,
        subscription,
      },
      201,
      { 'Set-Cookie': buildUserCookieHeader(session.token, request) }
    );
  }

  if (pathname === '/api/user/login' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const username = normalizePublicUsername(body.username || body.email || '');
    const password = String(body.password || '');
    if (!username || !password) {
      return errorJson('Masukkan username/email dan password.', 400, 'MISSING_CREDENTIALS');
    }

    const userRow = await getPublicUserByUsername(env.DB, username);
    if (!userRow) {
      return errorJson('Username/email atau password tidak cocok.', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(password, userRow.passwordHash);
    if (!valid) {
      return errorJson('Username/email atau password tidak cocok.', 401, 'INVALID_CREDENTIALS');
    }

    await touchPublicUserLogin(env.DB, userRow.id);
    const { passwordHash: _ignored, ...safeUser } = userRow;
    const [session, keysCount, subscription] = await Promise.all([
      createUserToken(safeUser, env),
      countUserTotpKeys(env.DB, userRow.id),
      getUserSubscriptionSummary(env.DB, safeUser),
    ]);

    return json(
      {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        user: safeUser,
        keysCount,
        subscription,
      },
      200,
      { 'Set-Cookie': buildUserCookieHeader(session.token, request) }
    );
  }

  if (pathname === '/api/user/logout' && method === 'POST') {
    return json(
      { ok: true },
      200,
      { 'Set-Cookie': buildUserCookieHeader('', request, 0) }
    );
  }

  if (pathname === '/api/user/session' && method === 'GET') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const [keysCount, subscription] = await Promise.all([
      countUserTotpKeys(env.DB, auth.user.id),
      getUserSubscriptionSummary(env.DB, auth.user),
    ]);
    return json({ ok: true, user: auth.user, keysCount, subscription });
  }

  if (pathname === '/api/user/2fa' && method === 'GET') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const keys = await listDecryptedUserTotpKeys(env.DB, auth.user.id, env);
    return json({ ok: true, keys });
  }

  if (pathname === '/api/user/2fa' && method === 'POST') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;

    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const parsed = parseTotpInput(body.secret || '', body.label || '');
    if (!parsed.valid) {
      return errorJson(parsed.error, 400, 'INVALID_TOTP_SECRET');
    }

    const [secretEnc, secretFingerprint] = await Promise.all([
      encryptVaultSecret(parsed.secret, env),
      computeSecretFingerprint(auth.user.id, parsed.secret),
    ]);

    const saved = await upsertUserTotpKey(env.DB, {
      userId: auth.user.id,
      label: parsed.label || body.label || 'Akun 2FA',
      secretEnc,
      secretFingerprint,
      digits: parsed.digits,
      period: parsed.period,
      algorithm: parsed.algorithm,
      createdAt: body.createdAt || null,
    });

    const keys = await listDecryptedUserTotpKeys(env.DB, auth.user.id, env);
    return json(
      {
        ok: true,
        key: { ...saved, secret: parsed.secret, scope: 'cloud' },
        keys,
      },
      saved.created ? 201 : 200
    );
  }

  if (pathname === '/api/user/2fa/import' && method === 'POST') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;

    const body = await readJsonBody(request);
    if (!body || !Array.isArray(body.items)) {
      return errorJson('Daftar kunci 2FA tidak valid.', 400, 'INVALID_ITEMS');
    }

    const items = body.items.slice(0, 100);
    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const item of items) {
      const parsed = parseTotpInput(item?.secret || '', item?.label || '');
      if (!parsed.valid) {
        skippedCount += 1;
        continue;
      }
      const [secretEnc, secretFingerprint] = await Promise.all([
        encryptVaultSecret(parsed.secret, env),
        computeSecretFingerprint(auth.user.id, parsed.secret),
      ]);
      const res = await upsertUserTotpKey(env.DB, {
        userId: auth.user.id,
        label: parsed.label || item?.label || 'Akun 2FA',
        secretEnc,
        secretFingerprint,
        digits: Number(item?.digits) === 8 ? 8 : parsed.digits,
        period: Number(item?.period) >= 10 && Number(item?.period) <= 120 ? Number(item.period) : parsed.period,
        algorithm: ['SHA-1', 'SHA-256', 'SHA-512'].includes(item?.algorithm) ? item.algorithm : parsed.algorithm,
        createdAt: item?.createdAt || null,
      });
      if (res.created) importedCount += 1;
      else updatedCount += 1;
    }

    const keys = await listDecryptedUserTotpKeys(env.DB, auth.user.id, env);
    return json({
      ok: true,
      importedCount,
      updatedCount,
      skippedCount,
      keys,
    });
  }

  const userTotpMatch = pathname.match(/^\/api\/user\/2fa\/([a-z0-9_-]{6,64})$/i);
  if (userTotpMatch) {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const keyId = userTotpMatch[1];

    if (method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body || !String(body.label || '').trim()) {
        return errorJson('Label kunci 2FA tidak boleh kosong.', 400, 'INVALID_LABEL');
      }
      const updated = await updateUserTotpKeyLabel(env.DB, auth.user.id, keyId, body.label);
      if (!updated) return errorJson('Kunci 2FA tidak ditemukan.', 404, 'NOT_FOUND');
      const keys = await listDecryptedUserTotpKeys(env.DB, auth.user.id, env);
      return json({ ok: true, keys });
    }

    if (method === 'DELETE') {
      const deleted = await deleteUserTotpKey(env.DB, auth.user.id, keyId);
      if (!deleted) return errorJson('Kunci 2FA tidak ditemukan.', 404, 'NOT_FOUND');
      const keys = await listDecryptedUserTotpKeys(env.DB, auth.user.id, env);
      return json({ ok: true, deleted: true, keys });
    }
  }

  if (pathname === '/api/user/mailboxes' && method === 'GET') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const [mailboxes, subscription] = await Promise.all([
      listUserMailboxes(env.DB, auth.user.id),
      getUserSubscriptionSummary(env.DB, auth.user),
    ]);
    return json({ ok: true, mailboxes, subscription });
  }

  if (pathname === '/api/user/mailboxes' && method === 'POST') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const res = await createUserMailbox(env.DB, auth.user, {
      username: body.username || body.address || '',
      domain: body.domain || '',
      label: body.label || '',
    });
    if (!res.ok) {
      return errorJson(res.error, res.status || 400, res.code || 'CREATE_MAILBOX_ERROR');
    }
    return json(
      {
        ok: true,
        address: res.address,
        mailboxes: res.mailboxes,
        subscription: res.subscription,
      },
      201
    );
  }

  const userMailboxMatch = pathname.match(/^\/api\/user\/mailboxes\/(\d+)$/);
  if (userMailboxMatch && method === 'DELETE') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const deleted = await deleteUserMailbox(env.DB, auth.user.id, Number(userMailboxMatch[1]));
    if (!deleted) return errorJson('Alamat email tidak ditemukan pada akun Anda.', 404, 'NOT_FOUND');
    const [mailboxes, subscription] = await Promise.all([
      listUserMailboxes(env.DB, auth.user.id),
      getUserSubscriptionSummary(env.DB, auth.user),
    ]);
    return json({ ok: true, deletedAddress: deleted.address, mailboxes, subscription });
  }

  if (pathname === '/api/user/orders' && method === 'GET') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const [orders, qrisConfig, subscription] = await Promise.all([
      listUserSubscriptionOrders(env.DB, auth.user.id),
      getSubscriptionQrisConfig(env.DB),
      getUserSubscriptionSummary(env.DB, auth.user),
    ]);
    return json({ ok: true, orders, qrisConfig, subscription });
  }

  if (pathname === '/api/user/orders' && method === 'POST') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const body = await readJsonBody(request);
    if (!body) return errorJson('Body JSON tidak valid.', 400);

    const res = await createSubscriptionOrder(env.DB, auth.user, {
      planCode: body.planCode || body.plan || '',
      customDomain: body.customDomain || '',
      customDomainMode: body.customDomainMode || 'buy_and_setup',
      whatsapp: body.whatsapp || '',
      notes: body.notes || '',
    });
    if (!res.ok) {
      return errorJson(res.error, res.status || 400, res.code || 'ORDER_ERROR');
    }
    const [orders, qrisConfig] = await Promise.all([
      listUserSubscriptionOrders(env.DB, auth.user.id),
      getSubscriptionQrisConfig(env.DB),
    ]);
    return json({ ok: true, order: res.order, orders, qrisConfig }, 201);
  }

  const userOrderActionMatch = pathname.match(/^\/api\/user\/orders\/([a-z0-9_-]{6,64})\/(confirm|cancel)$/i);
  if (userOrderActionMatch && method === 'POST') {
    const auth = await requirePublicUser(request, env);
    if (!auth.ok) return auth.response;
    const [, orderId, action] = userOrderActionMatch;
    const body = (await readJsonBody(request)) || {};
    const res =
      action === 'confirm'
        ? await confirmUserSubscriptionOrder(env.DB, auth.user.id, orderId, {
            paymentNote: body.paymentNote || '',
            whatsapp: body.whatsapp || '',
          })
        : await cancelUserSubscriptionOrder(env.DB, auth.user.id, orderId);
    if (!res.ok) {
      return errorJson(res.error, res.status || 400, 'ORDER_ACTION_ERROR');
    }
    const orders = await listUserSubscriptionOrders(env.DB, auth.user.id);
    return json({ ok: true, order: res.order || null, orders });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !body.pin) {
      return errorJson('PIN Admin wajib diisi.', 400, 'PIN_REQUIRED');
    }

    const { valid, isDefaultPin } = await verifyAdminPin(body.pin, env);
    if (!valid) {
      return errorJson('PIN Admin salah. Periksa kembali PIN Anda.', 401, 'INVALID_PIN');
    }

    const { token, expiresAt } = await createAdminToken(env);
    return json({
      ok: true,
      token,
      expiresAt,
      isDefaultPin,
    });
  }

  if (pathname.startsWith('/api/admin/')) {
    const authorized = await isAdminRequest(request, env);
    if (!authorized) {
      return errorJson('Sesi Admin tidak valid atau kedaluwarsa. Silakan login kembali.', 401, 'UNAUTHORIZED');
    }

    if (pathname === '/api/admin/session' && method === 'GET') {
      const { isDefaultPin } = getAdminConfig(env);
      return json({ ok: true, authenticated: true, isDefaultPin });
    }

    if (pathname === '/api/admin/stats' && method === 'GET') {
      const [stats, settings, outboundRaw] = await Promise.all([
        getAdminStats(env.DB),
        getSettings(env.DB),
        getOutboundSettings(env.DB, env),
      ]);
      const availability = resolveEffectiveProvider(outboundRaw, env);
      const outbound = serializeOutboundPublicConfig(outboundRaw, availability);
      return json({ ok: true, stats, settings, outbound });
    }

    if (pathname === '/api/admin/messages' && method === 'GET') {
      const domain = searchParams.get('domain') || 'all';
      const type = searchParams.get('type') || 'all';
      const q = searchParams.get('q') || '';
      const limit = Number(searchParams.get('limit') || 50);
      const offset = Number(searchParams.get('offset') || 0);
      const data = await listAdminMessages(env.DB, { domain, type, q, limit, offset });
      return json({ ok: true, ...data });
    }

    const adminMsgMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/);
    if (adminMsgMatch && method === 'DELETE') {
      const emailId = decodeURIComponent(adminMsgMatch[1]);
      const deleted = await deleteEmail(env.DB, emailId, null);
      if (!deleted) return errorJson('Pesan tidak ditemukan.', 404, 'NOT_FOUND');
      return json({ ok: true, deleted: true });
    }

    if (pathname === '/api/admin/purge' && method === 'POST') {
      const body = (await readJsonBody(request)) || {};
      const olderThanHours =
        body.olderThanHours !== undefined && body.olderThanHours !== null && body.olderThanHours !== ''
          ? Number(body.olderThanHours)
          : null;
      const purged = await purgeExpiredEmails(env.DB, olderThanHours);
      return json({ ok: true, purged });
    }

    if (pathname === '/api/admin/mailboxes' && method === 'GET') {
      const domain = searchParams.get('domain') || 'all';
      const q = searchParams.get('q') || '';
      const mailboxes = await listAdminMailboxes(env.DB, { domain, q });
      return json({ ok: true, mailboxes });
    }

    if (pathname === '/api/admin/mailboxes' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Data alamat email tidak valid.', 400);

      let rawList = [];
      if (Array.isArray(body.addresses)) {
        rawList = body.addresses;
      } else if (typeof body.addresses === 'string') {
        rawList = body.addresses.split(/[\n,;]+/);
      } else if (typeof body.address === 'string') {
        rawList = [body.address];
      } else if (typeof body.localPart === 'string' && typeof body.domain === 'string') {
        rawList = [`${body.localPart.trim()}@${body.domain.trim()}`];
      }

      rawList = rawList.map((s) => String(s || '').trim()).filter(Boolean);
      if (rawList.length === 0) {
        return errorJson('Masukkan minimal satu username atau alamat email.', 400, 'EMPTY_ADDRESS');
      }

      const result = await createMailboxes(env.DB, rawList, {
        defaultDomain: body.defaultDomain || body.domain || '',
        label: body.label || '',
        status: body.status || 'active',
      });

      const mailboxes = await listAdminMailboxes(env.DB);
      return json({ ok: true, ...result, mailboxes }, result.added.length > 0 ? 201 : 200);
    }

    const adminMailboxMatch = pathname.match(/^\/api\/admin\/mailboxes\/(\d+)$/);
    if (adminMailboxMatch) {
      const mailboxId = Number(adminMailboxMatch[1]);
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body) return errorJson('Body JSON tidak valid.', 400);
        const updated = await updateMailbox(env.DB, mailboxId, body);
        if (!updated) return errorJson('Alamat email tidak ditemukan.', 404, 'NOT_FOUND');
        const mailboxes = await listAdminMailboxes(env.DB);
        return json({ ok: true, mailboxes });
      }
      if (method === 'DELETE') {
        const purgeMessages = searchParams.get('purge') === 'true';
        const deleted = await deleteMailbox(env.DB, mailboxId, { purgeMessages });
        if (!deleted) return errorJson('Alamat email tidak ditemukan.', 404, 'NOT_FOUND');
        const mailboxes = await listAdminMailboxes(env.DB);
        return json({ ok: true, deletedAddress: deleted.address, mailboxes });
      }
    }

    if (pathname === '/api/admin/domains' && method === 'GET') {
      const domains = await listAdminDomains(env.DB);
      return json({ ok: true, domains });
    }

    if (pathname === '/api/admin/domains' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Data domain tidak valid.', 400);

      let rawList = [];
      if (Array.isArray(body.domains)) {
        rawList = body.domains;
      } else if (typeof body.domains === 'string') {
        rawList = body.domains.split(/[\n,;]+/);
      } else if (typeof body.domain === 'string') {
        rawList = [body.domain];
      }

      if (rawList.length === 0) {
        return errorJson('Masukkan minimal satu nama domain.', 400, 'EMPTY_DOMAIN');
      }

      const result = await addDomains(env.DB, rawList, {
        status: body.status || 'active',
        tier: body.tier || 'premium',
        notes: body.notes || '',
      });

      const domains = await listAdminDomains(env.DB);
      return json({ ok: true, ...result, domains }, result.added.length > 0 ? 201 : 200);
    }

    const adminDomainMatch = pathname.match(/^\/api\/admin\/domains\/(\d+)$/);
    if (adminDomainMatch) {
      const domainId = Number(adminDomainMatch[1]);
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body) return errorJson('Body JSON tidak valid.', 400);
        const updated = await updateDomain(env.DB, domainId, body);
        if (!updated) return errorJson('Domain tidak ditemukan.', 404, 'NOT_FOUND');
        const domains = await listAdminDomains(env.DB);
        return json({ ok: true, domains });
      }
      if (method === 'DELETE') {
        const deleted = await deleteDomain(env.DB, domainId);
        if (!deleted) return errorJson('Domain tidak ditemukan.', 404, 'NOT_FOUND');
        const domains = await listAdminDomains(env.DB);
        return json({ ok: true, deletedDomain: deleted.domain, domains });
      }
    }

    if (pathname === '/api/admin/settings' && method === 'GET') {
      const settings = await getSettings(env.DB);
      return json({ ok: true, settings });
    }

    if (pathname === '/api/admin/settings' && method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Body JSON tidak valid.', 400);
      const settings = await updateSettings(env.DB, body);
      return json({ ok: true, settings });
    }

    if (pathname === '/api/admin/outbound-config' && method === 'GET') {
      const outboundRaw = await getOutboundSettings(env.DB, env);
      const availability = resolveEffectiveProvider(outboundRaw, env);
      return json({ ok: true, config: serializeOutboundPublicConfig(outboundRaw, availability) });
    }

    if (pathname === '/api/admin/outbound-config' && method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Body JSON tidak valid.', 400);
      await updateOutboundSettings(env.DB, body);
      const outboundRaw = await getOutboundSettings(env.DB, env);
      const availability = resolveEffectiveProvider(outboundRaw, env);
      return json({ ok: true, config: serializeOutboundPublicConfig(outboundRaw, availability) });
    }

    if (pathname === '/api/admin/send' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Body JSON tidak valid.', 400);

      const fromNorm = normalizeEmailAddress(body.fromAddress || body.from || '');
      if (!fromNorm) {
        return errorJson('Alamat pengirim (From) tidak valid. Gunakan format username@domain.', 400, 'INVALID_FROM');
      }

      const domainRow = await getDomainByName(env.DB, fromNorm.domain);
      if (!domainRow || domainRow.status === 'disabled') {
        return errorJson(
          `Domain pengirim @${fromNorm.domain} belum terdaftar atau sedang nonaktif di AMC Mail.`,
          400,
          'DOMAIN_NOT_ALLOWED'
        );
      }

      if (body.registerMailbox === true) {
        await createMailboxes(env.DB, [fromNorm.address], {
          defaultDomain: fromNorm.domain,
          label: 'Didaftarkan otomatis saat kirim email',
          status: 'active',
        });
      }

      const outboundRaw = await getOutboundSettings(env.DB, env);
      const result = await sendOutboundEmail({
        env,
        outboundConfig: outboundRaw,
        requestPayload: {
          fromAddress: fromNorm.address,
          fromName: body.fromName,
          to: body.to,
          cc: body.cc,
          bcc: body.bcc,
          replyTo: body.replyTo,
          subject: body.subject,
          textBody: body.textBody,
          htmlBody: body.htmlBody,
          inReplyTo: body.inReplyTo,
          references: body.references,
          attachments: body.attachments,
          provider: body.provider,
        },
      });

      if (!result.payload) {
        return errorJson(result.error || 'Data pengiriman email tidak valid.', result.status || 400, result.code || 'VALIDATION_ERROR');
      }

      const p = result.payload;
      const savedRecord = await saveSentEmail(env.DB, {
        fromAddress: p.fromAddress,
        fromName: p.fromName,
        fromDomain: p.fromDomain,
        to: p.to,
        cc: p.cc,
        bcc: p.bcc,
        replyTo: p.replyTo,
        subject: p.subject,
        snippet: makeSentSnippet(p.textBody, p.htmlBody),
        textBody: p.textBody,
        htmlBody: p.htmlBody,
        attachments: p.attachments,
        provider: result.provider || 'cloudflare',
        providerMessageId: result.messageId || '',
        status: result.ok ? 'sent' : 'failed',
        errorMessage: result.ok ? '' : result.error || 'Gagal mengirim email',
        inReplyTo: p.inReplyTo || '',
      });

      if (!result.ok) {
        return json(
          {
            ok: false,
            error: result.error,
            code: result.code || 'SEND_FAILED',
            provider: result.provider,
            hint: result.hint || null,
            sent: savedRecord,
          },
          result.status || 502
        );
      }

      return json(
        {
          ok: true,
          provider: result.provider,
          messageId: result.messageId || '',
          sent: savedRecord,
        },
        201
      );
    }

    if (pathname === '/api/admin/sent' && method === 'GET') {
      const domain = searchParams.get('domain') || 'all';
      const status = searchParams.get('status') || 'all';
      const q = searchParams.get('q') || '';
      const limit = Number(searchParams.get('limit') || 50);
      const offset = Number(searchParams.get('offset') || 0);
      const data = await listSentEmails(env.DB, { domain, status, q, limit, offset });
      return json({ ok: true, ...data });
    }

    const adminSentMatch = pathname.match(/^\/api\/admin\/sent\/([^/]+)$/);
    if (adminSentMatch) {
      const sentId = decodeURIComponent(adminSentMatch[1]);
      if (method === 'GET') {
        const email = await getSentEmailDetail(env.DB, sentId);
        if (!email) return errorJson('Riwayat email terkirim tidak ditemukan.', 404, 'NOT_FOUND');
        return json({ ok: true, email });
      }
      if (method === 'DELETE') {
        const deleted = await deleteSentEmail(env.DB, sentId);
        if (!deleted) return errorJson('Riwayat email terkirim tidak ditemukan.', 404, 'NOT_FOUND');
        return json({ ok: true, deleted: true });
      }
    }
    if (pathname === '/api/admin/subscriptions' && method === 'GET') {
      const overview = await listAdminSubscriptionOverview(env.DB);
      return json({ ok: true, ...overview });
    }

    const adminOrderActionMatch = pathname.match(/^\/api\/admin\/orders\/([a-z0-9_-]{6,64})\/(approve|reject)$/i);
    if (adminOrderActionMatch && method === 'POST') {
      const [, orderId, action] = adminOrderActionMatch;
      const body = (await readJsonBody(request)) || {};
      const res =
        action === 'approve'
          ? await approveSubscriptionOrder(env.DB, orderId, {
              customDomain: body.customDomain || '',
              adminNote: body.adminNote || '',
            })
          : await rejectSubscriptionOrder(env.DB, orderId, {
              adminNote: body.adminNote || '',
            });
      if (!res.ok) return errorJson(res.error, res.status || 400, 'ADMIN_ORDER_ERROR');
      const overview = await listAdminSubscriptionOverview(env.DB);
      return json({ ok: true, order: res.order, assignedDomain: res.assignedDomain || null, ...overview });
    }

    const adminUserPlanMatch = pathname.match(/^\/api\/admin\/users\/([a-z0-9_-]{6,64})\/plan$/i);
    if (adminUserPlanMatch && method === 'PATCH') {
      const userId = adminUserPlanMatch[1];
      const body = await readJsonBody(request);
      if (!body) return errorJson('Body JSON tidak valid.', 400);
      const res = await adminSetUserPlan(env.DB, userId, {
        plan: body.plan || 'free',
        durationDays: Number(body.durationDays || 30),
        customDomain: body.customDomain || '',
      });
      if (!res.ok) return errorJson(res.error, res.status || 400, 'ADMIN_USER_PLAN_ERROR');
      const overview = await listAdminSubscriptionOverview(env.DB);
      return json({ ok: true, user: res.user, assignedDomain: res.assignedDomain || null, ...overview });
    }

    if (pathname === '/api/admin/qris-config' && method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return errorJson('Body JSON tidak valid.', 400);
      const qrisConfig = await updateSubscriptionQrisConfig(env.DB, {
        premiumQrisUrl: body.premiumQrisUrl,
        premiumQrisIsExact: body.premiumQrisIsExact,
        ultraQrisUrl: body.ultraQrisUrl,
        ultraQrisIsExact: body.ultraQrisIsExact,
        waCs: body.waCs,
      });
      return json({ ok: true, qrisConfig });
    }
  }

  return errorJson('Endpoint API tidak ditemukan.', 404, 'NOT_FOUND');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      if (env.ASSETS) {
        const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
        if (cleanPath === '/checkout' || cleanPath === '/order') {
          const checkoutUrl = new URL('/checkout.html', url.origin);
          return await env.ASSETS.fetch(new Request(checkoutUrl.toString(), request));
        }
        if (cleanPath === '/2fa' || cleanPath === '/langganan' || cleanPath === '/pricing') {
          const indexUrl = new URL('/index.html', url.origin);
          return await env.ASSETS.fetch(new Request(indexUrl.toString(), request));
        }
        return await env.ASSETS.fetch(request);
      }
      return new Response('Static assets binding not configured', { status: 404 });
    } catch (err) {
      console.error('[AMC Mail fetch error]', err);
      if (url.pathname.startsWith('/api/')) {
        return errorJson(`Terjadi kesalahan server: ${err?.message || 'Unknown error'}`, 500, 'INTERNAL_ERROR');
      }
      return new Response('Internal Server Error', { status: 500 });
    }
  },

  // Cloudflare Email Routing catch-all handler; accepts null-sender (<>) bounce reports.
  async email(message, env, ctx) {
    try {
      const rawBuffer = await new Response(message.raw).arrayBuffer();
      const parsed = await parseIncomingEmail({
        raw: rawBuffer,
        envelopeFrom: message.from || '',
        envelopeTo: message.to || '',
      });

      const result = await saveIncomingEmail(env.DB, parsed);
      if (!result.saved && typeof message.setReject === 'function') {
        if (result.reason === 'domain_disabled') {
          message.setReject(`550 5.7.1 Domain ${parsed.domain} is currently disabled`);
        } else if (result.reason === 'domain_not_registered') {
          message.setReject(`550 5.1.1 Domain ${parsed.domain} is not configured on AMC Mail`);
        }
      }
    } catch (err) {
      console.error('[AMC Mail email() handler error]', err);
    }
  },

  async scheduled(event, env, ctx) {
    const purged = await purgeExpiredEmails(env.DB);
    console.log(`[AMC Mail cron] Purged ${purged} expired emails`);
    try {
      const purgedBuckets = await purgeTransactionalRateLimits(env.DB);
      console.log(`[AMC Mail cron] Purged ${purgedBuckets} transactional rate-limit buckets`);
    } catch (err) {
      console.error('[AMC Mail cron] Transactional rate-limit purge failed', err);
    }
  },
};
