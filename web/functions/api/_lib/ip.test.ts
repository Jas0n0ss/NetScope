import { describe, expect, it } from 'vitest';
import { isPublicIP, reversePointer } from './ip';

describe('isPublicIP', () => {
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('accepts public %s', (address) => {
    expect(isPublicIP(address)).toBe(true);
  });
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1'])(
    'rejects non-public %s',
    (address) => {
      expect(isPublicIP(address)).toBe(false);
    },
  );
});

describe('reversePointer', () => {
  it('builds in-addr.arpa names', () => {
    expect(reversePointer('8.8.4.4')).toBe('4.4.8.8.in-addr.arpa');
  });
});
