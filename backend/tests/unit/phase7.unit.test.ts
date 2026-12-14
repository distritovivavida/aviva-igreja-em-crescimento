import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyOAuthState,
} from '../../src/utils/tokenCrypto.js';
import { resolveConflictWinner } from '../../src/modules/googleCalendar/googleCalendar.service.js';

describe('Phase 7 — Unit tests (AES-256-GCM token encryption, OAuth state HMAC, conflict resolution)', () => {
  it('encrypts and decrypts OAuth tokens using AES-256-GCM with distinct random IVs', () => {
    const plain = 'ya29.super-secret-google-refresh-token-12345';
    const c1 = encryptSecret(plain);
    const c2 = encryptSecret(plain);

    expect(c1).not.toBe(plain);
    expect(c1).not.toBe(c2); // distinct IV per encryption
    expect(c1.startsWith('v1:')).toBe(true);
    expect(decryptSecret(c1)).toBe(plain);
    expect(decryptSecret(c2)).toBe(plain);

    // Tampered ciphertext must throw
    expect(() => decryptSecret(`${c1.slice(0, -2)}ff`)).toThrow();
  });

  it('signs and verifies OAuth state tokens and rejects tampered state', () => {
    const signed = signOAuthState({ userId: 'u-1', districtId: 'd-1', exp: Date.now() + 60000 });
    const verified = verifyOAuthState<{ userId: string }>(signed);
    expect(verified?.userId).toBe('u-1');
    expect(verifyOAuthState(`${signed}tampered`)).toBeNull();
  });

  it('resolves sync conflicts by most recent timestamp', () => {
    const t1 = new Date('2027-05-01T10:00:00.000Z');
    const t2 = new Date('2027-05-01T10:05:00.000Z');
    expect(resolveConflictWinner(t1, t2)).toBe('REMOTE');
    expect(resolveConflictWinner(t2, t1)).toBe('LOCAL');
  });
});
