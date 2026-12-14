import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_INDICATORS,
  OFFICIAL_MINISTRY_AREAS,
  OFFICIAL_PILLARS,
} from '../../prisma/seed.js';
import { registerSchema } from '../../src/modules/auth/auth.schemas.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  safeEqual,
  verifyPassword,
} from '../../src/utils/crypto.js';
import {
  isAllowedCorporateEmail,
  normalizeEmail,
  normalizeTextKey,
} from '../../src/utils/normalize.js';
import { calculateTimeInDistrict } from '../../src/utils/timeInDistrict.js';

describe('Phase 1 — Unit tests', () => {
  describe('normalize & corporate domain checks', () => {
    it('allows configured corporate domain and subdomains', () => {
      expect(isAllowedCorporateEmail('Pastor.Joao@adventistas.org', ['adventistas.org'])).toBe(
        true
      );
      expect(isAllowedCorporateEmail('pr@asm.adventistas.org', ['adventistas.org'])).toBe(true);
      expect(isAllowedCorporateEmail('alguem@gmail.com', ['adventistas.org'])).toBe(false);
      expect(isAllowedCorporateEmail('fakeadventistas.org@gmail.com', ['adventistas.org'])).toBe(
        false
      );
    });

    it('normalizes district names ignoring case, extra spaces and accents', () => {
      expect(normalizeTextKey('  São   José  do Norte ')).toBe('sao jose do norte');
      expect(normalizeTextKey('SÃO JOSÉ DO NORTE')).toBe('sao jose do norte');
      expect(normalizeEmail('  Pr.Silva@Adventistas.ORG ')).toBe('pr.silva@adventistas.org');
    });
  });

  describe('calculateTimeInDistrict', () => {
    it('calculates years and months accurately', () => {
      const arrival = new Date('2024-03-10T00:00:00.000Z');
      const ref = new Date('2026-06-15T00:00:00.000Z');
      const result = calculateTimeInDistrict(arrival, ref);
      expect(result).not.toBeNull();
      expect(result?.years).toBe(2);
      expect(result?.months).toBe(3);
      expect(result?.label).toBe('2 anos e 3 meses');
    });

    it('calculates singular day/month labels cleanly', () => {
      const arrival = new Date('2026-05-01T00:00:00.000Z');
      const ref = new Date('2026-05-15T00:00:00.000Z');
      expect(calculateTimeInDistrict(arrival, ref)?.label).toBe('14 dias');

      const oneMonth = calculateTimeInDistrict(
        new Date('2026-04-01T00:00:00.000Z'),
        new Date('2026-05-01T00:00:00.000Z')
      );
      expect(oneMonth?.label).toBe('1 mês');
    });

    it('formats future arrival date in dd/mm/yyyy', () => {
      const result = calculateTimeInDistrict(
        new Date('2027-01-15T00:00:00.000Z'),
        new Date('2026-12-04T00:00:00.000Z')
      );
      expect(result?.isFuture).toBe(true);
      expect(result?.label).toBe('Chegada prevista em 15/01/2027');
    });
  });

  describe('crypto utilities (Argon2id & tokens)', () => {
    it('hashes and verifies passwords with Argon2id', async () => {
      const hash = await hashPassword('SenhaSuperSegura!2027');
      expect(hash.startsWith('$argon2id$')).toBe(true);
      expect(await verifyPassword(hash, 'SenhaSuperSegura!2027')).toBe(true);
      expect(await verifyPassword(hash, 'SenhaErrada!2027')).toBe(false);
    });

    it('generates distinct secure tokens and deterministic SHA-256 hashes', () => {
      const t1 = generateSecureToken(32);
      const t2 = generateSecureToken(32);
      expect(t1).not.toBe(t2);
      expect(t1.length).toBe(64);
      expect(hashToken(t1)).toBe(hashToken(t1));
      expect(safeEqual(t1, t1)).toBe(true);
      expect(safeEqual(t1, t2)).toBe(false);
    });
  });

  describe('auth schemas', () => {
    it('rejects passwords shorter than 10 characters or unaccepted LGPD policy', () => {
      const shortPass = registerSchema.safeParse({
        name: 'Pr. Carlos',
        email: 'carlos@adventistas.org',
        password: '123456789',
        passwordConfirmation: '123456789',
        districtName: 'Central',
        arrivalDate: '2025-01-10',
        acceptPrivacyPolicy: true,
      });
      expect(shortPass.success).toBe(false);

      const noPolicy = registerSchema.safeParse({
        name: 'Pr. Carlos',
        email: 'carlos@adventistas.org',
        password: 'SenhaSegura10Chars',
        passwordConfirmation: 'SenhaSegura10Chars',
        districtName: 'Central',
        arrivalDate: '2025-01-10',
        acceptPrivacyPolicy: false,
      });
      expect(noPolicy.success).toBe(false);
    });
  });

  describe('official reference catalog (6 pillars, 27 items, 16 areas)', () => {
    it('contains the exact 6 indicators and 27 items in official order', () => {
      expect(OFFICIAL_PILLARS).toHaveLength(6);
      expect(OFFICIAL_PILLARS.map((p) => p.name)).toEqual([
        '01 Liderança',
        '02 Construção',
        '03 Finanças',
        '04 Relacionamento',
        '05 Novas Gerações',
        '06 Missionários',
      ]);

      expect(OFFICIAL_INDICATORS).toHaveLength(27);
      expect(OFFICIAL_INDICATORS[0].name).toBe('Treinamentos');
      expect(OFFICIAL_INDICATORS[26].name).toBe('Alvo de novos discípulos');
      expect(OFFICIAL_MINISTRY_AREAS).toHaveLength(16);
    });
  });
});
