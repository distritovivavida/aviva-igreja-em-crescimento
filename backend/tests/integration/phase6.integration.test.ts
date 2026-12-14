import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { processDueReminders } from '../../src/modules/reminders/reminders.worker.js';
import { clearTestEmailOutbox, testEmailOutbox } from '../../src/services/email.js';
import { clearTestPushOutbox, testPushOutbox } from '../../src/services/push.js';
import { clearTestWhatsAppOutbox, testWhatsAppOutbox } from '../../src/services/whatsapp.js';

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

  const login = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: params.email, password: params.password })
    .expect(200);

  // Save WhatsApp phone & opt-in for pastor
  await agent
    .patch('/api/profile')
    .set('X-CSRF-Token', csrfToken)
    .send({
      phone: '(67) 99988-7766',
      notificationPrefs: { system: true, email: true, push: true, whatsapp: true },
    })
    .expect(200);

  return { agent, csrfToken, userId: login.body.user.id as string };
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
  await prisma.messageRead.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.reminderDelivery.deleteMany();
  await prisma.reminder.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.action.deleteMany();
  await prisma.indicatorYear.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.church.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 6 — Integration tests (Deduplicated reminders across restarts, WhatsApp, Strict private messages)', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    clearTestEmailOutbox();
    clearTestPushOutbox();
    clearTestWhatsAppOutbox();
    await cleanTestData();
  });

  afterAll(async () => {
    await cleanTestData();
    await prisma.$disconnect();
  });

  it('ACCEPTANCE 1: running reminder worker multiple times (simulating server restart) NEVER duplicates deliveries and stops when action is DONE', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Lembretes',
      email: 'pr.lembretes@adventistas.org',
      password: 'SenhaLembretes123!',
      districtName: 'Distrito Lembretes',
    });

    const catalogRes = await pastor.agent.get('/api/indicators/catalog').expect(200);
    const treinamentosId = catalogRes.body.pillars[0].items[0].id as string;

    const actRes = await pastor.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Treinamento Escola Sabatina',
        status: 'PLANNED',
        startDate: '2027-05-20',
        customLocation: 'IASD Central',
        responsibleUserId: pastor.userId,
        objective: 'Capacitar professores',
      })
      .expect(201);
    const actionId = actRes.body.action.id as string;

    // Create reminder with SYSTEM, EMAIL, PUSH and WHATSAPP channels
    await pastor.agent
      .post('/api/reminders')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        targetType: 'ACTION',
        actionId,
        title: 'Confirmar material ES',
        message: 'Conferir apostilas impressas até amanhã.',
        frequency: 'DAILY',
        timeOfDay: '08:00',
        startDate: '2027-05-10',
        recipientUserIds: [pastor.userId],
        channels: ['SYSTEM', 'EMAIL', 'PUSH', 'WHATSAPP'],
      })
      .expect(201);

    clearTestEmailOutbox();
    clearTestPushOutbox();
    clearTestWhatsAppOutbox();

    // 12:30 UTC = 08:30 America/Campo_Grande on 2027-05-12
    const simTime = new Date('2027-05-12T12:30:00.000Z');

    // First run -> sends 4 deliveries (SYSTEM, EMAIL, PUSH, WHATSAPP)
    const run1 = await processDueReminders(simTime);
    expect(run1.sentCount).toBe(4);
    expect(testEmailOutbox).toHaveLength(1);
    expect(testPushOutbox).toHaveLength(1);
    expect(testWhatsAppOutbox).toHaveLength(1);
    expect(testWhatsAppOutbox[0].chatId).toBe('5567999887766@c.us');

    // Second & third runs (simulating server restart at the same day!) -> ZERO new deliveries!
    const run2 = await processDueReminders(new Date('2027-05-12T13:00:00.000Z'));
    expect(run2.sentCount).toBe(0);
    expect(run2.duplicateCount).toBe(4);
    expect(testWhatsAppOutbox).toHaveLength(1);

    const notifRes = await pastor.agent.get('/api/reminders/notifications').expect(200);
    expect(notifRes.body.notifications).toHaveLength(1);

    // Mark action DONE -> next day reminder MUST stop automatically!
    await pastor.agent
      .post(`/api/kanban/actions/${actionId}/move`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ status: 'DONE', actualDate: '2027-05-12' })
      .expect(200);

    const nextDayRun = await processDueReminders(new Date('2027-05-13T12:30:00.000Z'));
    expect(nextDayRun.sentCount).toBe(0);
  });

  it('ACCEPTANCE 2: non-participant (even ADMIN!) receives 403 on messages & attachments; explicit admin join records visible notice; untagging revokes access immediately', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Principal',
      email: 'pr.msg@adventistas.org',
      password: 'SenhaMsgPrincipal123!',
      districtName: 'Distrito Mensagens',
    });

    // Invite a second ADMIN (who will NOT be tagged on the action!) and a VIEWER (who WILL be tagged)
    const invAdmin = await pastor.agent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ email: 'admin2@gmail.com', name: 'Admin Não Marcado', role: 'ADMIN' })
      .expect(201);
    const { agent: admin2, csrfToken: admin2Csrf } = await createAgentWithCsrf();
    await admin2
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', admin2Csrf)
      .send({
        token: extractToken(invAdmin.body.invitation.inviteUrl),
        name: 'Admin Não Marcado',
        password: 'SenhaAdmin2Msg123!',
        passwordConfirmation: 'SenhaAdmin2Msg123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);
    await admin2
      .post('/api/auth/login')
      .set('X-CSRF-Token', admin2Csrf)
      .send({ email: 'admin2@gmail.com', password: 'SenhaAdmin2Msg123!' })
      .expect(200);

    const invViewer = await pastor.agent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ email: 'viewer.msg@gmail.com', name: 'Líder Participante', role: 'VIEWER' })
      .expect(201);
    const { agent: viewer, csrfToken: viewerCsrf } = await createAgentWithCsrf();
    await viewer
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', viewerCsrf)
      .send({
        token: extractToken(invViewer.body.invitation.inviteUrl),
        name: 'Líder Participante',
        password: 'SenhaViewerMsg123!',
        passwordConfirmation: 'SenhaViewerMsg123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);
    const viewerLogin = await viewer
      .post('/api/auth/login')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'viewer.msg@gmail.com', password: 'SenhaViewerMsg123!' })
      .expect(200);
    const viewerUserId = viewerLogin.body.user.id as string;

    const catalogRes = await pastor.agent.get('/api/indicators/catalog').expect(200);
    const treinamentosId = catalogRes.body.pillars[0].items[0].id as string;

    // Pastor creates action tagging ONLY viewerUserId (NOT admin2!)
    const actRes = await pastor.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Ação Privada',
        status: 'IDEA',
        assignments: [{ userId: viewerUserId, role: 'PARTICIPANT' }],
      })
      .expect(201);
    const actionId = actRes.body.action.id as string;

    // Pastor opens target conversation and sends a secret message + attachment
    const targetRes = await pastor.agent.get(`/api/messages/target/ACTION/${actionId}`).expect(200);
    const convId = targetRes.body.conversation.id as string;

    clearTestEmailOutbox();
    const msgRes = await pastor.agent
      .post(`/api/messages/conversations/${convId}/messages`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .field('body', 'CONTEUDO_SUPER_PRIVADO_123')
      .attach('file', Buffer.from('documento confidencial'), {
        filename: 'segredo.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    const attachmentId = msgRes.body.message.attachments[0].id as string;

    // Privacy check: email notice to viewer MUST NOT contain the private message body!
    expect(testEmailOutbox).toHaveLength(1);
    expect(testEmailOutbox[0].text).not.toContain('CONTEUDO_SUPER_PRIVADO_123');
    expect(testEmailOutbox[0].html).not.toContain('CONTEUDO_SUPER_PRIVADO_123');

    // Tagged VIEWER can read, reply, and download attachment
    const viewerConv = await viewer
      .get(`/api/messages/conversations/${convId}/messages`)
      .expect(200);
    expect(viewerConv.body.messages[0].body).toBe('CONTEUDO_SUPER_PRIVADO_123');
    await viewer.get(`/api/messages/attachments/${attachmentId}`).expect(200);

    // CRITICAL ACCEPTANCE: Untaggged ADMIN2 gets 403 on ALL endpoints (target, messages, send, attachment)!
    await admin2.get(`/api/messages/target/ACTION/${actionId}`).expect(403);
    await admin2.get(`/api/messages/conversations/${convId}/messages`).expect(403);
    await admin2
      .post(`/api/messages/conversations/${convId}/messages`)
      .set('X-CSRF-Token', admin2Csrf)
      .send({ body: 'Intrusão' })
      .expect(403);
    await admin2.get(`/api/messages/attachments/${attachmentId}`).expect(403);

    // Admin2's inbox does NOT list this conversation
    const admin2Inbox = await admin2.get('/api/messages/conversations').expect(200);
    expect(admin2Inbox.body.conversations).toHaveLength(0);

    // If Admin2 explicitly joins -> visible system notice is recorded!
    await admin2
      .post(`/api/messages/target/ACTION/${actionId}/join`)
      .set('X-CSRF-Token', admin2Csrf)
      .expect(200);

    const afterJoin = await admin2
      .get(`/api/messages/conversations/${convId}/messages`)
      .expect(200);
    expect(
      afterJoin.body.messages.some(
        (m: { isSystemNotice: boolean; body: string }) =>
          m.isSystemNotice && m.body.includes('Admin Não Marcado')
      )
    ).toBe(true);

    // Removing VIEWER from action assignments revokes their access IMMEDIATELY!
    await pastor.agent
      .patch(`/api/actions/${actionId}`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ assignments: [] })
      .expect(200);

    await viewer.get(`/api/messages/conversations/${convId}/messages`).expect(403);
    await viewer.get(`/api/messages/attachments/${attachmentId}`).expect(403);
  });
});
