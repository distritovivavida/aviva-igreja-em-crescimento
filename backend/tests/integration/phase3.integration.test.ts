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

  const loginRes = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: params.email, password: params.password })
    .expect(200);

  return {
    agent,
    csrfToken,
    userId: loginRes.body.user.id as string,
    districtId: loginRes.body.district.id as string,
  };
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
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
  await prisma.indicator.deleteMany({ where: { isSystemDefault: false } });
  await prisma.ministryArea.deleteMany({ where: { isSystemDefault: false } });
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.church.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 3 — Integration tests (27 items order, 12-block actions, works, recurrences, assignments)', () => {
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

  it('returns the 6 pillars and 27 official items in exact order and saves/edits all 12 action blocks + attachments + readiness', async () => {
    const pastorA = await registerAndLoginPastor({
      name: 'Pr. Campo Grande',
      email: 'pr.cg@adventistas.org',
      password: 'SenhaPastorCG123!',
      districtName: 'Campo Grande Norte',
    });

    const pastorB = await registerAndLoginPastor({
      name: 'Pr. Outro Distrito',
      email: 'pr.outro@adventistas.org',
      password: 'SenhaPastorOutro123!',
      districtName: 'Dourados Sul',
    });

    // Verify exact 6 pillars and 27 official items order
    const catalogRes = await pastorA.agent.get('/api/indicators/catalog').expect(200);
    expect(catalogRes.body.pillars).toHaveLength(6);
    expect(catalogRes.body.pillars.map((p: { name: string }) => p.name)).toEqual([
      '01 Liderança',
      '02 Construção',
      '03 Finanças',
      '04 Relacionamento',
      '05 Novas Gerações',
      '06 Missionários',
    ]);

    const allItems = catalogRes.body.pillars.flatMap((p: { items: Array<{ id: string; name: string; code: string }> }) => p.items);
    expect(allItems).toHaveLength(27);
    expect(allItems[0].name).toBe('Treinamentos');
    expect(allItems[1].name).toBe('Rede de discipulado (quinz./mens.)');
    expect(allItems[2].name).toBe('Igrejas a plantar');
    expect(allItems[26].name).toBe('Alvo de novos discípulos');
    expect(catalogRes.body.ministryAreas).toHaveLength(16);

    const treinamentosId = allItems[0].id as string;
    const redeId = allItems[1].id as string;
    const plantarId = allItems[2].id as string;
    const sonoplastiaAreaId = catalogRes.body.ministryAreas.find(
      (a: { name: string }) => a.name === 'Sonoplastia'
    ).id as string;

    // Create a church in District A
    const churchRes = await pastorA.agent
      .post('/api/churches')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ name: 'IASD Central', type: 'CHURCH', city: 'Campo Grande', memberCount: 300 })
      .expect(201);
    const churchId = churchRes.body.church.id as string;

    // Invite a VIEWER to test assignments & Minhas ações + 403
    const inviteRes = await pastorA.agent
      .post('/api/district/invitations')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ email: 'lider.som@gmail.com', name: 'Lucas Som', role: 'VIEWER' })
      .expect(201);
    const invToken = extractToken(inviteRes.body.invitation.inviteUrl);
    const { agent: viewerAgent, csrfToken: viewerCsrf } = await createAgentWithCsrf();
    await viewerAgent
      .post('/api/auth/accept-invite')
      .set('X-CSRF-Token', viewerCsrf)
      .send({
        token: invToken,
        name: 'Lucas Som',
        password: 'SenhaViewerSom123!',
        passwordConfirmation: 'SenhaViewerSom123!',
        acceptPrivacyPolicy: true,
      })
      .expect(201);
    const viewerLogin = await viewerAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', viewerCsrf)
      .send({ email: 'lider.som@gmail.com', password: 'SenhaViewerSom123!' })
      .expect(200);
    const viewerUserId = viewerLogin.body.user.id as string;

    // Saving PLANNED without required fields MUST fail with 400
    await pastorA.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Treinamento incompleto',
        status: 'PLANNED',
      })
      .expect(400);

    // Saving IDEA requires only title, item and year
    const ideaRes = await pastorA.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Ideia inicial de capacitação',
        status: 'IDEA',
      })
      .expect(201);
    const ideaId = ideaRes.body.action.id as string;

    // Create full PLANNED action with ALL 12 question blocks
    const fullCreate = await pastorA.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Workshop Distrital de Sonoplastia',
        status: 'PLANNED',
        isTemplate: true,
        ministryAreaId: sonoplastiaAreaId,
        targetAudience: 'Operadores de áudio e vídeo',
        expectedPeople: 40,
        participatingChurchIds: [churchId],
        startDate: '2027-04-17',
        endDate: '2027-04-18',
        isDateConfirmed: true,
        startTime: '14:30',
        recurrenceNote: 'Anual',
        churchId,
        address: 'Av. Central, 100',
        onlineLink: 'https://meet.google.com/abc-defg-hij',
        responsibleUserId: pastorA.userId,
        externalTeam: 'Equipe de comunicação local',
        guestName: 'Técnico da ASM',
        durationValue: 6,
        durationUnit: 'HOURS',
        objective: 'Padronizar qualidade de áudio e transmissão em todas as igrejas',
        expectedResult: '100% das igrejas com operadores certificados',
        budgetPlannedCents: 150000,
        budgetSpentCents: 25000,
        materials: 'Mesa digital, cabos e apostilas',
        fundingSource: 'Caixa distrital',
        risksObstacles: 'Queda de energia ou internet',
        planB: 'Gravação local e gerador',
        observations: 'Confirmar lanche com as diaconisas',
        steps: [
          { title: 'Convidar palestrante', responsibleName: 'Pr. Campo Grande', dueDate: '2027-03-01', completed: true },
          { title: 'Imprimir apostilas', responsibleName: 'Secretaria', dueDate: '2027-04-10', completed: false },
        ],
        checklistItems: [
          { title: 'Reservar templo', responsibleUserId: pastorA.userId, dueDate: '2027-03-10', resolved: true },
          { title: 'Confirmar mesa de som', responsibleUserId: viewerUserId, dueDate: '2027-04-05', resolved: false },
        ],
        assignments: [{ userId: viewerUserId, role: 'PARTICIPANT' }],
      })
      .expect(201);
    const actionId = fullCreate.body.action.id as string;

    // Upload private attachment to action
    const attRes = await pastorA.agent
      .post(`/api/actions/${actionId}/attachments`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .attach('file', Buffer.from('%PDF-1.4\nApostila teste'), {
        filename: 'apostila.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const attachmentId = attRes.body.attachment.id as string;

    // District A members can download attachment; District B gets 404!
    await viewerAgent.get(`/api/actions/attachments/${attachmentId}`).expect(200);
    await pastorB.agent.get(`/api/actions/attachments/${attachmentId}`).expect(404);
    await pastorB.agent.get(`/api/actions/${actionId}`).expect(404);

    // Fetch Item-Year workspace and verify ALL fields & readiness (1/2 = 50%)
    const yearRes = await pastorA.agent
      .get(`/api/indicators/${treinamentosId}/years/1`)
      .expect(200);
    const savedAction = yearRes.body.actions.find((a: { id: string }) => a.id === actionId);
    expect(savedAction.title).toBe('Workshop Distrital de Sonoplastia');
    expect(savedAction.ministryAreaName).toBe('Sonoplastia');
    expect(savedAction.expectedPeople).toBe(40);
    expect(savedAction.budgetPlannedCents).toBe(150000);
    expect(savedAction.steps).toHaveLength(2);
    expect(savedAction.checklistItems).toHaveLength(2);
    expect(savedAction.readiness.percentage).toBe(50);
    expect(savedAction.attachments).toHaveLength(1);
    expect(yearRes.body.templates).toHaveLength(1);

    // Toggle pending checklist item -> readiness becomes 100%
    const pendingItem = savedAction.checklistItems.find((c: { resolved: boolean }) => !c.resolved);
    const toggleRes = await pastorA.agent
      .patch(`/api/actions/${actionId}/checklist/${pendingItem.id}`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ resolved: true })
      .expect(200);
    expect(toggleRes.body.readiness.percentage).toBe(100);

    // Edit action & copy to Ano 2 & cancel idea with reason & trash/restore
    await pastorA.agent
      .patch(`/api/actions/${actionId}`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ expectedPeople: 60, objective: 'Objetivo atualizado com sucesso' })
      .expect(200);

    await pastorA.agent
      .post(`/api/actions/${actionId}/duplicate`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ targetYearIndex: 2 })
      .expect(201);
    const year2Res = await pastorA.agent
      .get(`/api/indicators/${treinamentosId}/years/2`)
      .expect(200);
    expect(year2Res.body.actions).toHaveLength(1);

    await pastorA.agent
      .post(`/api/actions/${ideaId}/cancel`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ reason: 'Adiado para o próximo semestre' })
      .expect(200);

    await pastorA.agent
      .delete(`/api/actions/${ideaId}`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .expect(200);
    await pastorA.agent
      .post(`/api/actions/${ideaId}/restore`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .expect(200);

    // Tagged VIEWER sees action in "Minhas ações", but still gets 403 on write!
    const viewerMine = await viewerAgent.get('/api/actions/mine').expect(200);
    expect(viewerMine.body.actions.some((a: { id: string }) => a.id === actionId)).toBe(true);
    await viewerAgent
      .patch(`/api/actions/${actionId}`)
      .set('X-CSRF-Token', viewerCsrf)
      .send({ title: 'Tentativa viewer' })
      .expect(403);

    // Construction project (Obra): reject weights != 100%, accept 100%
    await pastorA.agent
      .post('/api/works/projects')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: plantarId,
        yearIndex: 1,
        name: 'Nova Igreja Bairro Sul',
        city: 'Campo Grande',
        stages: [{ name: 'Terreno', weightPercent: 50, progressPercent: 0 }],
      })
      .expect(400);

    const projRes = await pastorA.agent
      .post('/api/works/projects')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: plantarId,
        yearIndex: 1,
        name: 'Nova Igreja Bairro Sul',
        city: 'Campo Grande',
        budgetPlannedCents: 25000000,
      })
      .expect(201);
    expect(projRes.body.project.stages).toHaveLength(6);
    expect(projRes.body.project.progressPercent).toBe(0);

    // Recurrent occurrences: generate 12 monthly encounters and mark 1 DONE
    const genRes = await pastorA.agent
      .post('/api/works/occurrences/generate')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: redeId,
        yearIndex: 1,
        frequency: 'MONTHLY',
        dayOfMonth: 15,
      })
      .expect(201);
    expect(genRes.body.createdCount).toBe(12);

    // Re-running generate does not duplicate existing dates
    const genAgain = await pastorA.agent
      .post('/api/works/occurrences/generate')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        indicatorId: redeId,
        yearIndex: 1,
        frequency: 'MONTHLY',
        dayOfMonth: 15,
      })
      .expect(201);
    expect(genAgain.body.createdCount).toBe(0);

    // Annual review save
    await pastorA.agent
      .put('/api/indicators/annual-reviews/1')
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({
        reviewDate: '2027-11-20',
        participants: 'Pr. Campo Grande e Ministerial ASM',
        assessment: 'Ótimo avanço em liderança e PGs',
        nextSteps: 'Consolidar novas classes bíblicas',
        completed: true,
      })
      .expect(200);

    // District-specific indicator override does NOT affect District B
    await pastorA.agent
      .patch(`/api/indicators/${treinamentosId}/config`)
      .set('X-CSRF-Token', pastorA.csrfToken)
      .send({ active: false })
      .expect(200);

    const catA = await pastorA.agent.get('/api/indicators/catalog').expect(200);
    const catB = await pastorB.agent.get('/api/indicators/catalog').expect(200);
    expect(catA.body.pillars[0].items).toHaveLength(1);
    expect(catB.body.pillars[0].items).toHaveLength(2);
  });
});
