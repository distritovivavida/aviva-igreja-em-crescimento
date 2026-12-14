import { Router } from 'express';
import { prisma } from '../../db/prisma.js';
import { requireAuth } from '../../middleware/auth.js';

export const extrasRouter = Router();

extrasRouter.use(requireAuth);

/**
 * Global Search strictly isolated by req.auth.district.id and respecting
 * strict conversation participant privacy.
 */
extrasRouter.get('/search', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (rawQ.length < 2) {
      return res.json({
        query: rawQ,
        indicators: [],
        actions: [],
        churches: [],
        projects: [],
        conversations: [],
      });
    }

    const q = rawQ.slice(0, 100);
    const qLower = q.toLowerCase();

    const [
      allIndicators,
      configs,
      actions,
      churches,
      projects,
      conversations,
    ] = await Promise.all([
      prisma.indicator.findMany({
        where: { OR: [{ districtId: null }, { districtId: district.id }] },
        include: { pillar: { select: { code: true, name: true } } },
        orderBy: [{ sortOrder: 'asc' }],
      }),
      prisma.districtIndicatorConfig.findMany({
        where: { districtId: district.id },
      }),
      prisma.action.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { objective: { contains: q, mode: 'insensitive' } },
            { customLocation: { contains: q, mode: 'insensitive' } },
            { observations: { contains: q, mode: 'insensitive' } },
          ],
        },
        include: {
          indicatorYear: {
            include: {
              indicator: { include: { pillar: { select: { code: true, name: true } } } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 15,
      }),
      prisma.church.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
            { leaders: { contains: q, mode: 'insensitive' } },
          ],
        },
        orderBy: { name: 'asc' },
        take: 10,
      }),
      prisma.constructionProject.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
          ],
        },
        include: {
          indicatorYear: {
            include: {
              indicator: { include: { pillar: { select: { code: true, name: true } } } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
      // Strict privacy: only conversations where the logged-in user is an active participant
      prisma.conversation.findMany({
        where: {
          districtId: district.id,
          participants: { some: { userId: user.id } },
          OR: [
            {
              action: {
                title: { contains: q, mode: 'insensitive' },
              },
            },
            {
              messages: {
                some: {
                  deletedAt: null,
                  body: { contains: q, mode: 'insensitive' },
                },
              },
            },
          ],
        },
        include: {
          action: { select: { title: true } },
          indicatorYear: {
            select: {
              yearIndex: true,
              indicator: { select: { name: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
    ]);

    const configMap = new Map(configs.map((c) => [c.indicatorId, c]));
    const matchingIndicators = allIndicators
      .map((ind) => {
        const cfg = configMap.get(ind.id);
        const active = cfg ? cfg.active : ind.active;
        const name = cfg?.customName || ind.name;
        return {
          id: ind.id,
          name,
          active,
          pillarCode: ind.pillar.code,
          pillarName: ind.pillar.name,
        };
      })
      .filter(
        (ind) =>
          ind.active &&
          (ind.name.toLowerCase().includes(qLower) ||
            ind.pillarName.toLowerCase().includes(qLower))
      )
      .slice(0, 10);

    res.json({
      query: q,
      indicators: matchingIndicators,
      actions: actions.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
        indicatorId: a.indicatorYear.indicatorId,
        indicatorName: a.indicatorYear.indicator.name,
        pillarCode: a.indicatorYear.indicator.pillar.code,
        yearIndex: a.indicatorYear.yearIndex,
      })),
      churches: churches.map((c) => ({
        id: c.id,
        name: c.name,
        city: c.city,
        type: c.type,
      })),
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        city: p.city,
        indicatorId: p.indicatorYear.indicatorId,
        pillarCode: p.indicatorYear.indicator.pillar.code,
        yearIndex: p.indicatorYear.yearIndex,
      })),
      conversations: conversations.map((c) => ({
        id: c.id,
        title:
          c.action?.title ||
          (c.indicatorYear
            ? `${c.indicatorYear.indicator.name} (Ano ${c.indicatorYear.yearIndex})`
            : 'Conversa do planejamento'),
        targetType: c.targetType,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Audit Log history strictly isolated by req.auth.district.id.
 */
extrasRouter.get('/audit-logs', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const entityType =
      typeof req.query.entityType === 'string' && req.query.entityType.trim()
        ? req.query.entityType.trim()
        : undefined;
    const limitRaw = req.query.limit ? Number(req.query.limit) : 80;
    const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 80;

    const logs = await prisma.auditLog.findMany({
      where: {
        districtId: district.id,
        ...(entityType ? { entityType: { equals: entityType, mode: 'insensitive' } } : {}),
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    res.json({
      logs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        actorName: l.user?.name || l.actorLabel || 'Sistema',
        actorEmail: l.user?.email || null,
        beforeData: l.beforeData,
        afterData: l.afterData,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Guided first-steps onboarding checklist for the district & current user.
 */
extrasRouter.get('/onboarding', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;

    const [
      churchesCount,
      goalsCount,
      actionsCount,
      membersCount,
      invitationsCount,
      remindersCount,
      calendarConn,
    ] = await Promise.all([
      prisma.church.count({ where: { districtId: district.id, deletedAt: null } }),
      prisma.goal.count({ where: { districtId: district.id, targetValue: { not: null } } }),
      prisma.action.count({
        where: { districtId: district.id, deletedAt: null, status: { not: 'CANCELLED' } },
      }),
      prisma.membership.count({ where: { districtId: district.id, active: true } }),
      prisma.invitation.count({ where: { districtId: district.id, revokedAt: null } }),
      prisma.reminder.count({ where: { districtId: district.id } }),
      prisma.calendarConnection.findUnique({ where: { userId: user.id } }),
    ]);

    const steps = [
      {
        id: 'churches',
        title: 'Cadastrar igrejas e grupos do distrito',
        description: 'Registre as igrejas para dividir metas, locais de ações e relatórios por igreja.',
        completed: churchesCount > 0,
        link: '/igrejas',
        ctaLabel: 'Ir para Igrejas',
      },
      {
        id: 'goals',
        title: 'Definir metas do ciclo de 4 anos',
        description: 'Preencha linha de base, meta e estratégia em pelo menos um item da ficha.',
        completed: goalsCount > 0,
        link: '/indicadores',
        ctaLabel: 'Abrir Ficha Geral',
      },
      {
        id: 'actions',
        title: 'Planejar a primeira ação',
        description: 'Crie uma ação completa com data, responsável, objetivo e pendências.',
        completed: actionsCount > 0,
        link: '/indicadores/01-lideranca',
        ctaLabel: 'Planejar em Liderança',
      },
      {
        id: 'team',
        title: 'Convidar líderes ou secretaria',
        description: 'Convide administradores ou visualizadores para acompanhar o planejamento.',
        completed: membersCount > 1 || invitationsCount > 0,
        link: '/usuarios',
        ctaLabel: 'Gerenciar Usuários',
      },
      {
        id: 'reminders',
        title: 'Ativar lembretes automáticos ou manuais',
        description: 'Configure alertas por sistema, e-mail, WhatsApp ou Web Push.',
        completed: remindersCount > 0,
        link: '/meus-dados',
        ctaLabel: 'Configurar Lembretes',
      },
      {
        id: 'googleCalendar',
        title: 'Conectar sua Google Agenda (opcional)',
        description: 'Sincronize os compromissos em uma agenda secundária exclusiva do distrito.',
        completed: calendarConn?.status === 'CONNECTED',
        link: '/meus-dados',
        ctaLabel: 'Conectar Google Agenda',
      },
    ];

    const completedCount = steps.filter((s) => s.completed).length;

    res.json({
      completedCount,
      totalCount: steps.length,
      allDone: completedCount === steps.length,
      steps,
    });
  } catch (err) {
    next(err);
  }
});
