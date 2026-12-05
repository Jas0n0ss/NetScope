/** Encoding, JWT, timestamp and hashing helpers. Everything runs locally. */

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/* ------------------------------- Base64 -------------------------------- */

function bytesToBinary(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return binary;
}

export function base64Encode(text: string, urlSafe = false): string {
  const value = btoa(bytesToBinary(encoder.encode(text)));
  return urlSafe ? value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : value;
}

export function base64ToBytes(input: string): Uint8Array {
  let value = input.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Not valid Base64.');
  value += '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64Decode(input: string): string {
  const bytes = base64ToBytes(input);
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error('Decoded bytes are not UTF-8 text; showing hex instead: ' + toHex(bytes));
  }
}

/* --------------------------------- URL --------------------------------- */

export const urlEncode = (text: string): string => encodeURIComponent(text);

export function urlDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    throw new Error('Malformed percent-encoding.');
  }
}

/* --------------------------------- Hex --------------------------------- */

export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export const textToHex = (text: string): string => toHex(encoder.encode(text));

export function hexToText(hex: string): string {
  const clean = hex.replace(/^0x/i, '').replace(/[\s:-]/g, '');
  if (!/^([0-9a-f]{2})*$/i.test(clean)) throw new Error('Hex must be pairs of 0-9 / a-f.');
  const bytes = Uint8Array.from(clean.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error('Bytes are not valid UTF-8 text.');
  }
}

/* ------------------------------ HTML entities ------------------------------ */

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const htmlEscape = (text: string): string => text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

export function htmlUnescape(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[lower] ?? _;
  });
}

/* --------------------------------- JWT --------------------------------- */

export type DecodedJwt = {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
  claims: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }[];
};

const TIME_CLAIMS = ['exp', 'nbf', 'iat', 'auth_time'];

export function decodeJwt(token: string, now = Date.now()): DecodedJwt {
  const parts = token.trim().replace(/^Bearer\s+/i, '').split('.');
  if (parts.length < 2 || parts.length > 3) throw new Error('A JWT has three dot-separated parts.');
  const parse = (part: string, name: string) => {
    try {
      return JSON.parse(decoder.decode(base64ToBytes(part))) as Record<string, unknown>;
    } catch {
      throw new Error(`The ${name} is not Base64url-encoded JSON.`);
    }
  };
  const header = parse(parts[0], 'header');
  const payload = parse(parts[1], 'payload');
  const claims: DecodedJwt['claims'] = [];
  for (const key of TIME_CLAIMS) {
    const value = payload[key];
    if (typeof value !== 'number') continue;
    const date = new Date(value * 1000);
    let tone: 'good' | 'warn' | 'bad' | undefined;
    if (key === 'exp') tone = value * 1000 < now ? 'bad' : 'good';
    if (key === 'nbf') tone = value * 1000 > now ? 'warn' : 'good';
    claims.push({ label: key, value: `${date.toISOString()} (${relativeTime(date, now)})`, tone });
  }
  if (header.alg === 'none') claims.push({ label: 'alg', value: 'none — the token is unsigned', tone: 'bad' });
  return { header, payload, signature: parts[2] ?? '', claims };
}

/** Verify an HS256/384/512 signature with a shared secret (WebCrypto). */
export async function verifyJwtHmac(token: string, secret: string): Promise<boolean> {
  const parts = token.trim().replace(/^Bearer\s+/i, '').split('.');
  if (parts.length !== 3) return false;
  const alg = String(decodeJwt(token).header.alg ?? '');
  const hash = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' }[alg];
  if (!hash) throw new Error(`Only HS256/384/512 can be verified with a secret (token uses ${alg || 'no alg'}).`);
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, base64ToBytes(parts[2]) as Uint8Array<ArrayBuffer>, encoder.encode(`${parts[0]}.${parts[1]}`));
}

/* ------------------------------ Timestamps ------------------------------ */

export function relativeTime(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  const [value, unit] =
    abs < 60 ? [abs, 's'] : abs < 3600 ? [Math.round(abs / 60), 'min'] : abs < 86400 ? [Math.round(abs / 3600), 'h'] : [Math.round(abs / 86400), 'd'];
  return seconds >= 0 ? `in ${value} ${unit}` : `${value} ${unit} ago`;
}

export type ParsedTime = { date: Date; unit: 'seconds' | 'milliseconds' | 'microseconds' | 'date' };

/** Accept Unix seconds / ms / µs or any date string Date can parse. */
export function parseTimestamp(input: string): ParsedTime {
  const value = input.trim();
  if (!value) throw new Error('Enter a Unix timestamp or a date.');
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const number = Number(value);
    const digits = value.replace(/^-/, '').split('.')[0].length;
    if (digits >= 16) return { date: new Date(number / 1000), unit: 'microseconds' };
    if (digits >= 12) return { date: new Date(number), unit: 'milliseconds' };
    return { date: new Date(number * 1000), unit: 'seconds' };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Could not parse that date.');
  return { date, unit: 'date' };
}

export function timestampRows(date: Date, now = Date.now()): { label: string; value: string }[] {
  return [
    { label: 'Unix seconds', value: String(Math.floor(date.getTime() / 1000)) },
    { label: 'Unix milliseconds', value: String(date.getTime()) },
    { label: 'ISO 8601 (UTC)', value: date.toISOString() },
    { label: 'RFC 2822', value: date.toUTCString() },
    { label: 'Local time', value: date.toLocaleString() },
    { label: 'Relative', value: relativeTime(date, now) },
  ];
}

/* -------------------------------- Hashing -------------------------------- */

export type HashAlgorithm = 'MD5' | 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';
export const HASH_ALGORITHMS: HashAlgorithm[] = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];

export async function digest(algorithm: HashAlgorithm, data: Uint8Array): Promise<string> {
  if (algorithm === 'MD5') return md5(data);
  return toHex(new Uint8Array(await crypto.subtle.digest(algorithm, data as Uint8Array<ArrayBuffer>)));
}

export async function hmac(algorithm: Exclude<HashAlgorithm, 'MD5'>, key: string, data: Uint8Array): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: algorithm }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, data as Uint8Array<ArrayBuffer>)));
}

export const utf8 = (text: string): Uint8Array => encoder.encode(text);

/** Compact MD5 (RFC 1321) — WebCrypto does not offer it, and it is still common for checksums. */
export function md5(data: Uint8Array): string {
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const constants = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) >>> 0);
  const length = data.length;
  const padded = new Uint8Array(((length + 8) >> 6) * 64 + 64);
  padded.set(data);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor((length * 8) / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = Array.from({ length: 16 }, (_, index) => view.getUint32(offset + index * 4, true));
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let index = 0; index < 64; index += 1) {
      let f: number;
      let g: number;
      if (index < 16) {
        f = (b & c) | (~b & d);
        g = index;
      } else if (index < 32) {
        f = (d & b) | (~d & c);
        g = (5 * index + 1) % 16;
      } else if (index < 48) {
        f = b ^ c ^ d;
        g = (3 * index + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * index) % 16;
      }
      const shift = shifts[(index >> 4) * 4 + (index % 4)];
      const sum = (a + f + constants[index] + words[g]) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((word, index) => out.setUint32(index * 4, word, true));
  return toHex(new Uint8Array(out.buffer));
}
