import { Router } from 'express';
import { z } from 'zod';
import { ActionStatus, MembershipRole, OccurrenceStatus } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import { detectCalendarConflicts, type ConflictCheckEvent } from './calendar.helpers.js';

export const calendarRouter = Router();

calendarRouter.use(requireAuth);

const rescheduleSchema = z.object({
  eventType: z.enum(['ACTION', 'OCCURRENCE']),
  id: z.string().uuid(),
  newDate: dateOnlySchema,
  newTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Horário inválido (use HH:mm).')
    .nullable()
    .optional(),
});

calendarRouter.get('/events', async (req, res, next) => {
  try {
    const { district, membership } = req.auth!;
    const isAdmin = membership.role !== MembershipRole.VIEWER;

    const pillarCode = typeof req.query.pillarCode === 'string' ? req.query.pillarCode.trim() : '';
    const indicatorId = typeof req.query.indicatorId === 'string' ? req.query.indicatorId.trim() : '';
    const yearIndex = req.query.yearIndex ? Number(req.query.yearIndex) : undefined;
    const churchId = typeof req.query.churchId === 'string' ? req.query.churchId.trim() : '';
    const ministryAreaId =
      typeof req.query.ministryAreaId === 'string' ? req.query.ministryAreaId.trim() : '';
    const responsibleUserId =
      typeof req.query.responsibleUserId === 'string' ? req.query.responsibleUserId.trim() : '';
    const includeCancelled = req.query.includeCancelled === 'true';

    const iyFilter = {
      ...(yearIndex && Number.isInteger(yearIndex) ? { yearIndex } : {}),
      ...(indicatorId ? { indicatorId } : {}),
      ...(pillarCode ? { indicator: { pillar: { code: pillarCode } } } : {}),
    };

    const [actions, occurrences, milestones, checklistDeadlines] = await Promise.all([
      prisma.action.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          OR: [{ startDate: { not: null } }, { actualDate: { not: null } }],
          ...(includeCancelled ? {} : { status: { not: ActionStatus.CANCELLED } }),
          ...(ministryAreaId ? { ministryAreaId } : {}),
          ...(responsibleUserId
            ? {
                AND: [
                  {
                    OR: [
                      { responsibleUserId },
                      { assignments: { some: { userId: responsibleUserId } } },
                    ],
                  },
                ],
              }
            : {}),
          ...(churchId
            ? {
                AND: [{ OR: [{ churchId }, { churches: { some: { churchId } } }] }],
              }
            : {}),
          indicatorYear: iyFilter,
        },
        include: {
          indicatorYear: { include: { indicator: { include: { pillar: true } } } },
          church: { select: { id: true, name: true } },
          responsibleUser: { select: { id: true, name: true } },
        },
      }),
      !ministryAreaId && !churchId && !responsibleUserId
        ? prisma.actionOccurrence.findMany({
            where: {
              districtId: district.id,
              ...(includeCancelled ? {} : { status: { not: OccurrenceStatus.CANCELLED } }),
              indicatorYear: iyFilter,
            },
            include: {
              indicatorYear: { include: { indicator: { include: { pillar: true } } } },
            },
          })
        : Promise.resolve([]),
      !ministryAreaId && !churchId && !responsibleUserId
        ? prisma.goalMilestone.findMany({
            where: {
              districtId: district.id,
              goal: { indicatorYear: iyFilter },
            },
            include: {
              goal: {
                include: {
                  indicatorYear: { include: { indicator: { include: { pillar: true } } } },
                },
              },
            },
          })
        : Promise.resolve([]),
      prisma.checklistItem.findMany({
        where: {
          districtId: district.id,
          resolved: false,
          dueDate: { not: null },
          ...(responsibleUserId ? { responsibleUserId } : {}),
          action: {
            deletedAt: null,
            status: { not: ActionStatus.CANCELLED },
            indicatorYear: iyFilter,
          },
        },
        include: {
          action: {
            include: {
              indicatorYear: { include: { indicator: { include: { pillar: true } } } },
            },
          },
        },
      }),
    ]);

    const events: Array<{
      id: string;
      entityId: string;
      eventType: 'ACTION' | 'OCCURRENCE' | 'MILESTONE' | 'CHECKLIST' | 'CHURCH_EVENT';
      title: string;
      start: string;
      end?: string;
      allDay: boolean;
      status: string;
      pillarCode: string;
      pillarName: string;
      indicatorId: string;
      indicatorName: string;
      yearIndex: number;
      colorLight: string;
      colorDark: string;
      location: string | null;
      responsibleName: string | null;
      editable: boolean;
    }> = [];

    const conflictInputs: ConflictCheckEvent[] = [];

    for (const a of actions) {
      const effectiveDate =
        a.status === ActionStatus.DONE && a.actualDate ? a.actualDate : a.startDate;
      if (!effectiveDate) continue;
      const dateStr = effectiveDate.toISOString().slice(0, 10);
      const hasTime = Boolean(a.startTime && /^\d{2}:\d{2}$/.test(a.startTime));
      const start = hasTime ? `${dateStr}T${a.startTime}:00` : dateStr;

      let end: string | undefined;
      if (!hasTime && a.endDate && a.endDate > effectiveDate) {
        // FullCalendar allDay end is exclusive (+1 day)
        const nextDay = new Date(a.endDate.getTime() + 86_400_000);
        end = nextDay.toISOString().slice(0, 10);
      }

      const location = a.church?.name || a.customLocation || a.onlineLink || null;
      const responsibleName = a.responsibleUser?.name || a.responsibleExternalName || null;

      events.push({
        id: `action-${a.id}`,
        entityId: a.id,
        eventType: 'ACTION',
        title: a.status === ActionStatus.DONE ? `✓ ${a.title}` : a.title,
        start,
        ...(end ? { end } : {}),
        allDay: !hasTime,
        status: a.status,
        pillarCode: a.indicatorYear.indicator.pillar.code,
        pillarName: a.indicatorYear.indicator.pillar.name,
        indicatorId: a.indicatorYear.indicatorId,
        indicatorName: a.indicatorYear.indicator.name,
        yearIndex: a.indicatorYear.yearIndex,
        colorLight: a.indicatorYear.indicator.pillar.colorLight,
        colorDark: a.indicatorYear.indicator.pillar.colorDark,
        location,
        responsibleName,
        editable: isAdmin && a.status !== ActionStatus.CANCELLED,
      });

      if (a.status !== ActionStatus.CANCELLED) {
        conflictInputs.push({
          id: `action-${a.id}`,
          title: a.title,
          date: dateStr,
          startTime: hasTime ? a.startTime : null,
          responsibleKey:
            a.responsibleUserId || (a.responsibleExternalName?.trim().toLowerCase() ?? null),
          responsibleLabel: responsibleName,
          locationKey: a.churchId || (a.customLocation?.trim().toLowerCase() ?? null),
          locationLabel: location,
        });
      }
    }

    for (const o of occurrences) {
      const effectiveDate =
        o.status === OccurrenceStatus.DONE && o.actualDate ? o.actualDate : o.scheduledDate;
      const dateStr = effectiveDate.toISOString().slice(0, 10);
      events.push({
        id: `occurrence-${o.id}`,
        entityId: o.id,
        eventType: 'OCCURRENCE',
        title: o.status === OccurrenceStatus.DONE ? `✓ ${o.title}` : o.title,
        start: dateStr,
        allDay: true,
        status: o.status,
        pillarCode: o.indicatorYear.indicator.pillar.code,
        pillarName: o.indicatorYear.indicator.pillar.name,
        indicatorId: o.indicatorYear.indicatorId,
        indicatorName: o.indicatorYear.indicator.name,
        yearIndex: o.indicatorYear.yearIndex,
        colorLight: o.indicatorYear.indicator.pillar.colorLight,
        colorDark: o.indicatorYear.indicator.pillar.colorDark,
        location: null,
        responsibleName: null,
        editable: isAdmin && o.status !== OccurrenceStatus.CANCELLED,
      });
    }

    for (const m of milestones) {
      const iy = m.goal.indicatorYear;
      const lastDay = new Date(Date.UTC(iy.calendarYear, m.month, 0));
      events.push({
        id: `milestone-${m.id}`,
        entityId: m.id,
        eventType: 'MILESTONE',
        title: `Marco: ${iy.indicator.name} (${m.label})`,
        start: lastDay.toISOString().slice(0, 10),
        allDay: true,
        status: 'MILESTONE',
        pillarCode: iy.indicator.pillar.code,
        pillarName: iy.indicator.pillar.name,
        indicatorId: iy.indicatorId,
        indicatorName: iy.indicator.name,
        yearIndex: iy.yearIndex,
        colorLight: iy.indicator.pillar.colorLight,
        colorDark: iy.indicator.pillar.colorDark,
        location: null,
        responsibleName: null,
        editable: false,
      });
    }

    for (const c of checklistDeadlines) {
      if (!c.dueDate) continue;
      const iy = c.action.indicatorYear;
      events.push({
        id: `checklist-${c.id}`,
        entityId: c.id,
        eventType: 'CHECKLIST',
        title: `Pendência: ${c.title}`,
        start: c.dueDate.toISOString().slice(0, 10),
        allDay: true,
        status: 'PENDING',
        pillarCode: iy.indicator.pillar.code,
        pillarName: iy.indicator.pillar.name,
        indicatorId: iy.indicatorId,
        indicatorName: iy.indicator.name,
        yearIndex: iy.yearIndex,
        colorLight: iy.indicator.pillar.colorLight,
        colorDark: iy.indicator.pillar.colorDark,
        location: null,
        responsibleName: null,
        editable: false,
      });
    }

    // Unificação bidirecional: traz também os eventos aprovados da Agenda do Viva Vida (schema public)
    if (!pillarCode && !indicatorId && !ministryAreaId && !churchId && !responsibleUserId) {
      try {
        const vivaEvents = await prisma.$queryRawUnsafe<
          Array<{
            id: string;
            titulo: string;
            inicio: string;
            fim: string;
            dia_inteiro: number;
            local_texto: string | null;
            cor: string | null;
            aviva_action_id?: string | null;
          }>
        >(
          `SELECT id, titulo, inicio, fim, dia_inteiro, local_texto, cor
           FROM public.eventos
           WHERE status = 'aprovado'
             AND COALESCE(aviva_action_id, '') = ''`
        );

        const existingActionIds = new Set(actions.map((a) => a.id));
        for (const ve of vivaEvents) {
          if (ve.aviva_action_id && existingActionIds.has(ve.aviva_action_id)) continue;
          const startDateStr = String(ve.inicio || '').slice(0, 10);
          if (!startDateStr) continue;
          const isAllDay = Boolean(ve.dia_inteiro);
          const startVal = isAllDay ? startDateStr : String(ve.inicio || startDateStr);
          let endVal: string | undefined;
          const endDateStr = String(ve.fim || '').slice(0, 10);
          if (isAllDay && endDateStr && endDateStr > startDateStr) {
            const nextDay = new Date(`${endDateStr}T00:00:00.000Z`);
            nextDay.setUTCDate(nextDay.getUTCDate() + 1);
            endVal = nextDay.toISOString().slice(0, 10);
          } else if (!isAllDay && ve.fim) {
            endVal = String(ve.fim);
          }

          const evColor = (ve.cor && ve.cor.startsWith('#') ? ve.cor : '#1B4332');
          events.push({
            id: `vivavida-${ve.id}`,
            entityId: ve.id,
            eventType: 'CHURCH_EVENT',
            title: ve.titulo,
            start: startVal,
            ...(endVal ? { end: endVal } : {}),
            allDay: isAllDay,
            status: 'APPROVED',
            pillarCode: 'vivavida',
            pillarName: 'Agenda Viva Vida',
            indicatorId: '',
            indicatorName: 'Evento da Igreja',
            yearIndex: 1,
            colorLight: evColor,
            colorDark: evColor,
            location: ve.local_texto || null,
            responsibleName: null,
            editable: false,
          });
        }
      } catch {
        // Ignora silenciosamente se o schema public.eventos não existir (ex: testes isolados)
      }
    }

    const conflicts = detectCalendarConflicts(conflictInputs);

    res.json({ events, conflicts });
  } catch (err) {
    next(err);
  }
});

calendarRouter.patch('/reschedule', requireAdmin, async (req, res, next) => {
  try {
    const input = rescheduleSchema.parse(req.body);
    const { district, user } = req.auth!;
    const nextDate = new Date(`${input.newDate}T00:00:00.000Z`);

    if (input.eventType === 'ACTION') {
      const existing = await prisma.action.findFirst({
        where: { id: input.id, districtId: district.id, deletedAt: null },
      });
      if (!existing) {
        throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
      }

      let shiftedEndDate = existing.endDate;
      if (existing.startDate && existing.endDate) {
        const deltaMs = nextDate.getTime() - existing.startDate.getTime();
        shiftedEndDate = new Date(existing.endDate.getTime() + deltaMs);
      }

      const updated = await prisma.action.update({
        where: { id: existing.id },
        data: {
          ...(existing.status === ActionStatus.DONE
            ? { actualDate: nextDate }
            : { startDate: nextDate, endDate: shiftedEndDate }),
          ...(input.newTime !== undefined ? { startTime: input.newTime } : {}),
        },
      });

      await recordAuditLog({
        districtId: district.id,
        userId: user.id,
        actorLabel: user.name,
        action: 'ACTION_RESCHEDULED',
        entityType: 'action',
        entityId: updated.id,
        beforeData: {
          startDate: existing.startDate?.toISOString().slice(0, 10) ?? null,
          startTime: existing.startTime,
        },
        afterData: {
          newDate: input.newDate,
          newTime: updated.startTime,
        },
        ipAddress: getClientIp(req),
      });

      res.json({ message: 'Ação reagendada na agenda com sucesso.' });
      return;
    }

    const occ = await prisma.actionOccurrence.findFirst({
      where: { id: input.id, districtId: district.id },
    });
    if (!occ) {
      throw new AppError(404, 'Encontro recorrente não encontrado.', 'OCCURRENCE_NOT_FOUND');
    }

    await prisma.actionOccurrence.update({
      where: { id: occ.id },
      data:
        occ.status === OccurrenceStatus.DONE
          ? { actualDate: nextDate }
          : { scheduledDate: nextDate },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'OCCURRENCE_RESCHEDULED',
      entityType: 'action_occurrence',
      entityId: occ.id,
      afterData: { newDate: input.newDate },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Encontro reagendado com sucesso.' });
  } catch (err) {
    next(err);
  }
});
