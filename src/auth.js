const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Hash both inputs before XOR comparison so length differences do not leak timing.
export async function constantTimeEqual(a, b) {
  const hashA = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(String(a))));
  const hashB = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(String(b))));
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

export function getAdminConfig(env) {
  const pin = (env?.ADMIN_PIN || '').trim();
  const isDefaultPin = !pin;
  const secret = (env?.AUTH_SECRET || '').trim() || (pin ? `amc-fallback-hmac:${pin}` : '');
  return { pin, secret, isDefaultPin };
}

async function getHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function verifyAdminPin(candidatePin, env) {
  const { pin, isDefaultPin } = getAdminConfig(env);
  if (!pin) return { valid: false, isDefaultPin: true };
  const valid = await constantTimeEqual(String(candidatePin || '').trim(), pin);
  return { valid, isDefaultPin };
}

export async function createAdminToken(env) {
  const { secret } = getAdminConfig(env);
  if (!secret) throw new Error('ADMIN_PIN atau AUTH_SECRET belum dikonfigurasi.');
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const payload = {
    role: 'admin',
    iat: now,
    exp: expiresAt,
    nonce: crypto.randomUUID(),
  };
  const payloadB64 = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export async function verifyAdminToken(token, env) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  try {
    const { secret } = getAdminConfig(env);
    if (!secret) return false;
    const key = await getHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, textEncoder.encode(payloadB64));
    if (!validSig) return false;

    const payload = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64)));
    if (payload.role !== 'admin') return false;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(request) {
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)amc_admin_token=([^;]+)/);
  if (match) {
    return decodeURIComponent(match[1]);
  }
  return '';
}

export async function isAdminRequest(request, env) {
  const token = extractBearerToken(request);
  return verifyAdminToken(token, env);
}

/* ==========================================================================
   Public User Accounts (Cross-Device 2FA Sync) + AES-256-GCM Vault Helpers
   ========================================================================== */
const USER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(String(password || '')),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 100000) return false;
  try {
    const salt = fromBase64Url(parts[2]);
    const expectedB64 = parts[3];
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      textEncoder.encode(String(password || '')),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    const actualB64 = toBase64Url(new Uint8Array(derived));
    return constantTimeEqual(actualB64, expectedB64);
  } catch {
    return false;
  }
}

export async function createUserToken(user, env) {
  const { secret } = getAdminConfig(env);
  if (!secret) throw new Error('AUTH_SECRET belum dikonfigurasi.');
  const now = Date.now();
  const expiresAt = now + USER_TOKEN_TTL_MS;
  const payload = {
    role: 'user',
    uid: String(user.id),
    username: String(user.username),
    iat: now,
    exp: expiresAt,
    nonce: crypto.randomUUID(),
  };
  const payloadB64 = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await getHmacKey(`amc-public-user:${secret}`);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export async function verifyUserToken(token, env) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const { secret } = getAdminConfig(env);
    if (!secret) return null;
    const key = await getHmacKey(`amc-public-user:${secret}`);
    const sigBytes = fromBase64Url(sigB64);
    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, textEncoder.encode(payloadB64));
    if (!validSig) return null;

    const payload = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64)));
    if (payload.role !== 'user' || !payload.uid || !payload.username) return null;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    return {
      userId: String(payload.uid),
      username: String(payload.username),
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function extractUserToken(request) {
  const customHeader = (request.headers.get('X-User-Token') || '').trim();
  if (customHeader) return customHeader;

  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)amc_user_token=([^;]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

export async function getUserSessionFromRequest(request, env) {
  const token = extractUserToken(request);
  return verifyUserToken(token, env);
}

export function buildUserCookieHeader(token, request, maxAgeSeconds = 30 * 24 * 60 * 60) {
  const isHttps = (() => {
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      return false;
    }
  })();
  const parts = [
    `amc_user_token=${encodeURIComponent(token || '')}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function getVaultAesKeyForSecret(secret) {
  if (!secret) throw new Error('AUTH_SECRET belum dikonfigurasi.');
  const keyBytes = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`amc-2fa-vault-v1:${secret}`)
  );
  return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function getVaultAesKey(env) {
  const { secret } = getAdminConfig(env);
  return getVaultAesKeyForSecret(secret);
}

export async function encryptVaultSecret(plaintext, env) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const aesKey = await getVaultAesKey(env);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    textEncoder.encode(String(plaintext || ''))
  );
  return `enc1:${toBase64Url(iv)}:${toBase64Url(new Uint8Array(cipher))}`;
}

export async function decryptVaultSecret(stored, env) {
  const raw = String(stored || '');
  if (!raw.startsWith('enc1:')) return raw;
  const parts = raw.split(':');
  if (parts.length !== 3) throw new Error('Format enkripsi kunci 2FA tidak valid.');
  const iv = fromBase64Url(parts[1]);
  const cipherBytes = fromBase64Url(parts[2]);
  const aesKey = await getVaultAesKey(env);
  try {
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipherBytes);
    return textDecoder.decode(plainBuf);
  } catch (err) {
    const legacySecret = (env?.LEGACY_VAULT_SECRET || '').trim();
    if (!legacySecret) throw err;
    const legacyKey = await getVaultAesKeyForSecret(legacySecret);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, legacyKey, cipherBytes);
    return textDecoder.decode(plainBuf);
  }
}

export async function computeSecretFingerprint(userId, cleanSecret) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`${String(userId)}:${String(cleanSecret || '').toUpperCase()}`)
  );
  return toBase64Url(new Uint8Array(digest));
}

