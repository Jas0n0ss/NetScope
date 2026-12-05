import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  base64Encode,
  decodeJwt,
  digest,
  hexToText,
  hmac,
  htmlEscape,
  htmlUnescape,
  parseTimestamp,
  textToHex,
  urlDecode,
  utf8,
  verifyJwtHmac,
} from './encode';

// jwt.io's default HS256 example, signed with "your-256-bit-secret".
const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

describe('base64 / url / hex / html', () => {
  it('round-trips UTF-8 base64, including URL-safe', () => {
    expect(base64Encode('网络 ✓')).toBe('572R57ucIOKckw==');
    expect(base64Decode('572R57ucIOKckw==')).toBe('网络 ✓');
    expect(base64Encode('??>', true)).toBe('Pz8-');
    expect(base64Decode('Pz8-')).toBe('??>');
  });
  it('decodes URLs and hex', () => {
    expect(urlDecode('a%20b+c')).toBe('a b c');
    expect(textToHex('Hi')).toBe('4869');
    expect(hexToText('48 69')).toBe('Hi');
  });
  it('escapes HTML', () => {
    expect(htmlEscape('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    expect(htmlUnescape('&lt;b&gt;&#39;&#x41;')).toBe("<b>'A");
  });
});

describe('JWT', () => {
  it('decodes header, payload and claims', () => {
    const jwt = decodeJwt(JWT);
    expect(jwt.header.alg).toBe('HS256');
    expect(jwt.payload.name).toBe('John Doe');
    expect(jwt.claims.some((claim) => claim.label === 'iat')).toBe(true);
  });
  it('verifies an HMAC signature', async () => {
    expect(await verifyJwtHmac(JWT, 'your-256-bit-secret')).toBe(true);
    expect(await verifyJwtHmac(JWT, 'wrong')).toBe(false);
  });
});

describe('timestamps', () => {
  it('detects units', () => {
    expect(parseTimestamp('1700000000').unit).toBe('seconds');
    expect(parseTimestamp('1700000000000').date.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(parseTimestamp('2024-01-01T00:00:00Z').unit).toBe('date');
  });
});

describe('hashes', () => {
  it('computes MD5, SHA-256 and HMAC', async () => {
    expect(await digest('MD5', utf8(''))).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(await digest('MD5', utf8('The quick brown fox jumps over the lazy dog'))).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(await digest('SHA-256', utf8('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await hmac('SHA-256', 'key', utf8('The quick brown fox jumps over the lazy dog'))).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });
});
