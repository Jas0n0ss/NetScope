import { describe, expect, it } from 'vitest';
import { resolvePublicHost, validatePublicUrl } from './target';

describe('SSRF guards', () => {
  it.each(['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://2130706433/', 'http://foo.internal/'])(
    'blocks %s',
    async (url) => {
      await expect(validatePublicUrl(url)).rejects.toMatchObject({ status: expect.any(Number) });
    },
  );

  it('rejects other schemes and embedded credentials', async () => {
    await expect(validatePublicUrl('ftp://1.1.1.1/')).rejects.toMatchObject({ code: 'invalid_scheme' });
    await expect(validatePublicUrl('https://user:pw@1.1.1.1/')).rejects.toMatchObject({ code: 'invalid_url' });
  });

  it('accepts a public IP literal without DNS', async () => {
    await expect(validatePublicUrl('1.1.1.1/path#frag')).resolves.toBe('https://1.1.1.1/path');
    await expect(resolvePublicHost('8.8.8.8')).resolves.toMatchObject({ addresses: ['8.8.8.8'] });
  });

  it('refuses bare hostnames', async () => {
    await expect(resolvePublicHost('intranet')).rejects.toBeTruthy();
  });
});
