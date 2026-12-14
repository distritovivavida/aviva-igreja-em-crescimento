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

  await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: params.email, password: params.password })
    .expect(200);

  return { agent, csrfToken };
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

describe('Phase 4 — Integration tests (Goals, Church split validation, Entries, Dashboard calculation)', () => {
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

  it('persists goals, enforces numeric church split sum, calculates all formulas end-to-end in dashboard', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Metas',
      email: 'pr.metas@adventistas.org',
      password: 'SenhaMetas1234!',
      districtName: 'Distrito Metas',
    });

    const catalogRes = await pastor.agent.get('/api/indicators/catalog').expect(200);
    const allItems = catalogRes.body.pillars.flatMap(
      (p: { items: Array<{ id: string; code: string }> }) => p.items
    );
    const byCode = (code: string) =>
      allItems.find((i: { code: string }) => i.code === code)!.id as string;

    // Create 2 churches
    const ch1 = (
      await pastor.agent
        .post('/api/churches')
        .set('X-CSRF-Token', pastor.csrfToken)
        .send({ name: 'IASD Norte', type: 'CHURCH', city: 'CG', memberCount: 120 })
        .expect(201)
    ).body.church.id as string;
    const ch2 = (
      await pastor.agent
        .post('/api/churches')
        .set('X-CSRF-Token', pastor.csrfToken)
        .send({ name: 'IASD Sul', type: 'CHURCH', city: 'CG', memberCount: 80 })
        .expect(201)
    ).body.church.id as string;

    const estudosId = byCode('26-estudos-biblicos'); // NUMBER ACCUMULATED
    const pgsId = byCode('25-pequenos-grupos'); // NUMBER TOTAL
    const dizimosId = byCode('06-crescimento-dizimos'); // PERCENTAGE
    const plantarId = byCode('03-igrejas-plantar'); // CONSTRUCTION
    const redeId = byCode('02-rede-discipulado'); // RECURRENT

    // 1) Church target split mismatch MUST return 400
    await pastor.agent
      .put(`/api/goals/${estudosId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        targetValue: 20,
        churchTargets: [
          { churchId: ch1, targetValue: 10 },
          { churchId: ch2, targetValue: 5 },
        ],
      })
      .expect(400);

    // Valid church split summing 20 + entry of 5 -> 25%
    await pastor.agent
      .put(`/api/goals/${estudosId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        targetValue: 20,
        justification: 'Crescimento missionário do distrito',
        churchTargets: [
          { churchId: ch1, targetValue: 12 },
          { churchId: ch2, targetValue: 8 },
        ],
      })
      .expect(200);
    await pastor.agent
      .post(`/api/goals/${estudosId}/years/1/entries`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ churchId: ch1, entryDate: '2027-03-10', value: 5, note: 'Estudos Q1' })
      .expect(201);

    // 2) NUMBER TOTAL: base 10, meta 18, atual 14 -> 50%
    await pastor.agent
      .put(`/api/goals/${pgsId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ baselineValue: 10, targetValue: 18 })
      .expect(200);
    await pastor.agent
      .post(`/api/goals/${pgsId}/years/1/entries`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ entryDate: '2027-04-01', value: 14, note: 'Contagem de PGs' })
      .expect(201);

    // 3) PERCENTAGE: anterior 100.000, atual 106.000, alvo 12% -> crescimento 6%, progresso 50%
    await pastor.agent
      .put(`/api/goals/${dizimosId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ previousPeriodValue: 100000, targetValue: 12 })
      .expect(200);
    await pastor.agent
      .post(`/api/goals/${dizimosId}/years/1/entries`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ entryDate: '2027-06-30', value: 106000, note: 'Total agregado 1º semestre' })
      .expect(201);

    // 4) CONSTRUCTION: meta 2, obra 1 = 100%, obra 2 = 50% -> 75%
    await pastor.agent
      .put(`/api/goals/${plantarId}/years/1`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ targetValue: 2 })
      .expect(200);
    await pastor.agent
      .post('/api/works/projects')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: plantarId,
        yearIndex: 1,
        name: 'Igreja A',
        city: 'CG',
        stages: [{ name: 'Completa', weightPercent: 100, progressPercent: 100, completed: true }],
      })
      .expect(201);
    await pastor.agent
      .post('/api/works/projects')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: plantarId,
        yearIndex: 1,
        name: 'Igreja B',
        city: 'CG',
        stages: [
          { name: 'Parte 1', weightPercent: 50, progressPercent: 100, completed: true },
          { name: 'Parte 2', weightPercent: 50, progressPercent: 0, completed: false },
        ],
      })
      .expect(201);

    // 5) RECURRENT: 12 encontros, 9 DONE -> 75%
    await pastor.agent
      .post('/api/works/occurrences/generate')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ indicatorId: redeId, yearIndex: 1, frequency: 'MONTHLY', dayOfMonth: 10 })
      .expect(201);
    const redeYear = await pastor.agent.get(`/api/indicators/${redeId}/years/1`).expect(200);
    for (let i = 0; i < 9; i++) {
      await pastor.agent
        .patch(`/api/works/occurrences/${redeYear.body.occurrences[i].id}`)
        .set('X-CSRF-Token', pastor.csrfToken)
        .send({ status: 'DONE' })
        .expect(200);
    }

    // Verify Dashboard API calculations
    const dashRes = await pastor.agent.get('/api/dashboard?yearIndex=1').expect(200);
    expect(dashRes.body.coverage.calculableItems).toBe(5);
    expect(dashRes.body.coverage.totalItems).toBe(27);
    expect(dashRes.body.coverage.label).toBe('baseado em 5 de 27 itens');

    const findPillar = (code: string) =>
      dashRes.body.pillars.find((p: { code: string }) => p.code === code);

    // 01 Liderança: Rede = 75%, Treinamentos without goal (excluded!) -> average 75%
    expect(findPillar('01-lideranca').averagePercent).toBe(75);
    // 02 Construção: Plantar = 75%, other 2 without goal -> average 75%
    expect(findPillar('02-construcao').averagePercent).toBe(75);
    // 03 Finanças: Dízimos = 50% (growth 6%) -> average 50%
    expect(findPillar('03-financas').averagePercent).toBe(50);
    // 06 Missionários: Estudos = 25%, PGs = 50% -> average (25 + 50)/2 = 37.5%
    expect(findPillar('06-missionarios').averagePercent).toBe(37.5);
    // Overall: average of the 4 pillars with data = (75 + 75 + 50 + 37.5) / 4 = 59.375 -> 59.4%
    expect(dashRes.body.overallPercent).toBe(59.4);
  });
});
