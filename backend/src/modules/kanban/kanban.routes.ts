import { Router } from 'express';
import { z } from 'zod';
import { ActionStatus, OccurrenceStatus } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import { isActionOverdue } from '../calendar/calendar.helpers.js';
import {
  calculateReadiness,
  validatePlannedActionRequirements,
} from '../indicators/indicators.helpers.js';

export const kanbanRouter = Router();

kanbanRouter.use(requireAuth);

const moveActionSchema = z.object({
  status: z.enum(['IDEA', 'PLANNED', 'IN_PROGRESS', 'WAITING', 'DONE']),
  actualDate: dateOnlySchema.nullable().optional(),
  actualParticipants: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  actualResult: z.string().trim().max(2000).nullable().optional(),
  learnings: z.string().trim().max(2000).nullable().optional(),
});

const moveOccurrenceSchema = z.object({
  status: z.enum(['PLANNED', 'DONE']),
  actualDate: dateOnlySchema.nullable().optional(),
  participantsCount: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

kanbanRouter.get('/', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const pillarCode = typeof req.query.pillarCode === 'string' ? req.query.pillarCode.trim() : '';
    const indicatorId = typeof req.query.indicatorId === 'string' ? req.query.indicatorId.trim() : '';
    const yearIndex = req.query.yearIndex ? Number(req.query.yearIndex) : undefined;
    const churchId = typeof req.query.churchId === 'string' ? req.query.churchId.trim() : '';
    const ministryAreaId =
      typeof req.query.ministryAreaId === 'string' ? req.query.ministryAreaId.trim() : '';
    const responsibleUserId =
      typeof req.query.responsibleUserId === 'string' ? req.query.responsibleUserId.trim() : '';
    const dueFilter = typeof req.query.dueFilter === 'string' ? req.query.dueFilter.trim() : '';
    const includeCancelled = req.query.includeCancelled === 'true';

    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    const in7Days = new Date(todayStart.getTime() + 7 * 86_400_000);
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));

    const [actions, occurrences] = await Promise.all([
      prisma.action.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          ...(includeCancelled ? {} : { status: { not: ActionStatus.CANCELLED } }),
          ...(ministryAreaId ? { ministryAreaId } : {}),
          ...(responsibleUserId
            ? {
                OR: [
                  { responsibleUserId },
                  { assignments: { some: { userId: responsibleUserId } } },
                ],
              }
            : {}),
          ...(churchId
            ? {
                OR: [{ churchId }, { churches: { some: { churchId } } }],
              }
            : {}),
          indicatorYear: {
            ...(yearIndex && Number.isInteger(yearIndex) ? { yearIndex } : {}),
            ...(indicatorId ? { indicatorId } : {}),
            ...(pillarCode ? { indicator: { pillar: { code: pillarCode } } } : {}),
          },
        },
        include: {
          indicatorYear: {
            include: {
              indicator: { include: { pillar: true } },
            },
          },
          ministryArea: { select: { id: true, name: true } },
          church: { select: { id: true, name: true } },
          responsibleUser: { select: { id: true, name: true } },
          checklistItems: { select: { title: true, resolved: true } },
          assignments: { include: { user: { select: { id: true, name: true } } } },
        },
        orderBy: [{ startDate: 'asc' }, { updatedAt: 'desc' }],
      }),
      // Include occurrences when not filtered by ministryArea/church/responsible (since occurrences are item-year level)
      !ministryAreaId && !churchId && !responsibleUserId
        ? prisma.actionOccurrence.findMany({
            where: {
              districtId: district.id,
              ...(includeCancelled ? {} : { status: { not: OccurrenceStatus.CANCELLED } }),
              indicatorYear: {
                ...(yearIndex && Number.isInteger(yearIndex) ? { yearIndex } : {}),
                ...(indicatorId ? { indicatorId } : {}),
                ...(pillarCode ? { indicator: { pillar: { code: pillarCode } } } : {}),
              },
            },
            include: {
              indicatorYear: {
                include: {
                  indicator: { include: { pillar: true } },
                },
              },
            },
            orderBy: { scheduledDate: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    function matchesDueFilter(status: string, date: Date | null): boolean {
      if (!dueFilter) return true;
      if (dueFilter === 'noDate') return !date;
      if (!date) return false;
      if (dueFilter === 'overdue') {
        return status !== 'DONE' && status !== 'CANCELLED' && status !== 'IDEA' && date < todayStart;
      }
      if (dueFilter === 'next7') {
        return date >= todayStart && date <= in7Days;
      }
      if (dueFilter === 'thisMonth') {
        return date >= todayStart && date <= monthEnd;
      }
      return true;
    }

    // Compute unread messages per action ONLY where the logged-in user is a participant
    const userActionConversations = await prisma.conversation.findMany({
      where: {
        districtId: district.id,
        actionId: { in: actions.map((a) => a.id) },
        participants: { some: { userId: user.id } },
      },
      include: {
        reads: { where: { userId: user.id } },
        messages: {
          where: { deletedAt: null, senderId: { not: user.id } },
          select: { createdAt: true },
        },
      },
    });
    const unreadByActionId = new Map<string, number>();
    for (const conv of userActionConversations) {
      if (!conv.actionId) continue;
      const lastRead = conv.reads[0]?.lastReadAt ?? new Date(0);
      const count = conv.messages.filter((m) => m.createdAt > lastRead).length;
      unreadByActionId.set(conv.actionId, count);
    }

    const actionCards = actions
      .filter((a) => matchesDueFilter(a.status, a.startDate))
      .map((a) => ({
        id: a.id,
        kind: 'ACTION' as const,
        title: a.title,
        status: a.status,
        pillarCode: a.indicatorYear.indicator.pillar.code,
        pillarName: a.indicatorYear.indicator.pillar.name,
        colorLight: a.indicatorYear.indicator.pillar.colorLight,
        colorDark: a.indicatorYear.indicator.pillar.colorDark,
        indicatorId: a.indicatorYear.indicatorId,
        indicatorName: a.indicatorYear.indicator.name,
        yearIndex: a.indicatorYear.yearIndex,
        calendarYear: a.indicatorYear.calendarYear,
        ministryAreaName: a.ministryArea?.name ?? null,
        churchName: a.church?.name ?? null,
        location: a.church?.name || a.customLocation || a.onlineLink || null,
        startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
        actualDate: a.actualDate ? a.actualDate.toISOString().slice(0, 10) : null,
        startTime: a.startTime,
        responsibleName: a.responsibleUser?.name || a.responsibleExternalName || null,
        assignees: a.assignments.map((asgn) => asgn.user.name),
        readiness: calculateReadiness(a.checklistItems),
        isOverdue: isActionOverdue(a.status, a.startDate, now),
        unreadMessagesCount: unreadByActionId.get(a.id) ?? 0,
        cancelReason: a.cancelReason,
        actualParticipants: a.actualParticipants,
        actualResult: a.actualResult,
        learnings: a.learnings,
      }));

    const occurrenceCards = occurrences
      .filter((o) => matchesDueFilter(o.status, o.scheduledDate))
      .map((o) => ({
        id: o.id,
        kind: 'OCCURRENCE' as const,
        title: o.title,
        status: o.status === OccurrenceStatus.DONE ? 'DONE' : o.status === OccurrenceStatus.CANCELLED ? 'CANCELLED' : 'PLANNED',
        pillarCode: o.indicatorYear.indicator.pillar.code,
        pillarName: o.indicatorYear.indicator.pillar.name,
        colorLight: o.indicatorYear.indicator.pillar.colorLight,
        colorDark: o.indicatorYear.indicator.pillar.colorDark,
        indicatorId: o.indicatorYear.indicatorId,
        indicatorName: o.indicatorYear.indicator.name,
        yearIndex: o.indicatorYear.yearIndex,
        calendarYear: o.indicatorYear.calendarYear,
        ministryAreaName: 'Recorrente',
        churchName: null,
        location: null,
        startDate: o.scheduledDate.toISOString().slice(0, 10),
        actualDate: o.actualDate ? o.actualDate.toISOString().slice(0, 10) : null,
        startTime: null,
        responsibleName: null,
        assignees: [],
        readiness: { total: 0, resolved: 0, pending: 0, percentage: 100, missingTitles: [] },
        isOverdue: o.status === OccurrenceStatus.PLANNED && o.scheduledDate < todayStart,
        unreadMessagesCount: 0,
        cancelReason: null,
        actualParticipants: o.participantsCount,
        actualResult: null,
        learnings: o.notes,
      }));

    res.json({
      cards: [...actionCards, ...occurrenceCards],
    });
  } catch (err) {
    next(err);
  }
});

kanbanRouter.post('/actions/:id/move', requireAdmin, async (req, res, next) => {
  try {
    const input = moveActionSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    const nextStatus = input.status as ActionStatus;

    if (nextStatus === ActionStatus.DONE) {
      if (!input.actualDate) {
        throw new AppError(
          400,
          'Para marcar como Realizado, informe a data real de realização.',
          'ACTUAL_DATE_REQUIRED'
        );
      }
    } else if (nextStatus !== ActionStatus.IDEA) {
      const planCheck = validatePlannedActionRequirements({
        status: nextStatus,
        startDate: existing.startDate,
        responsibleUserId: existing.responsibleUserId,
        responsibleExternalName: existing.responsibleExternalName,
        churchId: existing.churchId,
        customLocation: existing.customLocation,
        onlineLink: existing.onlineLink,
        objective: existing.objective,
      });
      if (!planCheck.valid) {
        throw new AppError(
          400,
          `Para mover para "${nextStatus}", preencha antes: ${planCheck.missingFields.join(', ')}.`,
          'PLANNED_FIELDS_REQUIRED',
          { missingFields: planCheck.missingFields }
        );
      }
    }

    const actualDateUtc = input.actualDate ? new Date(`${input.actualDate}T00:00:00.000Z`) : null;
    const isReopening = existing.status === ActionStatus.DONE && nextStatus !== ActionStatus.DONE;

    const updated = await prisma.action.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        ...(nextStatus === ActionStatus.DONE
          ? {
              actualDate: actualDateUtc,
              startDate: existing.startDate ?? actualDateUtc,
              ...(input.actualParticipants !== undefined
                ? { actualParticipants: input.actualParticipants }
                : {}),
              ...(input.actualResult !== undefined ? { actualResult: input.actualResult } : {}),
              ...(input.learnings !== undefined ? { learnings: input.learnings } : {}),
            }
          : isReopening
            ? { actualDate: null }
            : {}),
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: nextStatus === ActionStatus.DONE ? 'ACTION_COMPLETED' : isReopening ? 'ACTION_REOPENED' : 'ACTION_MOVED',
      entityType: 'action',
      entityId: updated.id,
      beforeData: { status: existing.status },
      afterData: {
        status: updated.status,
        actualDate: updated.actualDate ? updated.actualDate.toISOString().slice(0, 10) : null,
      },
      ipAddress: getClientIp(req),
    });

    res.json({
      message:
        nextStatus === ActionStatus.DONE
          ? 'Ação marcada como Realizada! Painel e agenda atualizados.'
          : isReopening
            ? 'Ação reaberta e indicadores recalculados.'
            : 'Situação da ação atualizada.',
      action: updated,
    });
  } catch (err) {
    next(err);
  }
});

kanbanRouter.post('/occurrences/:id/move', requireAdmin, async (req, res, next) => {
  try {
    const input = moveOccurrenceSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.actionOccurrence.findFirst({
      where: { id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Encontro recorrente não encontrado.', 'OCCURRENCE_NOT_FOUND');
    }

    const nextStatus = input.status as OccurrenceStatus;
    if (nextStatus === OccurrenceStatus.DONE && !input.actualDate) {
      throw new AppError(
        400,
        'Informe a data real para marcar o encontro como Realizado.',
        'ACTUAL_DATE_REQUIRED'
      );
    }

    const updated = await prisma.actionOccurrence.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        actualDate:
          nextStatus === OccurrenceStatus.DONE && input.actualDate
            ? new Date(`${input.actualDate}T00:00:00.000Z`)
            : null,
        ...(input.participantsCount !== undefined
          ? { participantsCount: input.participantsCount }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'OCCURRENCE_MOVED',
      entityType: 'action_occurrence',
      entityId: updated.id,
      beforeData: { status: existing.status },
      afterData: { status: updated.status },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Encontro atualizado com sucesso.', occurrence: updated });
  } catch (err) {
    next(err);
  }
});
