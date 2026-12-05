import { describe, expect, it } from 'vitest';
import { parseCustomHeaders } from './http';
import { normalizeOui } from './mac';
import { probeTarget } from './probe';
import { downloadStream, parseBytes } from './speed';

describe('http debugger', () => {
  it('keeps safe custom headers and drops spoofing ones', () => {
    expect(parseCustomHeaders(['Accept-Language: zh-CN', 'Host: evil', 'X-Forwarded-For: 1.2.3.4', 'bad line', 'X-Test:  ok '])).toEqual({
      'accept-language': 'zh-CN',
      'x-test': 'ok',
    });
  });
});

describe('probe targets', () => {
  it('validates TCP and DNS inputs without DNS lookups for literals', async () => {
    expect(await probeTarget('tcp', '1.1.1.1:443')).toBe('1.1.1.1:443');
    await expect(probeTarget('tcp', 'example.com')).rejects.toThrow(/host:port/);
    await expect(probeTarget('ping', '10.0.0.1')).rejects.toThrow();
    expect(await probeTarget('dns', 'https://example.com/path')).toBe('example.com');
  });
});

describe('speed and mac', () => {
  it('bounds byte counts and streams exactly N bytes', async () => {
    expect(() => parseBytes('-1', 10)).toThrow();
    expect(() => parseBytes('11', 10)).toThrow();
    const body = await new Response(downloadStream(100_000)).arrayBuffer();
    expect(body.byteLength).toBe(100_000);
  });
  it('normalises an OUI', () => {
    expect(normalizeOui('00-1a-2b-3c-4d-5e')).toBe('00:1A:2B');
    expect(() => normalizeOui('00:1a')).toThrow();
  });
});
