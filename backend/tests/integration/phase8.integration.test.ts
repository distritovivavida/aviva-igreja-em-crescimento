import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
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
  await prisma.calendarEvent.deleteMany();
  await prisma.calendarConnection.deleteMany();
  await prisma.messageRead.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.reminderDelivery.deleteMany();
  await prisma.reminder.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.goalMilestone.deleteMany();
  await prisma.goalChurchTarget.deleteMany();
  await prisma.strategyAction.deleteMany();
  await prisma.strategy.deleteMany();
  await prisma.goalEntry.deleteMany();
  await prisma.goal.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.projectStage.deleteMany();
  await prisma.constructionProject.deleteMany();
  await prisma.actionOccurrence.deleteMany();
  await prisma.checklistItem.deleteMany();
  await prisma.actionStep.deleteMany();
  await prisma.actionChurch.deleteMany();
  await prisma.action.deleteMany();
  await prisma.annualReview.deleteMany();
  await prisma.indicatorYear.deleteMany();
  await prisma.districtIndicatorConfig.deleteMany();
  await prisma.indicator.deleteMany({ where: { isSystemDefault: false } });
  await prisma.ministryArea.deleteMany({ where: { isSystemDefault: false } });
  await prisma.church.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.session.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 8 — Integration tests (Official 6x4 PDF, Period PDF/Excel, Global Search, Audit, Onboarding)', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await cleanTestData();
    clearTestEmailOutbox();
  });

  afterAll(async () => {
    await cleanTestData();
    await prisma.$disconnect();
  });

  it('generates valid PDF & Excel matching live numbers, isolates global search & reports by district, and exposes audit/onboarding', async () => {
    const pA = await registerAndLoginPastor({
      name: 'Pastor Relatório A',
      email: 'pastor.relatorio.a@adventistas.org',
      password: 'SenhaRelatorio!2026',
      districtName: 'Distrito Campo Grande Central',
    });

    const pB = await registerAndLoginPastor({
      name: 'Pastor Relatório B',
      email: 'pastor.relatorio.b@adventistas.org',
      password: 'SenhaRelatorio!2026',
      districtName: 'Distrito Dourados Sul',
    });

    // District A: Church + Goal + Action (DONE) + Annual Review
    const chARes = await pA.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pA.csrfToken)
      .send({ name: 'IASD Central MS', type: 'CHURCH', city: 'Campo Grande', memberCount: 320 })
      .expect(201);
    const churchAId = chARes.body.church.id as string;

    // District B: Church + Secret Action
    const chBRes = await pB.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pB.csrfToken)
      .send({ name: 'IASD Segredo Dourados', type: 'CHURCH', city: 'Dourados', memberCount: 180 })
      .expect(201);
    const churchBId = chBRes.body.church.id as string;

    const trainingsInd = await prisma.indicator.findUniqueOrThrow({
      where: { code: '01-treinamentos' },
    });

    // Create 2 planned actions in District A (1 DONE => 50%)
    const a1 = await pA.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pA.csrfToken)
      .send({
        indicatorId: trainingsInd.id,
        yearIndex: 1,
        title: 'Treinamento Distrital de Anciãos',
        status: 'DONE',
        startDate: '2027-03-10',
        churchId: churchAId,
        responsibleUserId: pA.userId,
        objective: 'Capacitar todos os anciãos do distrito',
        budgetPlannedCents: 150000,
        budgetSpentCents: 120000,
      })
      .expect(201);

    await pA.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pA.csrfToken)
      .send({
        indicatorId: trainingsInd.id,
        yearIndex: 1,
        title: 'Treinamento de Sonoplastia',
        status: 'PLANNED',
        startDate: '2027-05-15',
        churchId: churchAId,
        responsibleUserId: pA.userId,
        objective: 'Qualificar equipes de áudio',
      })
      .expect(201);

    // Save goal target = 2 for Trainings Year 1
    await pA.agent
      .put(`/api/goals/${trainingsInd.id}/years/1`)
      .set('X-CSRF-Token', pA.csrfToken)
      .send({ targetValue: 2, justification: 'Dois grandes treinamentos no ano' })
      .expect(200);

    // Save Annual Review Year 1
    await pA.agent
      .put('/api/indicators/annual-reviews/1')
      .set('X-CSRF-Token', pA.csrfToken)
      .send({
        reviewDate: '2027-11-20',
        participants: 'Pastor e Departamental ASM',
        assessment: 'Bom ritmo nas metas',
        completed: true,
      })
      .expect(200);

    // District B secret action
    await pB.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pB.csrfToken)
      .send({
        indicatorId: trainingsInd.id,
        yearIndex: 1,
        title: 'Ação Confidencial Distrito B',
        status: 'PLANNED',
        startDate: '2027-04-01',
        churchId: churchBId,
        responsibleUserId: pB.userId,
        objective: 'Somente distrito B',
      })
      .expect(201);

    // 1. Report Summary matches live Dashboard numbers
    const [dashRes, summaryRes] = await Promise.all([
      pA.agent.get('/api/dashboard?yearIndex=1').expect(200),
      pA.agent.get('/api/reports/summary?yearIndex=1').expect(200),
    ]);
    expect(summaryRes.body.overallPercent).toBe(dashRes.body.overallPercent);
    expect(summaryRes.body.district.name).toBe('Distrito Campo Grande Central');
    expect(summaryRes.body.pillars).toHaveLength(6);
    expect(summaryRes.body.annualReviews[0].completed).toBe(true);

    // Cross-district church filter must return 404
    await pA.agent.get(`/api/reports/summary?yearIndex=1&churchId=${churchBId}`).expect(404);

    // 2. Official 6x4 Sheet PDF returns valid binary PDF
    const sheetPdfRes = await pA.agent
      .get('/api/reports/sheet.pdf')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(sheetPdfRes.headers['content-type']).toContain('application/pdf');
    const sheetBuf = sheetPdfRes.body as Buffer;
    expect(sheetBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(sheetBuf.length).toBeGreaterThan(2000);

    // 3. Period PDF returns valid binary PDF
    const periodPdfRes = await pA.agent
      .get('/api/reports/period.pdf?yearIndex=1')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(periodPdfRes.headers['content-type']).toContain('application/pdf');
    expect((periodPdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // 4. Period Excel (.xlsx) is readable by ExcelJS and matches live screen numbers!
    const xlsxRes = await pA.agent
      .get('/api/reports/period.xlsx?yearIndex=1')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body as Buffer);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Ficha 4 Anos',
      'Ano 1 (2027)',
      'Por Igreja',
      'Ações do Período',
    ]);

    const detailSheet = wb.getWorksheet('Ano 1 (2027)')!;
    let foundTrainings50 = false;
    detailSheet.eachRow((row) => {
      if (row.getCell(2).value === 'Treinamentos' && row.getCell(6).value === 50) {
        foundTrainings50 = true;
      }
    });
    expect(foundTrainings50).toBe(true);

    const actionsSheet = wb.getWorksheet('Ações do Período')!;
    let foundActionTitle = false;
    let leakedDistrictB = false;
    actionsSheet.eachRow((row) => {
      const title = String(row.getCell(4).value ?? '');
      if (title === 'Treinamento Distrital de Anciãos') foundActionTitle = true;
      if (title.includes('Confidencial Distrito B')) leakedDistrictB = true;
    });
    expect(foundActionTitle).toBe(true);
    expect(leakedDistrictB).toBe(false);

    // 5. Global Search: finds District A items & NEVER leaks District B
    const searchA = await pA.agent.get('/api/search?q=Treinamento').expect(200);
    expect(searchA.body.actions.some((a: { id: string }) => a.id === a1.body.action.id)).toBe(true);
    expect(searchA.body.indicators.some((i: { name: string }) => i.name === 'Treinamentos')).toBe(
      true
    );

    const searchLeak = await pA.agent.get('/api/search?q=Confidencial').expect(200);
    expect(searchLeak.body.actions).toHaveLength(0);

    const searchChurchLeak = await pA.agent.get('/api/search?q=Segredo').expect(200);
    expect(searchChurchLeak.body.churches).toHaveLength(0);

    // 6. Audit logs strictly isolated to District A
    const auditRes = await pA.agent.get('/api/audit-logs').expect(200);
    expect(auditRes.body.logs.length).toBeGreaterThan(0);
    expect(
      auditRes.body.logs.every(
        (l: { actorEmail: string | null }) =>
          l.actorEmail === null || l.actorEmail === 'pastor.relatorio.a@adventistas.org'
      )
    ).toBe(true);

    // 7. Onboarding checklist reflects real completed milestones
    const onboardRes = await pA.agent.get('/api/onboarding').expect(200);
    const stepMap = new Map(
      onboardRes.body.steps.map((s: { id: string; completed: boolean }) => [s.id, s.completed])
    );
    expect(stepMap.get('churches')).toBe(true);
    expect(stepMap.get('goals')).toBe(true);
    expect(stepMap.get('actions')).toBe(true);
    expect(stepMap.get('googleCalendar')).toBe(false);
  });
});
