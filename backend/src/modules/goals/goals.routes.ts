import { Router } from 'express';
import { z } from 'zod';
import { MeasurementType, NumberMode } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import { getOrCreateIndicatorYear } from '../indicators/indicators.routes.js';
import { validateChurchTargetsSum } from './goals.calc.js';

export const goalsRouter = Router();

goalsRouter.use(requireAuth);

const upsertGoalSchema = z.object({
  baselineValue: z.coerce.number().finite().nullable().optional(),
  baselineSource: z.string().trim().max(240).nullable().optional(),
  previousPeriodValue: z.coerce.number().finite().min(0).nullable().optional(),
  targetValue: z.coerce.number().finite().min(0).nullable().optional(),
  justification: z.string().trim().max(2000).nullable().optional(),
  weight: z.coerce.number().positive().max(100).default(1),
  monitorUserId: z.string().uuid().nullable().optional(),
  monitorName: z.string().trim().max(140).nullable().optional(),
  monitorFrequency: z.string().trim().max(120).nullable().optional(),
  resourcesNeeded: z.string().trim().max(2000).nullable().optional(),
  obstacles: z.string().trim().max(2000).nullable().optional(),
  planB: z.string().trim().max(2000).nullable().optional(),
  whatIsMissing: z.string().trim().max(2000).nullable().optional(),
  proofMethod: z.string().trim().max(1000).nullable().optional(),
  churchTargets: z
    .array(
      z.object({
        churchId: z.string().uuid(),
        targetValue: z.coerce.number().finite().min(0),
      })
    )
    .optional(),
  milestones: z
    .array(
      z.object({
        month: z.coerce.number().int().min(1).max(12),
        label: z.string().trim().min(1).max(60),
        expectedValue: z.coerce.number().finite().min(0),
      })
    )
    .optional(),
  strategies: z
    .array(
      z.object({
        title: z.string().trim().min(2, 'Informe a estratégia.').max(240),
        description: z.string().trim().max(1000).nullable().optional(),
        actionIds: z.array(z.string().uuid()).optional(),
      })
    )
    .optional(),
});

const createEntrySchema = z.object({
  churchId: z.string().uuid().nullable().optional(),
  entryDate: dateOnlySchema,
  value: z.coerce.number().finite(),
  note: z.string().trim().max(500).nullable().optional(),
});

async function resolveIndicatorWithConfig(districtId: string, indicatorId: string) {
  const indicator = await prisma.indicator.findFirst({
    where: {
      id: indicatorId,
      OR: [{ districtId: null }, { districtId }],
    },
    include: { pillar: true },
  });
  if (!indicator) {
    throw new AppError(404, 'Item de indicador não encontrado.', 'INDICATOR_NOT_FOUND');
  }
  const cfg = await prisma.districtIndicatorConfig.findUnique({
    where: { districtId_indicatorId: { districtId, indicatorId: indicator.id } },
  });
  const effectiveType = cfg?.measurementType ?? indicator.measurementType;
  const effectiveNumberMode =
    effectiveType === MeasurementType.NUMBER
      ? (cfg?.numberMode ?? indicator.numberMode ?? NumberMode.ACCUMULATED)
      : null;

  return { indicator, effectiveType, effectiveNumberMode };
}

goalsRouter.get('/:indicatorId/years/:yearIndex', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido (use de 1 a 4).', 'INVALID_YEAR');
    }

    const { indicator, effectiveType, effectiveNumberMode } = await resolveIndicatorWithConfig(
      district.id,
      indicatorId
    );

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    const goal = await prisma.goal.findUnique({
      where: { indicatorYearId: indicatorYear.id },
      include: {
        monitorUser: { select: { id: true, name: true } },
        churchTargets: { include: { church: { select: { id: true, name: true } } } },
        milestones: { orderBy: { month: 'asc' } },
        strategies: {
          orderBy: { sortOrder: 'asc' },
          include: {
            actions: { include: { action: { select: { id: true, title: true, status: true } } } },
          },
        },
        entries: {
          orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          include: {
            church: { select: { id: true, name: true } },
            createdBy: { select: { id: true, name: true } },
          },
        },
      },
    });

    res.json({
      indicatorId: indicator.id,
      pillarCode: indicator.pillar.code,
      isFinancePillar: indicator.pillar.code === '03-financas',
      measurementType: effectiveType,
      numberMode: effectiveNumberMode,
      yearIndex,
      calendarYear: indicatorYear.calendarYear,
      goal: goal
        ? {
            id: goal.id,
            baselineValue: goal.baselineValue,
            baselineSource: goal.baselineSource,
            previousPeriodValue: goal.previousPeriodValue,
            targetValue: goal.targetValue,
            justification: goal.justification,
            weight: goal.weight,
            monitorUserId: goal.monitorUserId,
            monitorUserName: goal.monitorUser?.name ?? null,
            monitorName: goal.monitorName,
            monitorFrequency: goal.monitorFrequency,
            resourcesNeeded: goal.resourcesNeeded,
            obstacles: goal.obstacles,
            planB: goal.planB,
            whatIsMissing: goal.whatIsMissing,
            proofMethod: goal.proofMethod,
            churchTargets: goal.churchTargets.map((ct) => ({
              churchId: ct.churchId,
              churchName: ct.church.name,
              targetValue: ct.targetValue,
            })),
            milestones: goal.milestones.map((m) => ({
              month: m.month,
              label: m.label,
              expectedValue: m.expectedValue,
            })),
            strategies: goal.strategies.map((s) => ({
              id: s.id,
              title: s.title,
              description: s.description,
              actions: s.actions.map((sa) => sa.action),
            })),
            entries: goal.entries.map((e) => ({
              id: e.id,
              churchId: e.churchId,
              churchName: e.church?.name ?? null,
              entryDate: e.entryDate.toISOString().slice(0, 10),
              value: e.value,
              note: e.note,
              authorName: e.createdBy.name,
              createdAt: e.createdAt.toISOString(),
            })),
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

goalsRouter.patch('/:indicatorId/years/:yearIndex/quick-target', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido (use de 1 a 4).', 'INVALID_YEAR');
    }

    const quickSchema = z.object({
      targetValue: z.coerce.number().finite().min(0).nullable(),
      baselineValue: z.coerce.number().finite().nullable().optional(),
      justification: z.string().trim().max(2000).nullable().optional(),
    });
    const input = quickSchema.parse(req.body);
    const { indicator } = await resolveIndicatorWithConfig(district.id, indicatorId);

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    const saved = await prisma.goal.upsert({
      where: { indicatorYearId: indicatorYear.id },
      update: {
        targetValue: input.targetValue,
        ...(input.baselineValue !== undefined ? { baselineValue: input.baselineValue } : {}),
        ...(input.justification !== undefined ? { justification: input.justification } : {}),
      },
      create: {
        districtId: district.id,
        indicatorYearId: indicatorYear.id,
        targetValue: input.targetValue,
        baselineValue: input.baselineValue ?? null,
        justification: input.justification ?? null,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'GOAL_QUICK_SAVED',
      entityType: 'goal',
      entityId: saved.id,
      afterData: {
        indicatorName: indicator.name,
        yearIndex,
        targetValue: saved.targetValue,
      },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: 'Meta salva rapidamente.',
      goalId: saved.id,
      targetValue: saved.targetValue,
    });
  } catch (err) {
    next(err);
  }
});

goalsRouter.put('/:indicatorId/years/:yearIndex', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido (use de 1 a 4).', 'INVALID_YEAR');
    }

    const input = upsertGoalSchema.parse(req.body);
    const { indicator, effectiveType } = await resolveIndicatorWithConfig(district.id, indicatorId);

    // Numeric church targets sum validation
    if (
      effectiveType === MeasurementType.NUMBER &&
      input.churchTargets &&
      input.churchTargets.length > 0 &&
      input.targetValue !== null &&
      input.targetValue !== undefined
    ) {
      const sumCheck = validateChurchTargetsSum(input.targetValue, input.churchTargets);
      if (!sumCheck.valid) {
        throw new AppError(
          400,
          `A soma das metas por igreja (${sumCheck.sum}) deve fechar exatamente com a meta total do distrito (${input.targetValue}).`,
          'CHURCH_TARGETS_SUM_MISMATCH'
        );
      }
    }

    // Validate church IDs belong to this district
    if (input.churchTargets && input.churchTargets.length > 0) {
      const uniqueChurchIds = Array.from(new Set(input.churchTargets.map((c) => c.churchId)));
      const foundChurches = await prisma.church.findMany({
        where: { districtId: district.id, deletedAt: null, id: { in: uniqueChurchIds } },
        select: { id: true },
      });
      if (foundChurches.length !== uniqueChurchIds.length) {
        throw new AppError(400, 'Selecione apenas igrejas ativas deste distrito.', 'INVALID_CHURCH');
      }
    }

    // Validate monitor user belongs to district
    if (input.monitorUserId) {
      const mem = await prisma.membership.findFirst({
        where: { districtId: district.id, userId: input.monitorUserId, active: true },
      });
      if (!mem) {
        throw new AppError(400, 'Responsável pelo acompanhamento inválido.', 'INVALID_USER');
      }
    }

    // Validate linked strategy actions belong to this district
    const linkedActionIds = Array.from(
      new Set((input.strategies ?? []).flatMap((s) => s.actionIds ?? []))
    );
    if (linkedActionIds.length > 0) {
      const foundActions = await prisma.action.findMany({
        where: { districtId: district.id, deletedAt: null, id: { in: linkedActionIds } },
        select: { id: true },
      });
      if (foundActions.length !== linkedActionIds.length) {
        throw new AppError(400, 'Vincule apenas ações pertencentes a este distrito.', 'INVALID_ACTION');
      }
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    const saved = await prisma.$transaction(async (tx) => {
      const goal = await tx.goal.upsert({
        where: { indicatorYearId: indicatorYear.id },
        update: {
          baselineValue: input.baselineValue ?? null,
          baselineSource: input.baselineSource ?? null,
          previousPeriodValue: input.previousPeriodValue ?? null,
          targetValue: input.targetValue ?? null,
          justification: input.justification ?? null,
          weight: input.weight,
          monitorUserId: input.monitorUserId ?? null,
          monitorName: input.monitorName ?? null,
          monitorFrequency: input.monitorFrequency ?? null,
          resourcesNeeded: input.resourcesNeeded ?? null,
          obstacles: input.obstacles ?? null,
          planB: input.planB ?? null,
          whatIsMissing: input.whatIsMissing ?? null,
          proofMethod: input.proofMethod ?? null,
        },
        create: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
          baselineValue: input.baselineValue ?? null,
          baselineSource: input.baselineSource ?? null,
          previousPeriodValue: input.previousPeriodValue ?? null,
          targetValue: input.targetValue ?? null,
          justification: input.justification ?? null,
          weight: input.weight,
          monitorUserId: input.monitorUserId ?? null,
          monitorName: input.monitorName ?? null,
          monitorFrequency: input.monitorFrequency ?? null,
          resourcesNeeded: input.resourcesNeeded ?? null,
          obstacles: input.obstacles ?? null,
          planB: input.planB ?? null,
          whatIsMissing: input.whatIsMissing ?? null,
          proofMethod: input.proofMethod ?? null,
        },
      });

      if (input.churchTargets !== undefined) {
        await tx.goalChurchTarget.deleteMany({ where: { goalId: goal.id } });
        if (input.churchTargets.length > 0) {
          await tx.goalChurchTarget.createMany({
            data: input.churchTargets.map((ct) => ({
              districtId: district.id,
              goalId: goal.id,
              churchId: ct.churchId,
              targetValue: ct.targetValue,
            })),
          });
        }
      }

      if (input.milestones !== undefined) {
        await tx.goalMilestone.deleteMany({ where: { goalId: goal.id } });
        if (input.milestones.length > 0) {
          await tx.goalMilestone.createMany({
            data: input.milestones.map((m) => ({
              districtId: district.id,
              goalId: goal.id,
              month: m.month,
              label: m.label,
              expectedValue: m.expectedValue,
            })),
          });
        }
      }

      if (input.strategies !== undefined) {
        await tx.strategy.deleteMany({ where: { goalId: goal.id } });
        for (let idx = 0; idx < input.strategies.length; idx++) {
          const st = input.strategies[idx];
          const createdStrategy = await tx.strategy.create({
            data: {
              districtId: district.id,
              goalId: goal.id,
              title: st.title,
              description: st.description ?? null,
              sortOrder: idx + 1,
            },
          });
          if (st.actionIds && st.actionIds.length > 0) {
            await tx.strategyAction.createMany({
              data: Array.from(new Set(st.actionIds)).map((actionId) => ({
                strategyId: createdStrategy.id,
                actionId,
              })),
            });
          }
        }
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'GOAL_SAVED',
          entityType: 'goal',
          entityId: goal.id,
          afterData: {
            indicatorName: indicator.name,
            yearIndex,
            targetValue: goal.targetValue,
            baselineValue: goal.baselineValue,
          },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return goal;
    });

    res.json({ message: 'Meta e plano estratégico salvos com sucesso.', goalId: saved.id });
  } catch (err) {
    next(err);
  }
});

goalsRouter.post('/:indicatorId/years/:yearIndex/entries', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const indicatorId = String(req.params.indicatorId);
    const yearIndex = Number(req.params.yearIndex);

    if (!Number.isInteger(yearIndex) || yearIndex < 1 || yearIndex > 4) {
      throw new AppError(400, 'Ano inválido.', 'INVALID_YEAR');
    }

    const input = createEntrySchema.parse(req.body);
    const { indicator } = await resolveIndicatorWithConfig(district.id, indicatorId);

    if (input.churchId) {
      const ch = await prisma.church.findFirst({
        where: { id: input.churchId, districtId: district.id, deletedAt: null },
      });
      if (!ch) {
        throw new AppError(404, 'Igreja não encontrada neste distrito.', 'CHURCH_NOT_FOUND');
      }
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex,
      initialYear: district.initialYear,
    });

    let goal = await prisma.goal.findUnique({ where: { indicatorYearId: indicatorYear.id } });
    if (!goal) {
      goal = await prisma.goal.create({
        data: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
        },
      });
    }

    const entry = await prisma.goalEntry.create({
      data: {
        districtId: district.id,
        goalId: goal.id,
        churchId: input.churchId ?? null,
        entryDate: new Date(`${input.entryDate}T00:00:00.000Z`),
        value: input.value,
        note: input.note ?? null,
        createdById: user.id,
      },
      include: {
        church: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'GOAL_ENTRY_CREATED',
      entityType: 'goal_entry',
      entityId: entry.id,
      afterData: {
        indicatorName: indicator.name,
        yearIndex,
        entryDate: input.entryDate,
        value: entry.value,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      message: 'Lançamento registrado com sucesso.',
      entry: {
        id: entry.id,
        churchId: entry.churchId,
        churchName: entry.church?.name ?? null,
        entryDate: entry.entryDate.toISOString().slice(0, 10),
        value: entry.value,
        note: entry.note,
        authorName: entry.createdBy.name,
        createdAt: entry.createdAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

goalsRouter.delete('/entries/:entryId', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const entryId = String(req.params.entryId);

    const existing = await prisma.goalEntry.findFirst({
      where: { id: entryId, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Lançamento não encontrado.', 'ENTRY_NOT_FOUND');
    }

    await prisma.goalEntry.delete({ where: { id: existing.id } });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'GOAL_ENTRY_DELETED',
      entityType: 'goal_entry',
      entityId: existing.id,
      beforeData: { value: existing.value },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Lançamento removido.' });
  } catch (err) {
    next(err);
  }
});
