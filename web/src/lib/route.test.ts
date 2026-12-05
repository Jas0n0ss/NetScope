import { describe, expect, it } from 'vitest';
import { buildHash, parseHash } from './route';

describe('hash routes', () => {
  it('round-trips a view with params', () => {
    const hash = buildHash('dns', { name: 'example.com', type: 'MX', resolver: null });
    expect(hash).toBe('#/dns?name=example.com&type=MX');
    const parsed = parseHash(hash);
    expect(parsed.view).toBe('dns');
    expect(parsed.params.get('type')).toBe('MX');
  });

  it('falls back to overview for unknown views', () => {
    expect(parseHash('#/nope').view).toBe('overview');
    expect(parseHash('').view).toBe('overview');
  });
});
