import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

// Encryption key strictly loaded from process.env; ephemeral in-memory fallback avoids hardcoded keys.
const EPHEMERAL_DEV_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const raw = (process.env.SAMS_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  if (raw.length >= 32) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return EPHEMERAL_DEV_KEY;
}

export function isEncryptionKeyConfigured(): boolean {
  const raw = (process.env.SAMS_ENCRYPTION_KEY || '').trim();
  return raw.length >= 32;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function hashWithScrypt(value: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyScryptHash(value: string, expectedHash: string, salt: string): boolean {
  try {
    const { hash } = hashWithScrypt(value, salt);
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function generateRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    const a = crypto.randomBytes(2).toString('hex').toUpperCase();
    const b = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `${a}-${b}`;
  });
}

// RFC 4648 Base32 encode / decode for TOTP secrets
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function generateTotpUri(secret: string, email: string, issuer = 'SAMS'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secretBase32: string, stepOffset = 0, timestampMs = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, code: string, window = 1): boolean {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (let offset = -window; offset <= window; offset++) {
    const candidate = computeTotpCode(secretBase32, offset);
    const a = Buffer.from(clean);
    const b = Buffer.from(candidate);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export function computeDeviceHash(userAgent: string, acceptLang: string): string {
  return crypto
    .createHash('sha256')
    .update(`${userAgent}|${acceptLang}`)
    .digest('hex')
    .slice(0, 32);
}

export function summarizeDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  const os = ua.includes('iphone')
    ? 'iPhone'
    : ua.includes('ipad')
      ? 'iPad'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('mac os')
          ? 'macOS'
          : ua.includes('windows')
            ? 'Windows'
            : ua.includes('linux')
              ? 'Linux'
              : 'Device';
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/')
      ? 'Chrome'
      : ua.includes('safari/')
        ? 'Safari'
        : ua.includes('firefox/')
          ? 'Firefox'
          : 'Browser';
  return `${browser} on ${os}`;
}

export function extractClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export function getOtpProviderStatus() {
  return {
    totp: true,
    whatsapp: Boolean(
      process.env.WHATSAPP_API_URL &&
        process.env.WHATSAPP_API_TOKEN &&
        process.env.WHATSAPP_PHONE_NUMBER_ID,
    ),
    sms: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER,
    ),
    encryptionKeyConfigured: isEncryptionKeyConfigured(),
  };
}

export async function deliverExternalOtp(params: {
  channel: 'whatsapp' | 'sms';
  phoneNumber: string;
  code: string;
  actionLabel: string;
}): Promise<{ status: 'sent' | 'unconfigured_provider' | 'failed'; detail: string }> {
  const providers = getOtpProviderStatus();

  if (params.channel === 'whatsapp') {
    if (!providers.whatsapp) {
      return {
        status: 'unconfigured_provider',
        detail: 'WhatsApp Business API credentials are not configured in server secrets yet.',
      };
    }
    try {
      const apiUrl = process.env.WHATSAPP_API_URL!.replace(/\/$/, '');
      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
      const res = await fetch(`${apiUrl}/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: params.phoneNumber.replace(/[^+\d]/g, ''),
          type: 'text',
          text: {
            body: `SAMS Security Code: ${params.code}. Required to verify: ${params.actionLabel}. Expires in 5 minutes. Do not share this code.`,
          },
        }),
      });
      if (!res.ok) {
        return { status: 'failed', detail: `WhatsApp provider responded with HTTP ${res.status}.` };
      }
      return { status: 'sent', detail: 'OTP dispatched via WhatsApp Business API.' };
    } catch {
      return { status: 'failed', detail: 'Could not reach WhatsApp Business API endpoint.' };
    }
  }

  // SMS via Twilio
  if (!providers.sms) {
    return {
      status: 'unconfigured_provider',
      detail: 'Twilio SMS gateway credentials are not configured in server secrets yet.',
    };
  }
  try {
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN!}`).toString('base64');
    const body = new URLSearchParams({
      To: params.phoneNumber,
      From: process.env.TWILIO_FROM_NUMBER!,
      Body: `SAMS verification code: ${params.code} for ${params.actionLabel}. Expires in 5 min.`,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      return { status: 'failed', detail: `SMS gateway responded with HTTP ${res.status}.` };
    }
    return { status: 'sent', detail: 'OTP dispatched via Twilio SMS.' };
  } catch {
    return { status: 'failed', detail: 'Could not reach SMS gateway endpoint.' };
  }
}

// Iframe-safe OWASP HTTP security headers (no X-Frame-Options so AI Studio preview works cleanly)
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
  res.setHeader('X-XSS-Protection', '0');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

// In-memory sliding-window rate limiter per IP + bucket
const buckets = new Map<string, number[]>();

export function createRateLimiter(opts: { name: string; windowMs: number; max: number }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = extractClientIp(req);
    const key = `${opts.name}:${ip}`;
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const hits = (buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (hits.length >= opts.max) {
      const retrySec = Math.max(1, Math.ceil((hits[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retrySec}s before trying again.`,
      });
      return;
    }
    hits.push(now);
    buckets.set(key, hits);
    // Periodic lightweight cleanup to prevent unbounded growth
    if (buckets.size > 5000) {
      for (const [k, list] of buckets.entries()) {
        if (list.length === 0 || list[list.length - 1] < cutoff) buckets.delete(k);
      }
    }
    next();
  };
}
