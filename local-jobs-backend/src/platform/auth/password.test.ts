import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('dukaan2026');
    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(stored).not.toContain('dukaan2026');
    await expect(verifyPassword('dukaan2026', stored)).resolves.toBe(true);
    await expect(verifyPassword('dukaan2027', stored)).resolves.toBe(false);
  });

  it('salts every hash, so the same password never stores the same way twice', async () => {
    expect(await hashPassword('same-password')).not.toBe(await hashPassword('same-password'));
  });

  it('treats the same password typed with full-width digits as the same password', async () => {
    await expect(verifyPassword('ram１２３４５', await hashPassword('ram12345'))).resolves.toBe(true);
  });

  it('refuses, without throwing, a stored value it cannot read', async () => {
    await expect(verifyPassword('x', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$abc$8$1$c2FsdA==$a2V5')).resolves.toBe(false);
  });
});
