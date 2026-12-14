import { Router } from 'express';
import { z } from 'zod';
import {
  ActionStatus,
  AssignmentRole,
  AssignmentTargetType,
  MeasurementType,
  MembershipRole,
  NumberMode,
  OccurrenceStatus,
  RecurrenceFrequency,
} from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import { calculateProjectProgress, calculateReadiness } from './indicators.helpers.js';
import { calculateItemProgress, computePartialActionsCredit } from '../goals/goals.calc.js';
import { syncConversationParticipantsForIndicatorYear } from '../messages/messages.service.js';

export const indicatorsRouter = Router();

indicatorsRouter.use(requireAuth);

const createCustomIndicatorSchema = z.object({
  pillarId: z.string().uuid('Selecione um indicador principal válido.'),
  name: z.string().trim().min(2, 'Informe o nome do item.').max(140),
  measurementType: z.enum(['ACTIONS', 'RECURRENT', 'CONSTRUCTION', 'PERCENTAGE', 'NUMBER']),
  numberMode: z.enum(['ACCUMULATED', 'TOTAL']).nullable().optional(),
});

const updateIndicatorConfigSchema = z.object({
  active: z.boolean().optional(),
  measurementType: z
    .enum(['ACTIONS', 'RECURRENT', 'CONSTRUCTION', 'PERCENTAGE', 'NUMBER'])
    .optional(),
  numberMode: z.enum(['ACCUMULATED', 'TOTAL']).nullable().optional(),
  customName: z.string().trim().min(2).max(140).nullable().optional(),
});

const ministryAreaSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da área ou ministério.').max(100),
});

const annualReviewSchema = z.object({
  reviewDate: dateOnlySchema.nullable().optional(),
  participants: z.string().trim().max(500).nullable().optional(),
  assessment: z.string().trim().max(4000).nullable().optional(),
  nextSteps: z.string().trim().max(4000).nullable().optional(),
  completed: z.boolean().default(false),
});

const updateIndicatorYearSchema = z.object({
  notes: z.string().trim().max(4000).nullable().optional(),
  recurrenceFrequency: z.enum(['WEEKLY', 'BIWEEKLY', 'MONTHLY']).nullable().optional(),
  recurrenceDayOfWeek: z.coerce.number().int().min(0).max(6).nullable().optional(),
  recurrenceDayOfMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
  assignments: z
    .array(
      z.object({
        userId: z.string().uuid(),
        role: z.enum(['OWNER', 'PARTICIPANT']).default('PARTICIPANT'),
      })
    )
    .optional(),
});

export async function getOrCreateIndicatorYear(params: {
  districtId: string;
  indicatorId: string;
  yearIndex: number;
  initialYear: number;
}) {
  const calendarYear = params.initialYear + (params.yearIndex - 1);
  return prisma.indicatorYear.upsert({
    where: {
      districtId_indicatorId_yearIndex: {
        districtId: params.districtId,
        indicatorId: params.indicatorId,
        yearIndex: params.yearIndex,
      },
    },
    update: { calendarYear },
    create: {
      districtId: params.districtId,
      indicatorId: params.indicatorId,
      yearIndex: params.yearIndex,
      calendarYear,
    },
  });
}

indicatorsRouter.get('/catalog', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const includeInactive = req.query.includeInactive === 'true';

    const [pillars, indicators, configs, indicatorYears, ministryAreas, memberships, annualReviews] =
      await Promise.all([
        prisma.pillar.findMany({ orderBy: { sortOrder: 'asc' } }),
        prisma.indicator.findMany({
          where: {
            OR: [{ districtId: null }, { districtId: district.id }],
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        }),
        prisma.districtIndicatorConfig.findMany({
          where: { districtId: district.id },
        }),
        prisma.indicatorYear.findMany({
          where: { districtId: district.id },
          include: {
            actions: {
              where: { deletedAt: null },
              select: {
                id: true,
                title: true,
                status: true,
                startDate: true,
                steps: {
                  orderBy: { sortOrder: 'asc' },
                  select: { id: true, title: true, completed: true },
                },
              },
              orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
            },
            constructionProjects: {
              where: { deletedAt: null, active: true },
              include: { stages: true },
            },
            occurrences: {
              select: { id: true, status: true },
            },
            goal: {
              include: {
                entries: { orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }] },
                milestones: { orderBy: { month: 'asc' } },
              },
            },
          },
        }),
        prisma.ministryArea.findMany({
          where: {
            active: true,
            OR: [{ districtId: null }, { districtId: district.id }],
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        prisma.membership.findMany({
          where: { districtId: district.id, active: true },
          include: {
            user: { select: { id: true, name: true, email: true, avatarPath: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.annualReview.findMany({
          where: { districtId: district.id },
          orderBy: { yearIndex: 'asc' },
        }),
      ]);

    const configMap = new Map(configs.map((c) => [c.indicatorId, c]));
    const yearMap = new Map<string, (typeof indicatorYears)[number]>();
    for (const iy of indicatorYears) {
      yearMap.set(`${iy.indicatorId}:${iy.yearIndex}`, iy);
    }

    const years = [1, 2, 3, 4].map((yearIndex) => ({
      yearIndex,
      calendarYear: district.initialYear + (yearIndex - 1),
      label: `Ano ${yearIndex} (${district.initialYear + (yearIndex - 1)})`,
    }));

    const pillarsWithItems = pillars.map((pillar) => {
      const items = indicators
        .filter((ind) => ind.pillarId === pillar.id)
        .map((ind) => {
          const cfg = configMap.get(ind.id);
          const effectiveActive = cfg ? cfg.active : ind.active;
          const effectiveType = cfg?.measurementType ?? ind.measurementType;
          const effectiveNumberMode =
            effectiveType === MeasurementType.NUMBER
              ? (cfg?.numberMode ?? ind.numberMode ?? NumberMode.ACCUMULATED)
              : null;
          const effectiveName = cfg?.customName || ind.name;

          const yearSummaries = years.map((y) => {
            const iy = yearMap.get(`${ind.id}:${y.yearIndex}`);
            const actions = iy?.actions ?? [];
            const nonCancelledActions = actions.filter((a) => a.status !== ActionStatus.CANCELLED);
            const plannedActions = actions.filter(
              (a) => a.status !== ActionStatus.IDEA && a.status !== ActionStatus.CANCELLED
            );
            const doneActions = actions.filter((a) => a.status === ActionStatus.DONE);
            const projects = iy?.constructionProjects ?? [];
            const occurrences = iy?.occurrences ?? [];
            const doneOccurrences = occurrences.filter((o) => o.status === OccurrenceStatus.DONE);
            const plannedOccurrences = occurrences.filter(
              (o) => o.status !== OccurrenceStatus.CANCELLED
            );
            const goal = iy?.goal ?? null;
            const entries = goal?.entries ?? [];
            const entriesSum = entries.reduce((sum, e) => sum + e.value, 0);
            const latestEntryValue = entries.length > 0 ? entries[0].value : null;

            const progress = calculateItemProgress({
              measurementType: effectiveType,
              numberMode: effectiveNumberMode,
              calendarYear: y.calendarYear,
              weight: goal?.weight ?? 1,
              targetValue: goal?.targetValue ?? null,
              baselineValue: goal?.baselineValue ?? null,
              previousPeriodValue: goal?.previousPeriodValue ?? null,
              doneActionsCount: doneActions.length,
              plannedActionsCount: plannedActions.length,
              partialActionsCredit: computePartialActionsCredit(actions),
              entriesSum,
              entriesCount: entries.length,
              latestEntryValue,
              doneOccurrencesCount: doneOccurrences.length,
              plannedOccurrencesCount: plannedOccurrences.length,
              activeProjectsProgress: projects.map((p) => calculateProjectProgress(p.stages)),
              milestones: goal?.milestones ?? [],
            });

            return {
              yearIndex: y.yearIndex,
              calendarYear: y.calendarYear,
              totalActions: nonCancelledActions.length,
              plannedActions: plannedActions.length,
              doneActions: doneActions.length,
              totalProjects: projects.length,
              totalOccurrences: occurrences.length,
              doneOccurrences: doneOccurrences.length,
              hasGoal: goal?.targetValue !== null && goal?.targetValue !== undefined,
              targetValue: goal?.targetValue ?? null,
              currentValue: progress.currentValue,
              progressPercent: progress.clampedProgressPercent,
              farol: progress.farol,
              justification: goal?.justification ?? null,
              actionPreviews: nonCancelledActions.map((a) => ({
                id: a.id,
                title: a.title,
                status: a.status,
                startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
                stepsDone: a.steps.filter((s) => s.completed).length,
                stepsTotal: a.steps.length,
                steps: a.steps,
              })),
            };
          });

          return {
            id: ind.id,
            pillarId: ind.pillarId,
            code: ind.code,
            name: effectiveName,
            defaultName: ind.name,
            sortOrder: ind.sortOrder,
            measurementType: effectiveType,
            numberMode: effectiveNumberMode,
            isSystemDefault: ind.isSystemDefault,
            active: effectiveActive,
            yearSummaries,
          };
        })
        .filter((item) => includeInactive || item.active);

      return {
        id: pillar.id,
        code: pillar.code,
        name: pillar.name,
        sortOrder: pillar.sortOrder,
        colorLight: pillar.colorLight,
        colorDark: pillar.colorDark,
        items,
      };
    });

    const reviewMap = new Map(annualReviews.map((r) => [r.yearIndex, r]));
    const formattedReviews = years.map((y) => {
      const rev = reviewMap.get(y.yearIndex);
      return {
        yearIndex: y.yearIndex,
        calendarYear: y.calendarYear,
        reviewDate: rev?.reviewDate ? rev.reviewDate.toISOString().slice(0, 10) : null,
        participants: rev?.participants ?? '',
        assessment: rev?.assessment ?? '',
        nextSteps: rev?.nextSteps ?? '',
        completed: rev?.completed ?? false,
      };
    });

    res.json({
      initialYear: district.initialYear,
      years,
      pillars: pillarsWithItems,
      ministryAreas: ministryAreas.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        isSystemDefault: a.isSystemDefault,
      })),
      districtMembers: memberships.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        avatarUrl: m.user.avatarPath ? `/api/profile/avatar/${m.user.id}` : null,
      })),
      annualReviews: formattedReviews,
    });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.post('/', requireAdmin, async (req, res, next) => {
  try {
    const input = createCustomIndicatorSchema.parse(req.body);
    const { district, user } = req.auth!;

    const pillar = await prisma.pillar.findUnique({ where: { id: input.pillarId } });
    if (!pillar) {
      throw new AppError(404, 'Indicador principal não encontrado.', 'PILLAR_NOT_FOUND');
    }

    const lastSort = await prisma.indicator.aggregate({
      where: { pillarId: pillar.id },
      _max: { sortOrder: true },
    });

    const slug = `${district.id.slice(0, 8)}-${Date.now()}`;
    const created = await prisma.indicator.create({
      data: {
        pillarId: pillar.id,
        districtId: district.id,
        code: `custom-${slug}`,
        name: input.name,
        sortOrder: (lastSort._max.sortOrder ?? 100) + 1,
        measurementType: input.measurementType as MeasurementType,
        numberMode:
          input.measurementType === 'NUMBER'
            ? ((input.numberMode ?? 'ACCUMULATED') as NumberMode)
            : null,
        isSystemDefault: false,
        active: true,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CUSTOM_INDICATOR_CREATED',
      entityType: 'indicator',
      entityId: created.id,
      afterData: {
        pillarName: pillar.name,
        name: created.name,
        measurementType: created.measurementType,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ indicator: created });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.patch('/pillars/:pillarId', requireAdmin, async (req, res, next) => {
  try {
    const pillarId = String(req.params.pillarId);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 120) {
      throw new AppError(400, 'Informe um nome válido para a ênfase (2 a 120 caracteres).', 'INVALID_NAME');
    }
    const existing = await prisma.pillar.findUnique({ where: { id: pillarId } });
    if (!existing) {
      throw new AppError(404, 'Ênfase não encontrada.', 'PILLAR_NOT_FOUND');
    }
    const updated = await prisma.pillar.update({
      where: { id: pillarId },
      data: { name },
    });
    const { district, user } = req.auth!;
    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'PILLAR_RENAMED',
      entityType: 'pillar',
      entityId: pillarId,
      beforeData: { name: existing.name },
      afterData: { name: updated.name },
      ipAddress: getClientIp(req),
    });
    res.json({ pillar: updated });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.patch('/:indicatorId/config', requireAdmin, async (req, res, next) => {
  try {
    const input = updateIndicatorConfigSchema.parse(req.body);
    const { district, user } = req.auth!;
    const indicatorId = String(req.params.indicatorId);

    const indicator = await prisma.indicator.findFirst({
      where: {
        id: indicatorId,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
    });

    if (!indicator) {
      throw new AppError(404, 'Item de indicador não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const nextType = (input.measurementType as MeasurementType | undefined) ?? undefined;
    const config = await prisma.districtIndicatorConfig.upsert({
      where: {
        districtId_indicatorId: {
          districtId: district.id,
          indicatorId: indicator.id,
        },
      },
      update: {
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(nextType !== undefined ? { measurementType: nextType } : {}),
        ...(input.numberMode !== undefined
          ? { numberMode: input.numberMode as NumberMode | null }
          : {}),
        ...(input.customName !== undefined ? { customName: input.customName } : {}),
      },
      create: {
        districtId: district.id,
        indicatorId: indicator.id,
        active: input.active ?? true,
        measurementType: nextType ?? indicator.measurementType,
        numberMode:
          input.numberMode !== undefined
            ? (input.numberMode as NumberMode | null)
            : indicator.numberMode,
        customName: input.customName ?? null,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'INDICATOR_CONFIG_UPDATED',
      entityType: 'indicator',
      entityId: indicator.id,
      afterData: {
        active: config.active,
        measurementType: config.measurementType,
        numberMode: config.numberMode,
        customName: config.customName,
      },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Configuração do item atualizada.', config });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.get('/areas', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const areas = await prisma.ministryArea.findMany({
      where: {
        active: true,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    res.json({ areas });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.post('/areas', requireAdmin, async (req, res, next) => {
  try {
    const input = ministryAreaSchema.parse(req.body);
    const { district, user } = req.auth!;

    const created = await prisma.ministryArea.create({
      data: {
        districtId: district.id,
        code: `area-${district.id.slice(0, 8)}-${Date.now()}`,
        name: input.name,
        sortOrder: 100,
        isSystemDefault: false,
        active: true,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'MINISTRY_AREA_CREATED',
      entityType: 'ministry_area',
      entityId: created.id,
      afterData: { name: created.name },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ area: created });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.delete('/areas/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.ministryArea.findFirst({
      where: { id, districtId: district.id, isSystemDefault: false },
    });

    if (!existing) {
      throw new AppError(404, 'Área personalizada não encontrada.', 'AREA_NOT_FOUND');
    }

    await prisma.ministryArea.update({
      where: { id: existing.id },
      data: { active: false },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'MINISTRY_AREA_REMOVED',
      entityType: 'ministry_area',
      entityId: existing.id,
      beforeData: { name: existing.name },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Área removida.' });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.get('/annual-reviews', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const reviews = await prisma.annualReview.findMany({
      where: { districtId: district.id },
      orderBy: { yearIndex: 'asc' },
    });
    const map = new Map(reviews.map((r) => [r.yearIndex, r]));
    const formatted = [1, 2, 3, 4].map((yearIndex) => {
      const r = map.get(yearIndex);
      const calendarYear = district.initialYear + (yearIndex - 1);
      return {
        yearIndex,
        calendarYear,
        reviewDate: r?.reviewDate ? r.reviewDate.toISOString().slice(0, 10) : null,
        participants: r?.participants ?? '',
        assessment: r?.assessment ?? '',
        nextSteps: r?.nextSteps ?? '',
        completed: r?.completed ?? false,
      };
    });
    res.json({ annualReviews: formatted });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.put('/annual-reviews/:yearIndex', requireAdmin, async (req, res, next) => {
  try {
    const yearIndex = Number(req.params.yearIndex);
    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido. Informe um valor entre 1 e 4.', 'INVALID_YEAR');
    }

    const input = annualReviewSchema.parse(req.body);
    const { district, user } = req.auth!;
    const calendarYear = district.initialYear + (yearIndex - 1);

    const saved = await prisma.annualReview.upsert({
      where: {
        districtId_yearIndex: {
          districtId: district.id,
          yearIndex,
        },
      },
      update: {
        calendarYear,
        reviewDate: input.reviewDate ? new Date(`${input.reviewDate}T00:00:00.000Z`) : null,
        participants: input.participants ?? null,
        assessment: input.assessment ?? null,
        nextSteps: input.nextSteps ?? null,
        completed: input.completed,
        updatedById: user.id,
      },
      create: {
        districtId: district.id,
        yearIndex,
        calendarYear,
        reviewDate: input.reviewDate ? new Date(`${input.reviewDate}T00:00:00.000Z`) : null,
        participants: input.participants ?? null,
        assessment: input.assessment ?? null,
        nextSteps: input.nextSteps ?? null,
        completed: input.completed,
        updatedById: user.id,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ANNUAL_REVIEW_SAVED',
      entityType: 'annual_review',
      entityId: saved.id,
      afterData: { yearIndex, calendarYear, completed: saved.completed },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: `Acompanhamento anual do Ano ${yearIndex} (${calendarYear}) salvo.`,
      review: {
        yearIndex: saved.yearIndex,
        calendarYear: saved.calendarYear,
        reviewDate: saved.reviewDate ? saved.reviewDate.toISOString().slice(0, 10) : null,
        participants: saved.participants ?? '',
        assessment: saved.assessment ?? '',
        nextSteps: saved.nextSteps ?? '',
        completed: saved.completed,
      },
    });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.get('/:indicatorId/years/:yearIndex', async (req, res, next) => {
  try {
    const { district, membership } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido. Selecione de Ano 1 a Ano 4.', 'INVALID_YEAR');
    }

    const indicator = await prisma.indicator.findFirst({
      where: {
        id: indicatorId,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
      include: { pillar: true },
    });

    if (!indicator) {
      throw new AppError(404, 'Item não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const config = await prisma.districtIndicatorConfig.findUnique({
      where: {
        districtId_indicatorId: { districtId: district.id, indicatorId: indicator.id },
      },
    });

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    const isAdmin = membership.role !== MembershipRole.VIEWER;
    const includeDeleted = isAdmin && req.query.includeDeleted === 'true';
    const trashCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [actions, templates, projects, occurrences, itemAssignments, goal] = await Promise.all([
      prisma.action.findMany({
        where: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
          ...(includeDeleted
            ? { OR: [{ deletedAt: null }, { deletedAt: { gte: trashCutoff } }] }
            : { deletedAt: null }),
        },
        include: {
          ministryArea: { select: { id: true, name: true } },
          church: { select: { id: true, name: true, city: true } },
          responsibleUser: { select: { id: true, name: true } },
          churches: { include: { church: { select: { id: true, name: true } } } },
          steps: { orderBy: { sortOrder: 'asc' } },
          checklistItems: {
            include: { responsibleUser: { select: { id: true, name: true } } },
            orderBy: { sortOrder: 'asc' },
          },
          assignments: {
            include: { user: { select: { id: true, name: true } } },
          },
          attachments: {
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: [{ deletedAt: 'asc' }, { startDate: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.action.findMany({
        where: { districtId: district.id, isTemplate: true, deletedAt: null },
        select: {
          id: true,
          title: true,
          ministryArea: { select: { name: true } },
          objective: true,
        },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.constructionProject.findMany({
        where: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
          ...(includeDeleted
            ? { OR: [{ deletedAt: null }, { deletedAt: { gte: trashCutoff } }] }
            : { deletedAt: null }),
        },
        include: {
          church: { select: { id: true, name: true } },
          stages: { orderBy: { sortOrder: 'asc' } },
          attachments: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: [{ deletedAt: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.actionOccurrence.findMany({
        where: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
        },
        orderBy: [{ scheduledDate: 'asc' }, { sortOrder: 'asc' }],
      }),
      prisma.assignment.findMany({
        where: {
          districtId: district.id,
          targetType: AssignmentTargetType.INDICATOR_YEAR,
          indicatorYearId: indicatorYear.id,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      prisma.goal.findUnique({
        where: { indicatorYearId: indicatorYear.id },
        include: {
          entries: { orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }] },
          milestones: { orderBy: { month: 'asc' } },
        },
      }),
    ]);

    const effectiveType = config?.measurementType ?? indicator.measurementType;
    const effectiveNumberMode =
      effectiveType === MeasurementType.NUMBER
        ? (config?.numberMode ?? indicator.numberMode ?? NumberMode.ACCUMULATED)
        : null;

    const activeActions = actions.filter((a) => !a.deletedAt);
    const activeProjects = projects.filter((p) => !p.deletedAt && p.active);
    const entries = goal?.entries ?? [];
    const progress = calculateItemProgress({
      measurementType: effectiveType,
      numberMode: effectiveNumberMode,
      calendarYear: indicatorYear.calendarYear,
      weight: goal?.weight ?? 1,
      targetValue: goal?.targetValue ?? null,
      baselineValue: goal?.baselineValue ?? null,
      previousPeriodValue: goal?.previousPeriodValue ?? null,
      doneActionsCount: activeActions.filter((a) => a.status === ActionStatus.DONE).length,
      plannedActionsCount: activeActions.filter(
        (a) => a.status !== ActionStatus.IDEA && a.status !== ActionStatus.CANCELLED
      ).length,
      partialActionsCredit: computePartialActionsCredit(activeActions),
      entriesSum: entries.reduce((sum, e) => sum + e.value, 0),
      entriesCount: entries.length,
      latestEntryValue: entries.length > 0 ? entries[0].value : null,
      doneOccurrencesCount: occurrences.filter((o) => o.status === OccurrenceStatus.DONE).length,
      plannedOccurrencesCount: occurrences.filter((o) => o.status !== OccurrenceStatus.CANCELLED)
        .length,
      activeProjectsProgress: activeProjects.map((p) => calculateProjectProgress(p.stages)),
      milestones: goal?.milestones ?? [],
    });

    res.json({
      progress,
      indicator: {
        id: indicator.id,
        code: indicator.code,
        name: config?.customName || indicator.name,
        measurementType: effectiveType,
        numberMode: effectiveNumberMode,
        active: config ? config.active : indicator.active,
        pillar: {
          id: indicator.pillar.id,
          code: indicator.pillar.code,
          name: indicator.pillar.name,
          colorLight: indicator.pillar.colorLight,
          colorDark: indicator.pillar.colorDark,
        },
      },
      indicatorYear: {
        id: indicatorYear.id,
        yearIndex: indicatorYear.yearIndex,
        calendarYear: indicatorYear.calendarYear,
        notes: indicatorYear.notes ?? '',
        recurrenceFrequency: indicatorYear.recurrenceFrequency,
        recurrenceDayOfWeek: indicatorYear.recurrenceDayOfWeek,
        recurrenceDayOfMonth: indicatorYear.recurrenceDayOfMonth,
        assignments: itemAssignments.map((a) => ({
          id: a.id,
          userId: a.userId,
          userName: a.user.name,
          role: a.role,
        })),
      },
      years: [1, 2, 3, 4].map((idx) => ({
        yearIndex: idx,
        calendarYear: district.initialYear + (idx - 1),
      })),
      actions: actions.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        isTemplate: a.isTemplate,
        ministryAreaId: a.ministryAreaId,
        ministryAreaName: a.ministryArea?.name ?? null,
        targetAudience: a.targetAudience,
        expectedPeople: a.expectedPeople,
        participatingChurches: a.churches.map((c) => c.church),
        startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
        endDate: a.endDate ? a.endDate.toISOString().slice(0, 10) : null,
        isDateConfirmed: a.isDateConfirmed,
        startTime: a.startTime,
        recurrenceNote: a.recurrenceNote,
        churchId: a.churchId,
        churchName: a.church?.name ?? null,
        customLocation: a.customLocation,
        address: a.address,
        onlineLink: a.onlineLink,
        responsibleUserId: a.responsibleUserId,
        responsibleUserName: a.responsibleUser?.name ?? null,
        responsibleExternalName: a.responsibleExternalName,
        externalTeam: a.externalTeam,
        guestName: a.guestName,
        durationValue: a.durationValue,
        durationUnit: a.durationUnit,
        objective: a.objective,
        expectedResult: a.expectedResult,
        budgetPlannedCents: a.budgetPlannedCents,
        budgetSpentCents: a.budgetSpentCents,
        materials: a.materials,
        fundingSource: a.fundingSource,
        risksObstacles: a.risksObstacles,
        planB: a.planB,
        observations: a.observations,
        actualDate: a.actualDate ? a.actualDate.toISOString().slice(0, 10) : null,
        actualParticipants: a.actualParticipants,
        actualResult: a.actualResult,
        learnings: a.learnings,
        cancelReason: a.cancelReason,
        cancelledAt: a.cancelledAt ? a.cancelledAt.toISOString() : null,
        deletedAt: a.deletedAt ? a.deletedAt.toISOString() : null,
        steps: a.steps.map((s) => ({
          id: s.id,
          title: s.title,
          responsibleName: s.responsibleName,
          dueDate: s.dueDate ? s.dueDate.toISOString().slice(0, 10) : null,
          completed: s.completed,
        })),
        checklistItems: a.checklistItems.map((c) => ({
          id: c.id,
          title: c.title,
          responsibleUserId: c.responsibleUserId,
          responsibleUserName: c.responsibleUser?.name ?? null,
          responsibleExternalName: c.responsibleExternalName,
          dueDate: c.dueDate ? c.dueDate.toISOString().slice(0, 10) : null,
          resolved: c.resolved,
        })),
        readiness: calculateReadiness(a.checklistItems),
        assignments: a.assignments.map((asgn) => ({
          id: asgn.id,
          userId: asgn.userId,
          userName: asgn.user.name,
          role: asgn.role,
        })),
        attachments: a.attachments.map((att) => ({
          id: att.id,
          originalName: att.originalName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          downloadUrl: `/api/actions/attachments/${att.id}`,
          createdAt: att.createdAt.toISOString(),
        })),
      })),
      templates,
      constructionProjects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        city: p.city,
        churchId: p.churchId,
        churchName: p.church?.name ?? null,
        budgetPlannedCents: p.budgetPlannedCents,
        budgetSpentCents: p.budgetSpentCents,
        notes: p.notes,
        active: p.active,
        deletedAt: p.deletedAt ? p.deletedAt.toISOString() : null,
        progressPercent: calculateProjectProgress(p.stages),
        stages: p.stages.map((s) => ({
          id: s.id,
          name: s.name,
          weightPercent: s.weightPercent,
          progressPercent: s.progressPercent,
          completed: s.completed,
          notes: s.notes,
        })),
        attachments: p.attachments.map((att) => ({
          id: att.id,
          originalName: att.originalName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          downloadUrl: `/api/actions/attachments/${att.id}`,
          createdAt: att.createdAt.toISOString(),
        })),
      })),
      occurrences: occurrences.map((o) => ({
        id: o.id,
        title: o.title,
        scheduledDate: o.scheduledDate.toISOString().slice(0, 10),
        actualDate: o.actualDate ? o.actualDate.toISOString().slice(0, 10) : null,
        status: o.status,
        participantsCount: o.participantsCount,
        notes: o.notes,
      })),
    });
  } catch (err) {
    next(err);
  }
});

indicatorsRouter.patch('/:indicatorId/years/:yearIndex', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido.', 'INVALID_YEAR');
    }

    const input = updateIndicatorYearSchema.parse(req.body);
    const indicator = await prisma.indicator.findFirst({
      where: {
        id: indicatorId,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
    });
    if (!indicator) {
      throw new AppError(404, 'Item não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    await prisma.$transaction(async (tx) => {
      await tx.indicatorYear.update({
        where: { id: indicatorYear.id },
        data: {
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.recurrenceFrequency !== undefined
            ? { recurrenceFrequency: input.recurrenceFrequency as RecurrenceFrequency | null }
            : {}),
          ...(input.recurrenceDayOfWeek !== undefined
            ? { recurrenceDayOfWeek: input.recurrenceDayOfWeek }
            : {}),
          ...(input.recurrenceDayOfMonth !== undefined
            ? { recurrenceDayOfMonth: input.recurrenceDayOfMonth }
            : {}),
        },
      });

      if (input.assignments !== undefined) {
        // Validate all tagged users belong to this district
        const userIds = Array.from(new Set(input.assignments.map((a) => a.userId)));
        if (userIds.length > 0) {
          const validMembers = await tx.membership.findMany({
            where: { districtId: district.id, active: true, userId: { in: userIds } },
            select: { userId: true },
          });
          if (validMembers.length !== userIds.length) {
            throw new AppError(
              400,
              'Só é possível marcar usuários ativos do mesmo distrito.',
              'INVALID_ASSIGNMENT_USER'
            );
          }
        }

        await tx.assignment.deleteMany({
          where: {
            districtId: district.id,
            targetType: AssignmentTargetType.INDICATOR_YEAR,
            indicatorYearId: indicatorYear.id,
          },
        });

        for (const asgn of input.assignments) {
          await tx.assignment.create({
            data: {
              districtId: district.id,
              userId: asgn.userId,
              targetType: AssignmentTargetType.INDICATOR_YEAR,
              indicatorYearId: indicatorYear.id,
              role: asgn.role as AssignmentRole,
              assignedById: user.id,
            },
          });
        }
      }
    });

    if (input.assignments !== undefined) {
      await syncConversationParticipantsForIndicatorYear(district.id, indicatorYear.id);
    }

    res.json({ message: 'Dados do item no ano atualizados com sucesso.' });
  } catch (err) {
    next(err);
  }
});
