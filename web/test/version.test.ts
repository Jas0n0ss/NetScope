import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { APP_VERSION } from '../functions/api/_lib/router';

describe('version', () => {
  it('keeps the API and the web app on the same version', () => {
    expect(APP_VERSION).toBe(pkg.version);
  });
});
