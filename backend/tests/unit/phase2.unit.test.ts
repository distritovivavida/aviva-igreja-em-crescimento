import { describe, expect, it } from 'vitest';
import { createChurchSchema } from '../../src/modules/churches/churches.schemas.js';
import {
  createInvitationSchema,
  transferDistrictSchema,
  updateDistrictSettingsSchema,
} from '../../src/modules/district/district.schemas.js';

describe('Phase 2 — Unit tests (Churches, Invitations, District Settings & Transfer)', () => {
  it('validates church creation payload and rejects negative member count', () => {
    const valid = createChurchSchema.safeParse({
      name: 'IASD Central',
      type: 'CHURCH',
      city: 'Campo Grande',
      memberCount: 185,
    });
    expect(valid.success).toBe(true);

    const negative = createChurchSchema.safeParse({
      name: 'Grupo Esperança',
      type: 'GROUP',
      city: 'Dourados',
      memberCount: -5,
    });
    expect(negative.success).toBe(false);
  });

  it('validates invitation role and district settings bounds', () => {
    expect(
      createInvitationSchema.safeParse({ email: 'lider@gmail.com', role: 'VIEWER' }).success
    ).toBe(true);
    expect(
      createInvitationSchema.safeParse({ email: 'lider@gmail.com', role: 'PRIMARY_ADMIN' }).success
    ).toBe(false);

    expect(updateDistrictSettingsSchema.safeParse({ initialYear: 2027 }).success).toBe(true);
    expect(updateDistrictSettingsSchema.safeParse({ initialYear: 1999 }).success).toBe(false);
  });

  it('validates both district transfer modes (existing_member and invite_email)', () => {
    const byInvite = transferDistrictSchema.safeParse({
      mode: 'invite_email',
      newPastorEmail: 'novo.pastor@adventistas.org',
      newPastorName: 'Pr. Novo Pastor',
      keepPreviousAsViewer: false,
      currentPassword: 'SenhaAtual123!',
    });
    expect(byInvite.success).toBe(true);

    const byMember = transferDistrictSchema.safeParse({
      mode: 'existing_member',
      targetMembershipId: '550e8400-e29b-41d4-a716-446655440000',
      keepPreviousAsViewer: true,
      currentPassword: 'SenhaAtual123!',
    });
    expect(byMember.success).toBe(true);
  });
});
