import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import { clearTestEmailOutbox, testEmailOutbox } from '../../src/services/email.js';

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

  return { agent, csrfToken, userId: login.body.user.id as string };
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
  await prisma.strategyAction.deleteMany();
  await prisma.strategy.deleteMany();
  await prisma.goalMilestone.deleteMany();
  await prisma.goalChurchTarget.deleteMany();
  await prisma.goalEntry.deleteMany();
  await prisma.goal.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.actionOccurrence.deleteMany();
  await prisma.projectStage.deleteMany();
  await prisma.constructionProject.deleteMany();
  await prisma.checklistItem.deleteMany();
  await prisma.actionStep.deleteMany();
  await prisma.actionChurch.deleteMany();
  await prisma.action.deleteMany();
  await prisma.indicatorYear.deleteMany();
  await prisma.districtIndicatorConfig.deleteMany();
  await prisma.annualReview.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.church.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 5 — Integration tests (Kanban move to DONE updates dashboard & calendar, reopen, reschedule, conflicts)', () => {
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

  it('moving action to DONE updates dashboard & calendar immediately; reopening recalculates; calendar detects conflicts and reschedules', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Kanban',
      email: 'pr.kanban@adventistas.org',
      password: 'SenhaKanban123!',
      districtName: 'Distrito Kanban',
    });

    const catalogRes = await pastor.agent.get('/api/indicators/catalog').expect(200);
    const treinamentosId = catalogRes.body.pillars[0].items[0].id as string;

    // Set goal = 2 actions for Treinamentos Ano 1
    await pastor.agent
      .put(`/api/goals/${treinamentosId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ targetValue: 2 })
      .expect(200);

    // Create 2 planned actions on the same date/time/responsible to test conflict detection
    const a1Res = await pastor.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Treinamento Anciãos',
        status: 'PLANNED',
        startDate: '2027-04-10',
        startTime: '15:00',
        customLocation: 'IASD Central',
        responsibleUserId: pastor.userId,
        objective: 'Capacitar anciãos',
      })
      .expect(201);
    const action1Id = a1Res.body.action.id as string;

    await pastor.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Treinamento Diáconos',
        status: 'PLANNED',
        startDate: '2027-04-10',
        startTime: '15:00',
        customLocation: 'IASD Norte',
        responsibleUserId: pastor.userId,
        objective: 'Capacitar diáconos',
      })
      .expect(201);

    // Before completing: dashboard Liderança = 0%, calendar reports PERSON conflict
    const dashBefore = await pastor.agent.get('/api/dashboard?yearIndex=1').expect(200);
    expect(dashBefore.body.pillars[0].averagePercent).toBe(0);

    const calBefore = await pastor.agent.get('/api/calendar/events').expect(200);
    expect(calBefore.body.events).toHaveLength(2);
    expect(calBefore.body.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(calBefore.body.conflicts[0].type).toBe('PERSON');

    // Moving to DONE WITHOUT actualDate MUST fail (400 ACTUAL_DATE_REQUIRED)
    await pastor.agent
      .post(`/api/kanban/actions/${action1Id}/move`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ status: 'DONE' })
      .expect(400);

    // ACCEPTANCE CRITERION: Move action1 to DONE with actualDate -> updates Dashboard (50%) & Calendar!
    await pastor.agent
      .post(`/api/kanban/actions/${action1Id}/move`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        status: 'DONE',
        actualDate: '2027-04-12',
        actualParticipants: 38,
        actualResult: 'Todos os anciãos capacitados',
        learnings: 'Ótima participação',
      })
      .expect(200);

    const dashAfterDone = await pastor.agent.get('/api/dashboard?yearIndex=1').expect(200);
    expect(dashAfterDone.body.pillars[0].averagePercent).toBe(50);

    const calAfterDone = await pastor.agent.get('/api/calendar/events').expect(200);
    const ev1 = calAfterDone.body.events.find(
      (e: { entityId: string }) => e.entityId === action1Id
    );
    expect(ev1.status).toBe('DONE');
    expect(ev1.start).toContain('2027-04-12');
    // Conflict resolved since action1 is now on 2027-04-12!
    expect(calAfterDone.body.conflicts).toHaveLength(0);

    // Reopen action1 back to PLANNED -> Dashboard recalculates back to 0%!
    await pastor.agent
      .post(`/api/kanban/actions/${action1Id}/move`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ status: 'PLANNED' })
      .expect(200);

    const dashAfterReopen = await pastor.agent.get('/api/dashboard?yearIndex=1').expect(200);
    expect(dashAfterReopen.body.pillars[0].averagePercent).toBe(0);

    // Reschedule via calendar API
    await pastor.agent
      .patch('/api/calendar/reschedule')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        eventType: 'ACTION',
        id: action1Id,
        newDate: '2027-04-20',
        newTime: '19:30',
      })
      .expect(200);

    const calAfterReschedule = await pastor.agent.get('/api/calendar/events').expect(200);
    const movedEv = calAfterReschedule.body.events.find(
      (e: { entityId: string }) => e.entityId === action1Id
    );
    expect(movedEv.start).toBe('2027-04-20T19:30:00');
  });
});
