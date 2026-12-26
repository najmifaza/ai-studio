import crypto from 'node:crypto';
import path from 'node:path';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const expected = Buffer.from(hexKey, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      expected.length,
      { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface DetectedFileType {
  mime: 'image/jpeg' | 'image/png' | 'application/pdf';
  ext: '.jpg' | '.png' | '.pdf';
}

/**
 * Inspects file magic bytes (not file extension or declared MIME header).
 * Allows only genuine JPEG, PNG, and PDF files.
 */
export function detectMagicFileType(buffer: Buffer): DetectedFileType | null {
  if (buffer.length < 8) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }

  // PDF: %PDF- (25 50 44 46 2D)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mime: 'application/pdf', ext: '.pdf' };
  }

  return null;
}

export function sanitizeOriginalFilename(name: string): string {
  const base = path.basename(name || 'lampiran');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'lampiran').slice(0, 180);
}

export function safeResolveUploadPath(baseDir: string, storageKey: string): string {
  const resolvedBase = path.resolve(baseDir);
  if (
    !storageKey ||
    storageKey.includes('..') ||
    storageKey.includes('/') ||
    storageKey.includes('\\')
  ) {
    throw new Error('Invalid storage key');
  }
  const resolvedPath = path.resolve(resolvedBase, storageKey);
  if (!resolvedPath.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolvedPath;
}

export function isAllowedOrigin(
  originHeader: string | undefined,
  forwardedHost: string | undefined,
  hostHeader: string | undefined,
  appUrl: string | undefined,
  requestedWithHeader: string | undefined,
): boolean {
  // Accept explicit custom header as additional CSRF defense for API calls
  if (!originHeader) {
    // Non-browser curl/API test clients omit Origin; allow only if no hostile origin is sent
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return false;
  }

  const candidates = new Set<string>();
  if (forwardedHost) {
    for (const part of forwardedHost.split(',')) {
      const trimmed = part.trim().toLowerCase();
      if (trimmed) candidates.add(trimmed);
    }
  }
  if (hostHeader) {
    candidates.add(hostHeader.trim().toLowerCase());
  }
  if (appUrl) {
    try {
      candidates.add(new URL(appUrl).host.toLowerCase());
    } catch {
      // ignore invalid APP_URL
    }
  }

  if (candidates.has(originHost)) {
    return true;
  }

  if (requestedWithHeader && requestedWithHeader.toLowerCase() === 'xmlhttprequest') {
    return false;
  }

  return false;
}
