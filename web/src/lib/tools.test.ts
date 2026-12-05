import { describe, expect, it } from 'vitest';
import { ipConvert, parseUrlInfo, subnetInfo } from './tools';

const row = (block: ReturnType<typeof subnetInfo>, label: string) => block.rows?.find((entry) => entry.label === label)?.value;

describe('subnetInfo', () => {
  it('computes an IPv4 /24', () => {
    const block = subnetInfo('192.168.1.10/24');
    expect(block.summary).toBe('192.168.1.0/24');
    expect(row(block, 'Broadcast')).toBe('192.168.1.255');
    expect(row(block, 'Subnet mask')).toBe('255.255.255.0');
    expect(row(block, 'Wildcard')).toBe('0.0.0.255');
    expect(row(block, 'Usable range')).toBe('192.168.1.1 – 192.168.1.254');
  });

  it('handles /31 and /32 edge cases', () => {
    expect(row(subnetInfo('10.0.0.0/31'), 'Total addresses')).toBe('2');
    expect(subnetInfo('10.0.0.7').summary).toBe('10.0.0.7/32');
  });

  it('computes an IPv6 prefix', () => {
    const block = subnetInfo('2001:db8::1/32');
    expect(row(block, 'Network')).toBe('2001:db8::/32');
    expect(row(block, 'Host bits')).toBe('96');
  });

  it('rejects bad input', () => {
    expect(subnetInfo('192.168.1.0/33').error).toMatch(/between 0 and 32/);
    expect(subnetInfo('').error).toBeTruthy();
  });
});

describe('ipConvert', () => {
  it('converts IPv4 to decimal and hex', () => {
    const values = (ipConvert('8.8.8.8').rows ?? []).map((entry) => entry.value);
    expect(values).toContain('134744072');
    expect(values.some((value) => /0x08080808/i.test(value))).toBe(true);
  });
});

describe('parseUrlInfo', () => {
  it('splits a URL and its query', () => {
    const info = parseUrlInfo('https://user@example.com:8443/a/b?x=1&y=two#top');
    expect('error' in info).toBe(false);
    if ('error' in info) return;
    expect(info.params).toEqual([
      { key: 'x', value: '1' },
      { key: 'y', value: 'two' },
    ]);
  });
});
