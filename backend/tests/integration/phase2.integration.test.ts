import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { clearTestEmailOutbox, testEmailOutbox } from '../../src/services/email.js';
import { hashToken } from '../../src/utils/crypto.js';

const app = createApp();

function extractToken(url: string): string {
  return new URL(url).searchParams.get('token') || '';
}

async function createAgentWithCsrf() {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf').expect(200);
  return { agent, csrfToken: csrfRes.body.csrfToken as string };
}

async function registerAndLoginPastor(params: {
  name: string;
  email: string;
  password: string;
  districtName: string;
}) {
  const { agent, csrfToken } = await createAgentWithCsrf();
  clearTestEmailOutbox();

  await agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: params.name,
      email: params.email,
      password: params.password,
      passwordConfirmation: params.password,
      districtName: params.districtName,
      association: 'Sul-Mato-Grossense',
      arrivalDate: '2024-01-10',
      acceptPrivacyPolicy: true,
    })
    .expect(201);

  const verifyToken = extractToken(testEmailOutbox[0].actionUrl);
  await agent
    .post('/api/auth/verify-email')
    .set('X-CSRF-Token', csrfToken)
    .send({ token: verifyToken })
    .expect(200);

  const loginRes = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: params.email, password: params.password })
    .expect(200);

  return {
    agent,
    csrfToken,
    userId: loginRes.body.user.id as string,
    membershipId: loginRes.body.membership.id as string,
    districtId: loginRes.body.district.id as string,
  };
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.church.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 2 — Integration tests (RBAC 403, District Isolation 404, Invites, Churches, Transfer)', () => {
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

  it('enforces 403 for VIEWER writes and 404 for cross-district reads/writes', async () => {
    const pastorA = await registerAndLoginPastor({
      name: 'Pr. Distrito A',
      email: 'pastor.a@adventistas.org',
      password: 'SenhaPastorA123!',
      districtName: 'Distrito Alfa',
    });

    const pastorB = await registerAndLoginPastor({
      name: 'Pr. Distrito B',
      email: 'pastor.b@adventistas.org',
      password: 'SenhaPastorB123!',
      districtName: 'Distrito Beta',
    });

    // Pastor A creates a church in District A
    const churchARes = await pastorA.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        name: 'IASD Central Alfa',
        type: 'CHURCH',
        city: 'Campo Grande',
        address: 'Rua Principal, 100',
        leaders: 'Ancião Pedro',
        memberCount: 210,
      })
      .expect(201);
    const churchAId = churchARes.body.church.id as string;

    // Pastor A invites a VIEWER with a personal Gmail address
    clearTestEmailOutbox();
    const inviteRes = await pastorA.agent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        email: 'visualizador.alfa@gmail.com',
        name: 'Ana Visualizadora',
        role: 'VIEWER',
      })
      .expect(201);
    const inviteId = inviteRes.body.invitation.id as string;
    const inviteToken = extractToken(inviteRes.body.invitation.inviteUrl);

    // Verify 7-day invitation expiration
    const dbInvite = await prisma.invitation.findUnique({
      where: { tokenHash: hashToken(inviteToken) },
    });
    expect(dbInvite).not.toBeNull();
    const ttlDays = (dbInvite!.expiresAt.getTime() - dbInvite!.createdAt.getTime()) / 86_400_000;
    expect(ttlDays).toBeCloseTo(7, 0);

    // ACCEPTANCE CRITERION: Pastor B (another district) receives 404 on ALL District A resources
    await pastorB.agent.get(`/api/churches/${churchAId}`).expect(404);
    await pastorB.agent
      .patch(`/api/churches/${churchAId}`)
      .set('X-CSRF-Token', pastorB.csrfToken)
      .send({ name: 'Tentativa Invasão' })
      .expect(404);
    await pastorB.agent
      .delete(`/api/churches/${churchAId}`)
      .set('X-CSRF-Token', pastorB.csrfToken)
      .expect(404);
    await pastorB.agent.get(`/api/district/users/${pastorA.membershipId}`).expect(404);
    await pastorB.agent
      .delete(`/api/district/invitations/${inviteId}`)
      .set('X-CSRF-Token', pastorB.csrfToken)
      .expect(404);

    // Pastor B listing churches sees 0 (never leaks District A)
    const listB = await pastorB.agent.get('/api/churches').expect(200);
    expect(listB.body.churches).toHaveLength(0);

    // Viewer accepts invite and logs in
    const { agent: viewerAgent, csrfToken: viewerCsrf } = await createAgentWithCsrf();
    await viewerAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', viewerCsrf)
      .send({
        token: inviteToken,
        name: 'Ana Visualizadora',
        password: 'SenhaViewer123!',
        passwordConfirmation: 'SenhaViewer123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);

    await viewerAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'visualizador.alfa@gmail.com', password: 'SenhaViewer123!' })
      .expect(200);

    // Viewer CAN read churches in own district
    const viewerList = await viewerAgent.get('/api/churches').expect(200);
    expect(viewerList.body.churches).toHaveLength(1);
    await viewerAgent.get(`/api/churches/${churchAId}`).expect(200);

    // ACCEPTANCE CRITERION: Viewer receives 403 on ALL write/admin operations
    await viewerAgent
      .post('/api/churches')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ name: 'Igreja Bloqueada', type: 'CHURCH', city: 'CG', memberCount: 10 })
      .expect(403);
    await viewerAgent
      .patch(`/api/churches/${churchAId}`)
      .set('X-CSRF-Token', viewerCsrf)
      .send({ name: 'Editado por Viewer' })
      .expect(403);
    await viewerAgent
      .delete(`/api/churches/${churchAId}`)
      .set('X-CSRF-Token', viewerCsrf)
      .expect(403);
    await viewerAgent.get('/api/district/users').expect(403);
    await viewerAgent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'outro@gmail.com', role: 'VIEWER' })
      .expect(403);
    await viewerAgent
      .patch('/api/district')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ systemName: 'Hack' })
      .expect(403);

    // Trash & restore church as Pastor A
    await pastorA.agent
      .delete(`/api/churches/${churchAId}`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .expect(200);
    const activeAfterDelete = await pastorA.agent.get('/api/churches').expect(200);
    expect(activeAfterDelete.body.churches).toHaveLength(0);

    await pastorA.agent
      .post(`/api/churches/${churchAId}/restore`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .expect(200);
    const activeAfterRestore = await pastorA.agent.get('/api/churches').expect(200);
    expect(activeAfterRestore.body.churches).toHaveLength(1);
  });

  it('enforces ADMIN vs PRIMARY_ADMIN rules, immediate cutoff on deactivation, and both district transfer modes', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Original',
      email: 'pr.original@adventistas.org',
      password: 'SenhaOriginal123!',
      districtName: 'Distrito Pantanal',
    });

    // Create a church to confirm history preservation across transfers
    await pastor.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ name: 'IASD Pantanal', type: 'CHURCH', city: 'Corumbá', memberCount: 150 })
      .expect(201);

    // Invite an ADMIN (only PRIMARY_ADMIN can do this)
    const invAdminRes = await pastor.agent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ email: 'secretaria@gmail.com', name: 'Carlos Admin', role: 'ADMIN' })
      .expect(201);
    const adminToken = extractToken(invAdminRes.body.invitation.inviteUrl);

    const { agent: adminAgent, csrfToken: adminCsrf } = await createAgentWithCsrf();
    await adminAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', adminCsrf)
      .send({
        token: adminToken,
        name: 'Carlos Admin',
        password: 'SenhaAdmin123!',
        passwordConfirmation: 'SenhaAdmin123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);
    const adminLogin = await adminAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', adminCsrf)
      .send({ email: 'secretaria@gmail.com', password: 'SenhaAdmin123!' })
      .expect(200);
    const adminMembershipId = adminLogin.body.membership.id as string;

    // Regular ADMIN cannot invite ADMIN or transfer district or change roles
    await adminAgent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', adminCsrf)
      .send({ email: 'outro.admin@gmail.com', role: 'ADMIN' })
      .expect(403);
    await adminAgent
      .patch(`/api/district/users/${pastor.membershipId}/role`)
      .set('X-CSRF-Token', adminCsrf)
      .send({ role: 'VIEWER' })
      .expect(403);
    await adminAgent
      .post('/api/district/transfer')
      .set('X-CSRF-Token', adminCsrf)
      .send({
        mode: 'existing_member',
        targetMembershipId: adminMembershipId,
        keepPreviousAsViewer: false,
        currentPassword: 'SenhaAdmin123!',
      })
      .expect(403);

    // Primary admin cannot be deactivated directly without transfer
    await pastor.agent
      .post(`/api/district/users/${pastor.membershipId}/deactivate`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(400);

    // Admin invites a viewer, viewer logs in, admin deactivates viewer -> session cut off immediately
    const invViewerRes = await adminAgent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', adminCsrf)
      .send({ email: 'membro@gmail.com', name: 'João Membro', role: 'VIEWER' })
      .expect(201);
    const viewerToken = extractToken(invViewerRes.body.invitation.inviteUrl);
    const { agent: viewerAgent, csrfToken: viewerCsrf } = await createAgentWithCsrf();
    await viewerAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', viewerCsrf)
      .send({
        token: viewerToken,
        name: 'João Membro',
        password: 'SenhaMembro123!',
        passwordConfirmation: 'SenhaMembro123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);
    const viewerLogin = await viewerAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'membro@gmail.com', password: 'SenhaMembro123!' })
      .expect(200);
    const viewerMembershipId = viewerLogin.body.membership.id as string;

    await adminAgent
      .post(`/api/district/users/${viewerMembershipId}/deactivate`)
      .set('X-CSRF-Token', adminCsrf)
      .expect(200);

    // Deactivated user's existing session fails immediately
    await viewerAgent.get('/api/auth/me').expect(401);

    // DISTRICT TRANSFER MODE 1: existing_member (keep previous pastor as VIEWER)
    await pastor.agent
      .post('/api/district/transfer')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        mode: 'existing_member',
        targetMembershipId: adminMembershipId,
        arrivalDate: '2026-12-01',
        keepPreviousAsViewer: true,
        currentPassword: 'SenhaOriginal123!',
      })
      .expect(200);

    // Previous pastor is now VIEWER (gets 403 on write)
    const prevMe = await pastor.agent.get('/api/auth/me').expect(200);
    expect(prevMe.body.membership.role).toBe('VIEWER');
    await pastor.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ name: 'Bloqueada', type: 'GROUP', city: 'Corumbá', memberCount: 5 })
      .expect(403);

    // Carlos is now PRIMARY_ADMIN and sees full history
    const newPrimaryMe = await adminAgent.get('/api/auth/me').expect(200);
    expect(newPrimaryMe.body.membership.role).toBe('PRIMARY_ADMIN');

    // DISTRICT TRANSFER MODE 2: invite_email to new pastor (revoke previous pastor access)
    const transferInviteRes = await adminAgent
      .post('/api/district/transfer')
      .set('X-CSRF-Token', adminCsrf)
      .send({
        mode: 'invite_email',
        newPastorEmail: 'pr.sucessor@adventistas.org',
        newPastorName: 'Pr. Sucessor',
        arrivalDate: '2027-01-01',
        keepPreviousAsViewer: false,
        currentPassword: 'SenhaAdmin123!',
      })
      .expect(201);
    const transferToken = extractToken(transferInviteRes.body.invitation.inviteUrl);

    const { agent: successorAgent, csrfToken: successorCsrf } = await createAgentWithCsrf();
    await successorAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', successorCsrf)
      .send({
        token: transferToken,
        name: 'Pr. Sucessor',
        password: 'SenhaSucessor123!',
        passwordConfirmation: 'SenhaSucessor123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);

    // Previous primary admin (Carlos) immediately lost access
    await adminAgent.get('/api/auth/me').expect(401);

    // Successor logs in as PRIMARY_ADMIN and inherits the district's church history
    const succLogin = await successorAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', successorCsrf)
      .send({ email: 'pr.sucessor@adventistas.org', password: 'SenhaSucessor123!' })
      .expect(200);
    expect(succLogin.body.membership.role).toBe('PRIMARY_ADMIN');

    const succChurches = await successorAgent.get('/api/churches').expect(200);
    expect(succChurches.body.churches).toHaveLength(1);
    expect(succChurches.body.churches[0].name).toBe('IASD Pantanal');
  });
});
