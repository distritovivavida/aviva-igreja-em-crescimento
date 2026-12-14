import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AuthTokenType, MembershipRole } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { clearTestEmailOutbox, testEmailOutbox } from '../../src/services/email.js';
import { generateSecureToken, hashToken } from '../../src/utils/crypto.js';

const app = createApp();

function extractTokenFromUrl(url: string): string {
  const parsed = new URL(url);
  return parsed.searchParams.get('token') || '';
}

async function createAgentWithCsrf() {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf').expect(200);
  const csrfToken = csrfRes.body.csrfToken as string;
  return { agent, csrfToken };
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 1 — Integration tests (Auth, Password Reset, Meus Dados, LGPD)', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    clearTestEmailOutbox();
    await cleanTestData();
  });

  afterAll(async () => {
    await cleanTestData();
    await prisma.$disconnect();
  });

  it('rejects state-changing requests without valid CSRF token', async () => {
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'alguem@adventistas.org' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_INVALID');
  });

  it('enforces corporate email domain, unique district per association, email verification, and login lockout', async () => {
    const { agent, csrfToken } = await createAgentWithCsrf();

    // Non-corporate domain blocked for district creation
    const badDomain = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Pr. Teste',
        email: 'pastor@gmail.com',
        password: 'SenhaExclusiva123!',
        passwordConfirmation: 'SenhaExclusiva123!',
        districtName: 'Central',
        association: 'Sul-Mato-Grossense',
        arrivalDate: '2024-02-01',
        acceptPrivacyPolicy: true,
      });
    expect(badDomain.status).toBe(400);
    expect(badDomain.body.code).toBe('DOMAIN_NOT_ALLOWED');

    // Valid pastor registration
    const regRes = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Pr. Daniel Souza',
        email: 'daniel.souza@adventistas.org',
        password: 'SenhaExclusiva123!',
        passwordConfirmation: 'SenhaExclusiva123!',
        districtName: 'São José',
        association: 'Sul-Mato-Grossense',
        arrivalDate: '2024-02-01',
        acceptPrivacyPolicy: true,
      });
    expect(regRes.status).toBe(201);
    expect(testEmailOutbox).toHaveLength(1);
    expect(testEmailOutbox[0].kind).toBe('verify-email');

    // Duplicate district (case/accent insensitive) rejected
    const dupRes = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Outro Pastor',
        email: 'outro@adventistas.org',
        password: 'SenhaExclusiva123!',
        passwordConfirmation: 'SenhaExclusiva123!',
        districtName: 'SAO JOSE',
        association: 'sul-mato-grossense',
        arrivalDate: '2025-01-01',
        acceptPrivacyPolicy: true,
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DISTRICT_ALREADY_EXISTS');

    // Login before email confirmation is blocked
    const unverifiedLogin = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({
        email: 'daniel.souza@adventistas.org',
        password: 'SenhaExclusiva123!',
      });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.code).toBe('EMAIL_NOT_VERIFIED');

    // Confirm email with token
    const verifyToken = extractTokenFromUrl(testEmailOutbox[0].actionUrl);
    await agent
      .post('/api/auth/verify-email')
      .set('X-CSRF-Token', csrfToken)
      .send({ token: verifyToken })
      .expect(200);

    // Reusing verification token fails
    await agent
      .post('/api/auth/verify-email')
      .set('X-CSRF-Token', csrfToken)
      .send({ token: verifyToken })
      .expect(400);

    // 5 failed attempts trigger temporary lockout
    for (let i = 0; i < 4; i++) {
      await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrfToken)
        .send({ email: 'daniel.souza@adventistas.org', password: 'WrongPassword123' })
        .expect(401);
    }
    const lockedRes = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'daniel.souza@adventistas.org', password: 'WrongPassword123' });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('password reset link is single-use, expires in 30 minutes, uses generic response, and revokes all active sessions', async () => {
    const { agent: agentA, csrfToken: csrfA } = await createAgentWithCsrf();

    await agentA
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfA)
      .send({
        name: 'Pr. Lucas Lima',
        email: 'lucas.lima@adventistas.org',
        password: 'SenhaInicial123!',
        passwordConfirmation: 'SenhaInicial123!',
        districtName: 'Dourados Central',
        arrivalDate: '2023-01-10',
        acceptPrivacyPolicy: true,
      })
      .expect(201);

    const verifyToken = extractTokenFromUrl(testEmailOutbox[0].actionUrl);
    await agentA
      .post('/api/auth/verify-email')
      .set('X-CSRF-Token', csrfA)
      .send({ token: verifyToken })
      .expect(200);

    // Login on two separate devices/agents
    const loginA = await agentA
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfA)
      .send({ email: 'lucas.lima@adventistas.org', password: 'SenhaInicial123!' })
      .expect(200);
    expect(loginA.headers['set-cookie'].join(';')).toContain('HttpOnly');

    const { agent: agentB, csrfToken: csrfB } = await createAgentWithCsrf();
    await agentB
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfB)
      .send({ email: 'lucas.lima@adventistas.org', password: 'SenhaInicial123!' })
      .expect(200);

    // Generic response for non-existent vs existing email
    const nonExistent = await agentA
      .post('/api/auth/forgot-password')
      .set('X-CSRF-Token', csrfA)
      .send({ email: 'naoexiste@adventistas.org' })
      .expect(200);

    clearTestEmailOutbox();
    const existing = await agentA
      .post('/api/auth/forgot-password')
      .set('X-CSRF-Token', csrfA)
      .send({ email: 'lucas.lima@adventistas.org' })
      .expect(200);

    expect(nonExistent.body.message).toBe(existing.body.message);
    expect(testEmailOutbox).toHaveLength(1);
    expect(testEmailOutbox[0].kind).toBe('password-reset');

    const resetToken = extractTokenFromUrl(testEmailOutbox[0].actionUrl);
    const dbToken = await prisma.authToken.findUnique({
      where: { tokenHash: hashToken(resetToken) },
    });
    expect(dbToken).not.toBeNull();
    const ttlMinutes = (dbToken!.expiresAt.getTime() - dbToken!.createdAt.getTime()) / 60000;
    expect(ttlMinutes).toBeCloseTo(30, 0);

    // Verify expired reset token is rejected
    await prisma.authToken.update({
      where: { id: dbToken!.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await agentA
      .post('/api/auth/reset-password')
      .set('X-CSRF-Token', csrfA)
      .send({
        token: resetToken,
        password: 'NovaSenhaForte456!',
        passwordConfirmation: 'NovaSenhaForte456!',
      })
      .expect(400);

    // Restore valid expiration and complete reset
    await prisma.authToken.update({
      where: { id: dbToken!.id },
      data: { expiresAt: new Date(Date.now() + 20 * 60 * 1000) },
    });
    await agentA
      .post('/api/auth/reset-password')
      .set('X-CSRF-Token', csrfA)
      .send({
        token: resetToken,
        password: 'NovaSenhaForte456!',
        passwordConfirmation: 'NovaSenhaForte456!',
      })
      .expect(200);

    // Single-use: second use MUST fail
    await agentA
      .post('/api/auth/reset-password')
      .set('X-CSRF-Token', csrfA)
      .send({
        token: resetToken,
        password: 'OutraSenhaForte789!',
        passwordConfirmation: 'OutraSenhaForte789!',
      })
      .expect(400);

    // Both previous sessions (agentA and agentB) MUST be revoked
    await agentA.get('/api/auth/me').expect(401);
    await agentB.get('/api/auth/me').expect(401);

    // Login with new password works
    await agentB
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfB)
      .send({ email: 'lucas.lima@adventistas.org', password: 'NovaSenhaForte456!' })
      .expect(200);
  });

  it('supports full Meus Dados flow: profile, theme, email change, private avatar, sessions, invite & LGPD', async () => {
    const { agent, csrfToken } = await createAgentWithCsrf();

    await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Pr. Marcos Almeida',
        email: 'marcos@adventistas.org',
        password: 'SenhaSegura1234!',
        passwordConfirmation: 'SenhaSegura1234!',
        districtName: 'Três Lagoas',
        arrivalDate: '2024-01-15',
        acceptPrivacyPolicy: true,
      })
      .expect(201);

    const verifyToken = extractTokenFromUrl(testEmailOutbox[0].actionUrl);
    await agent
      .post('/api/auth/verify-email')
      .set('X-CSRF-Token', csrfToken)
      .send({ token: verifyToken })
      .expect(200);

    const loginRes = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'marcos@adventistas.org', password: 'SenhaSegura1234!' })
      .expect(200);

    const pastorId = loginRes.body.user.id as string;
    const districtId = loginRes.body.district.id as string;

    // Update profile, theme, timezone, arrivalDate
    const patchRes = await agent
      .patch('/api/profile')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Pr. Marcos A. Almeida',
        phone: '(67) 99999-1234',
        themePreference: 'dark',
        timezone: 'America/Sao_Paulo',
        arrivalDate: '2023-06-01',
      })
      .expect(200);
    expect(patchRes.body.user.themePreference).toBe('dark');
    expect(patchRes.body.user.timezone).toBe('America/Sao_Paulo');
    expect(patchRes.body.membership.arrivalDate).toBe('2023-06-01');

    // Request email change -> confirms on new address
    clearTestEmailOutbox();
    await agent
      .post('/api/profile/email-change')
      .set('X-CSRF-Token', csrfToken)
      .send({
        newEmail: 'marcos.novo@adventistas.org',
        currentPassword: 'SenhaSegura1234!',
      })
      .expect(200);

    expect(testEmailOutbox).toHaveLength(1);
    expect(testEmailOutbox[0].to).toBe('marcos.novo@adventistas.org');
    const changeToken = extractTokenFromUrl(testEmailOutbox[0].actionUrl);

    await agent
      .post('/api/profile/confirm-email-change')
      .set('X-CSRF-Token', csrfToken)
      .send({ token: changeToken })
      .expect(200);

    const meAfterEmail = await agent.get('/api/auth/me').expect(200);
    expect(meAfterEmail.body.user.email).toBe('marcos.novo@adventistas.org');

    // Upload valid PNG avatar (1x1 transparent PNG)
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    await agent
      .post('/api/profile/avatar')
      .set('X-CSRF-Token', csrfToken)
      .attach('avatar', png1x1, { filename: 'foto.png', contentType: 'image/png' })
      .expect(200);

    // Authenticated user can fetch avatar; unauthenticated user gets 401
    await agent.get(`/api/profile/avatar/${pastorId}`).expect(200);
    await request(app).get(`/api/profile/avatar/${pastorId}`).expect(401);

    // Invalid file masquerading as PNG is rejected
    await agent
      .post('/api/profile/avatar')
      .set('X-CSRF-Token', csrfToken)
      .attach('avatar', Buffer.from('not-a-png-file-at-all'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Primary admin cannot self-delete without transferring district
    await agent
      .post('/api/profile/lgpd-delete')
      .set('X-CSRF-Token', csrfToken)
      .send({ currentPassword: 'SenhaSegura1234!', confirmText: 'EXCLUIR' })
      .expect(400);

    // LGPD export works
    const exportRes = await agent.get('/api/profile/lgpd-export').expect(200);
    const exported = JSON.parse(exportRes.text);
    expect(exported.personalData.email).toBe('marcos.novo@adventistas.org');
    expect(exported.personalData.lgpdConsentAt).toBeTruthy();

    // Sessions list & revoke all
    const sessionsRes = await agent.get('/api/profile/sessions').expect(200);
    expect(sessionsRes.body.sessions.length).toBeGreaterThanOrEqual(1);
    await agent.post('/api/profile/sessions/revoke-all').set('X-CSRF-Token', csrfToken).expect(200);
    await agent.get('/api/auth/me').expect(401);

    // Invited viewer can use any email domain (e.g. gmail.com), cannot edit arrivalDate, and can LGPD-delete
    const rawInviteToken = generateSecureToken(32);
    await prisma.invitation.create({
      data: {
        districtId,
        email: 'lider.igreja@gmail.com',
        name: 'Maria Líder',
        role: MembershipRole.VIEWER,
        tokenHash: hashToken(rawInviteToken),
        invitedById: pastorId,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    const { agent: viewerAgent, csrfToken: viewerCsrf } = await createAgentWithCsrf();
    const inviteInfo = await viewerAgent
      .get(`/api/auth/invitations/${rawInviteToken}`)
      .expect(200);
    expect(inviteInfo.body.districtName).toBe('Três Lagoas');

    await viewerAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', viewerCsrf)
      .send({
        token: rawInviteToken,
        name: 'Maria Líder',
        password: 'SenhaConvidada123!',
        passwordConfirmation: 'SenhaConvidada123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);

    await viewerAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'lider.igreja@gmail.com', password: 'SenhaConvidada123!' })
      .expect(200);

    // Viewer cannot change arrivalDate
    await viewerAgent
      .patch('/api/profile')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ arrivalDate: '2025-01-01' })
      .expect(403);

    // Viewer can delete/anonymize own personal data via LGPD
    await viewerAgent
      .post('/api/profile/lgpd-delete')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ currentPassword: 'SenhaConvidada123!', confirmText: 'EXCLUIR' })
      .expect(200);

    await viewerAgent.get('/api/auth/me').expect(401);
  });
});
