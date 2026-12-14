import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ActionStatus,
  AssignmentRole,
  AssignmentTargetType,
  AttachmentTargetType,
  DurationUnit,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import {
  calculateReadiness,
  validatePlannedActionRequirements,
} from '../indicators/indicators.helpers.js';
import { getOrCreateIndicatorYear } from '../indicators/indicators.routes.js';
import { syncConversationParticipantsForAction } from '../messages/messages.service.js';

export const actionsRouter = Router();

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_ATTACHMENT_MIMES = new Map<string, string>([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf'],
  ['text/plain', '.txt'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
]);

const uploadAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

const stepInputSchema = z.object({
  title: z.string().trim().min(1, 'Informe a etapa.').max(200),
  responsibleName: z.string().trim().max(120).nullable().optional(),
  dueDate: dateOnlySchema.nullable().optional(),
  completed: z.boolean().default(false),
});

const checklistInputSchema = z.object({
  title: z.string().trim().min(1, 'Informe a pendência.').max(200),
  responsibleUserId: z.string().uuid().nullable().optional(),
  responsibleExternalName: z.string().trim().max(120).nullable().optional(),
  dueDate: dateOnlySchema.nullable().optional(),
  resolved: z.boolean().default(false),
});

const assignmentInputSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(['OWNER', 'PARTICIPANT']).default('PARTICIPANT'),
});

const baseActionFields = {
  title: z.string().trim().min(2, 'Informe o título da ação.').max(180),
  status: z.enum(['IDEA', 'PLANNED', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED']).default('IDEA'),
  isTemplate: z.boolean().optional(),
  ministryAreaId: z.string().uuid().nullable().optional(),
  targetAudience: z.string().trim().max(240).nullable().optional(),
  expectedPeople: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  participatingChurchIds: z.array(z.string().uuid()).optional(),
  startDate: dateOnlySchema.nullable().optional(),
  endDate: dateOnlySchema.nullable().optional(),
  isDateConfirmed: z.boolean().optional(),
  startTime: z.string().trim().max(20).nullable().optional(),
  recurrenceNote: z.string().trim().max(120).nullable().optional(),
  churchId: z.string().uuid().nullable().optional(),
  customLocation: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  onlineLink: z.string().trim().max(300).nullable().optional(),
  responsibleUserId: z.string().uuid().nullable().optional(),
  responsibleExternalName: z.string().trim().max(140).nullable().optional(),
  externalTeam: z.string().trim().max(400).nullable().optional(),
  guestName: z.string().trim().max(160).nullable().optional(),
  durationValue: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  durationUnit: z.enum(['HOURS', 'DAYS', 'WEEKS']).nullable().optional(),
  objective: z.string().trim().max(2000).nullable().optional(),
  expectedResult: z.string().trim().max(2000).nullable().optional(),
  budgetPlannedCents: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  budgetSpentCents: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  materials: z.string().trim().max(2000).nullable().optional(),
  fundingSource: z.string().trim().max(200).nullable().optional(),
  risksObstacles: z.string().trim().max(2000).nullable().optional(),
  planB: z.string().trim().max(2000).nullable().optional(),
  observations: z.string().trim().max(4000).nullable().optional(),
  actualDate: dateOnlySchema.nullable().optional(),
  actualParticipants: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  actualResult: z.string().trim().max(2000).nullable().optional(),
  learnings: z.string().trim().max(2000).nullable().optional(),
  steps: z.array(stepInputSchema).optional(),
  checklistItems: z.array(checklistInputSchema).optional(),
  assignments: z.array(assignmentInputSchema).optional(),
};

const createActionSchema = z.object({
  indicatorId: z.string().uuid('Selecione um item válido.'),
  yearIndex: z.coerce.number().int().min(1).max(4),
  ...baseActionFields,
});

const updateActionSchema = z.object(baseActionFields).partial();

const duplicateActionSchema = z.object({
  targetYearIndex: z.coerce.number().int().min(1).max(4).optional(),
  targetIndicatorId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(180).optional(),
});

const cancelActionSchema = z.object({
  reason: z.string().trim().min(3, 'Informe o motivo do cancelamento.').max(500),
});

const updateChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  resolved: z.boolean().optional(),
  responsibleUserId: z.string().uuid().nullable().optional(),
  responsibleExternalName: z.string().trim().max(120).nullable().optional(),
  dueDate: dateOnlySchema.nullable().optional(),
});

function toUtcDate(dateOnly?: string | null): Date | null {
  return dateOnly ? new Date(`${dateOnly}T00:00:00.000Z`) : null;
}

async function assertDistrictUsers(districtId: string, userIds: string[]) {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return;
  const found = await prisma.membership.findMany({
    where: { districtId, active: true, userId: { in: unique } },
    select: { userId: true },
  });
  if (found.length !== unique.length) {
    throw new AppError(
      400,
      'Só é possível vincular ou marcar usuários ativos do mesmo distrito.',
      'INVALID_DISTRICT_USER'
    );
  }
}

async function assertDistrictChurches(districtId: string, churchIds: string[]) {
  const unique = Array.from(new Set(churchIds.filter(Boolean)));
  if (unique.length === 0) return;
  const found = await prisma.church.findMany({
    where: { districtId, deletedAt: null, id: { in: unique } },
    select: { id: true },
  });
  if (found.length !== unique.length) {
    throw new AppError(400, 'Selecione apenas igrejas ou grupos ativos deste distrito.', 'INVALID_CHURCH');
  }
}

actionsRouter.use(requireAuth);

// "Minhas ações": itens do ano, ações e pendências onde o usuário está marcado ou responsável
actionsRouter.get('/mine', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;

    const [myActions, myAssignments, myChecklist] = await Promise.all([
      prisma.action.findMany({
        where: {
          districtId: district.id,
          deletedAt: null,
          status: { not: ActionStatus.CANCELLED },
          OR: [
            { responsibleUserId: user.id },
            { assignments: { some: { userId: user.id } } },
          ],
        },
        include: {
          indicatorYear: {
            include: {
              indicator: { include: { pillar: true } },
            },
          },
          checklistItems: { select: { title: true, resolved: true } },
          church: { select: { name: true } },
        },
        orderBy: [{ startDate: 'asc' }, { updatedAt: 'desc' }],
      }),
      prisma.assignment.findMany({
        where: {
          districtId: district.id,
          userId: user.id,
          targetType: AssignmentTargetType.INDICATOR_YEAR,
          indicatorYearId: { not: null },
        },
        include: {
          indicatorYear: {
            include: {
              indicator: { include: { pillar: true } },
            },
          },
        },
      }),
      prisma.checklistItem.findMany({
        where: {
          districtId: district.id,
          resolved: false,
          action: { deletedAt: null, status: { not: ActionStatus.CANCELLED } },
          OR: [
            { responsibleUserId: user.id },
            { assignments: { some: { userId: user.id } } },
          ],
        },
        include: {
          action: {
            include: {
              indicatorYear: {
                include: { indicator: { include: { pillar: true } } },
              },
            },
          },
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    res.json({
      actions: myActions.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
        location: a.church?.name || a.customLocation || a.onlineLink || null,
        readiness: calculateReadiness(a.checklistItems),
        indicatorId: a.indicatorYear.indicatorId,
        indicatorName: a.indicatorYear.indicator.name,
        pillarCode: a.indicatorYear.indicator.pillar.code,
        pillarName: a.indicatorYear.indicator.pillar.name,
        yearIndex: a.indicatorYear.yearIndex,
        calendarYear: a.indicatorYear.calendarYear,
      })),
      indicatorYears: myAssignments
        .filter((a) => a.indicatorYear)
        .map((a) => ({
          assignmentId: a.id,
          role: a.role,
          indicatorId: a.indicatorYear!.indicatorId,
          indicatorName: a.indicatorYear!.indicator.name,
          pillarCode: a.indicatorYear!.indicator.pillar.code,
          pillarName: a.indicatorYear!.indicator.pillar.name,
          yearIndex: a.indicatorYear!.yearIndex,
          calendarYear: a.indicatorYear!.calendarYear,
        })),
      pendingChecklist: myChecklist.map((c) => ({
        id: c.id,
        title: c.title,
        dueDate: c.dueDate ? c.dueDate.toISOString().slice(0, 10) : null,
        actionId: c.actionId,
        actionTitle: c.action.title,
        indicatorId: c.action.indicatorYear.indicatorId,
        pillarCode: c.action.indicatorYear.indicator.pillar.code,
        yearIndex: c.action.indicatorYear.yearIndex,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Download privado de anexo (checa distrito obrigatoriamente -> 404 para outro distrito!)
actionsRouter.get('/attachments/:attachmentId', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const attachmentId = String(req.params.attachmentId);

    const attachment = await prisma.attachment.findFirst({
      where: { id: attachmentId, districtId: district.id },
    });

    if (!attachment) {
      throw new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    const attachmentsRoot = path.resolve(env.storageRoot, 'attachments');
    const fullPath = path.resolve(env.storageRoot, attachment.storagePath);
    if (!fullPath.startsWith(attachmentsRoot)) {
      throw new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    const data = await fs.readFile(fullPath).catch(() => null);
    if (!data) {
      throw new AppError(404, 'Arquivo não encontrado no armazenamento.', 'ATTACHMENT_NOT_FOUND');
    }

    const safeName = attachment.originalName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch (err) {
    next(err);
  }
});

actionsRouter.delete('/attachments/:attachmentId', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const attachmentId = String(req.params.attachmentId);

    const attachment = await prisma.attachment.findFirst({
      where: { id: attachmentId, districtId: district.id },
    });

    if (!attachment) {
      throw new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    const attachmentsRoot = path.resolve(env.storageRoot, 'attachments');
    const fullPath = path.resolve(env.storageRoot, attachment.storagePath);
    if (fullPath.startsWith(attachmentsRoot)) {
      await fs.unlink(fullPath).catch(() => undefined);
    }

    await prisma.attachment.delete({ where: { id: attachment.id } });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ATTACHMENT_DELETED',
      entityType: 'attachment',
      entityId: attachment.id,
      beforeData: { originalName: attachment.originalName },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Anexo removido com sucesso.' });
  } catch (err) {
    next(err);
  }
});

actionsRouter.get('/:id', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const id = String(req.params.id);

    const action = await prisma.action.findFirst({
      where: { id, districtId: district.id },
      include: {
        indicatorYear: { include: { indicator: { include: { pillar: true } } } },
        ministryArea: { select: { id: true, name: true } },
        church: { select: { id: true, name: true, city: true } },
        responsibleUser: { select: { id: true, name: true } },
        churches: { include: { church: { select: { id: true, name: true } } } },
        steps: { orderBy: { sortOrder: 'asc' } },
        checklistItems: {
          include: { responsibleUser: { select: { id: true, name: true } } },
          orderBy: { sortOrder: 'asc' },
        },
        assignments: { include: { user: { select: { id: true, name: true } } } },
        attachments: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!action) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    res.json({
      action: {
        ...action,
        readiness: calculateReadiness(action.checklistItems),
      },
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post('/', requireAdmin, async (req, res, next) => {
  try {
    const input = createActionSchema.parse(req.body);
    const { district, user } = req.auth!;

    const indicator = await prisma.indicator.findFirst({
      where: {
        id: input.indicatorId,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
    });
    if (!indicator) {
      throw new AppError(404, 'Item de indicador não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const planCheck = validatePlannedActionRequirements({
      status: input.status as ActionStatus,
      startDate: input.startDate,
      responsibleUserId: input.responsibleUserId,
      responsibleExternalName: input.responsibleExternalName,
      churchId: input.churchId,
      customLocation: input.customLocation,
      onlineLink: input.onlineLink,
      objective: input.objective,
    });

    if (!planCheck.valid) {
      throw new AppError(
        400,
        `Para salvar como "${input.status === 'PLANNED' ? 'Planejado' : input.status}", preencha: ${planCheck.missingFields.join(', ')}. Para rascunhar rapidamente, salve como Ideia.`,
        'PLANNED_FIELDS_REQUIRED',
        { missingFields: planCheck.missingFields }
      );
    }

    const allUserIds = [
      ...(input.responsibleUserId ? [input.responsibleUserId] : []),
      ...(input.assignments?.map((a) => a.userId) ?? []),
      ...(input.checklistItems
        ?.map((c) => c.responsibleUserId)
        .filter((v): v is string => Boolean(v)) ?? []),
    ];
    await assertDistrictUsers(district.id, allUserIds);

    const allChurchIds = [
      ...(input.churchId ? [input.churchId] : []),
      ...(input.participatingChurchIds ?? []),
    ];
    await assertDistrictChurches(district.id, allChurchIds);

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex: input.yearIndex,
      initialYear: district.initialYear,
    });

    const created = await prisma.$transaction(async (tx) => {
      const action = await tx.action.create({
        data: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
          ministryAreaId: input.ministryAreaId ?? null,
          title: input.title,
          status: input.status as ActionStatus,
          isTemplate: input.isTemplate ?? false,
          targetAudience: input.targetAudience ?? null,
          expectedPeople: input.expectedPeople ?? null,
          startDate: toUtcDate(input.startDate),
          endDate: toUtcDate(input.endDate),
          isDateConfirmed: input.isDateConfirmed ?? false,
          startTime: input.startTime ?? null,
          recurrenceNote: input.recurrenceNote ?? null,
          churchId: input.churchId ?? null,
          customLocation: input.customLocation ?? null,
          address: input.address ?? null,
          onlineLink: input.onlineLink ?? null,
          responsibleUserId: input.responsibleUserId ?? null,
          responsibleExternalName: input.responsibleExternalName ?? null,
          externalTeam: input.externalTeam ?? null,
          guestName: input.guestName ?? null,
          durationValue: input.durationValue ?? null,
          durationUnit: (input.durationUnit as DurationUnit | null) ?? null,
          objective: input.objective ?? null,
          expectedResult: input.expectedResult ?? null,
          budgetPlannedCents: input.budgetPlannedCents ?? 0,
          budgetSpentCents: input.budgetSpentCents ?? 0,
          materials: input.materials ?? null,
          fundingSource: input.fundingSource ?? null,
          risksObstacles: input.risksObstacles ?? null,
          planB: input.planB ?? null,
          observations: input.observations ?? null,
          actualDate: toUtcDate(input.actualDate),
          actualParticipants: input.actualParticipants ?? null,
          actualResult: input.actualResult ?? null,
          learnings: input.learnings ?? null,
          createdById: user.id,
        },
      });

      if (input.participatingChurchIds && input.participatingChurchIds.length > 0) {
        const uniqueChurches = Array.from(new Set(input.participatingChurchIds));
        await tx.actionChurch.createMany({
          data: uniqueChurches.map((churchId) => ({ actionId: action.id, churchId })),
        });
      }

      if (input.steps && input.steps.length > 0) {
        await tx.actionStep.createMany({
          data: input.steps.map((s, idx) => ({
            districtId: district.id,
            actionId: action.id,
            title: s.title,
            responsibleName: s.responsibleName ?? null,
            dueDate: toUtcDate(s.dueDate),
            completed: s.completed,
            sortOrder: idx + 1,
          })),
        });
      }

      if (input.checklistItems && input.checklistItems.length > 0) {
        for (let idx = 0; idx < input.checklistItems.length; idx++) {
          const item = input.checklistItems[idx];
          const createdItem = await tx.checklistItem.create({
            data: {
              districtId: district.id,
              actionId: action.id,
              title: item.title,
              responsibleUserId: item.responsibleUserId ?? null,
              responsibleExternalName: item.responsibleExternalName ?? null,
              dueDate: toUtcDate(item.dueDate),
              resolved: item.resolved,
              resolvedAt: item.resolved ? new Date() : null,
              sortOrder: idx + 1,
            },
          });

          if (item.responsibleUserId) {
            await tx.assignment.create({
              data: {
                districtId: district.id,
                userId: item.responsibleUserId,
                targetType: AssignmentTargetType.CHECKLIST_ITEM,
                checklistItemId: createdItem.id,
                role: AssignmentRole.OWNER,
                assignedById: user.id,
              },
            });
          }
        }
      }

      if (input.assignments && input.assignments.length > 0) {
        const seen = new Set<string>();
        for (const asgn of input.assignments) {
          if (seen.has(asgn.userId)) continue;
          seen.add(asgn.userId);
          await tx.assignment.create({
            data: {
              districtId: district.id,
              userId: asgn.userId,
              targetType: AssignmentTargetType.ACTION,
              actionId: action.id,
              role: asgn.role as AssignmentRole,
              assignedById: user.id,
            },
          });
        }
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'ACTION_CREATED',
          entityType: 'action',
          entityId: action.id,
          afterData: {
            title: action.title,
            status: action.status,
            yearIndex: input.yearIndex,
          },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return action;
    });

    res.status(201).json({ message: 'Ação criada com sucesso.', action: created });
  } catch (err) {
    next(err);
  }
});

actionsRouter.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const input = updateActionSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    const mergedStatus = (input.status as ActionStatus | undefined) ?? existing.status;
    const planCheck = validatePlannedActionRequirements({
      status: mergedStatus,
      startDate: input.startDate !== undefined ? input.startDate : existing.startDate,
      responsibleUserId:
        input.responsibleUserId !== undefined ? input.responsibleUserId : existing.responsibleUserId,
      responsibleExternalName:
        input.responsibleExternalName !== undefined
          ? input.responsibleExternalName
          : existing.responsibleExternalName,
      churchId: input.churchId !== undefined ? input.churchId : existing.churchId,
      customLocation:
        input.customLocation !== undefined ? input.customLocation : existing.customLocation,
      onlineLink: input.onlineLink !== undefined ? input.onlineLink : existing.onlineLink,
      objective: input.objective !== undefined ? input.objective : existing.objective,
    });

    if (!planCheck.valid) {
      throw new AppError(
        400,
        `Para alterar para "${mergedStatus}", preencha: ${planCheck.missingFields.join(', ')}.`,
        'PLANNED_FIELDS_REQUIRED',
        { missingFields: planCheck.missingFields }
      );
    }

    const allUserIds = [
      ...(input.responsibleUserId ? [input.responsibleUserId] : []),
      ...(input.assignments?.map((a) => a.userId) ?? []),
      ...(input.checklistItems
        ?.map((c) => c.responsibleUserId)
        .filter((v): v is string => Boolean(v)) ?? []),
    ];
    await assertDistrictUsers(district.id, allUserIds);

    const allChurchIds = [
      ...(input.churchId ? [input.churchId] : []),
      ...(input.participatingChurchIds ?? []),
    ];
    await assertDistrictChurches(district.id, allChurchIds);

    const updated = await prisma.$transaction(async (tx) => {
      const action = await tx.action.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.status !== undefined ? { status: input.status as ActionStatus } : {}),
          ...(input.isTemplate !== undefined ? { isTemplate: input.isTemplate } : {}),
          ...(input.ministryAreaId !== undefined ? { ministryAreaId: input.ministryAreaId } : {}),
          ...(input.targetAudience !== undefined ? { targetAudience: input.targetAudience } : {}),
          ...(input.expectedPeople !== undefined ? { expectedPeople: input.expectedPeople } : {}),
          ...(input.startDate !== undefined ? { startDate: toUtcDate(input.startDate) } : {}),
          ...(input.endDate !== undefined ? { endDate: toUtcDate(input.endDate) } : {}),
          ...(input.isDateConfirmed !== undefined ? { isDateConfirmed: input.isDateConfirmed } : {}),
          ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
          ...(input.recurrenceNote !== undefined ? { recurrenceNote: input.recurrenceNote } : {}),
          ...(input.churchId !== undefined ? { churchId: input.churchId } : {}),
          ...(input.customLocation !== undefined ? { customLocation: input.customLocation } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.onlineLink !== undefined ? { onlineLink: input.onlineLink } : {}),
          ...(input.responsibleUserId !== undefined
            ? { responsibleUserId: input.responsibleUserId }
            : {}),
          ...(input.responsibleExternalName !== undefined
            ? { responsibleExternalName: input.responsibleExternalName }
            : {}),
          ...(input.externalTeam !== undefined ? { externalTeam: input.externalTeam } : {}),
          ...(input.guestName !== undefined ? { guestName: input.guestName } : {}),
          ...(input.durationValue !== undefined ? { durationValue: input.durationValue } : {}),
          ...(input.durationUnit !== undefined
            ? { durationUnit: input.durationUnit as DurationUnit | null }
            : {}),
          ...(input.objective !== undefined ? { objective: input.objective } : {}),
          ...(input.expectedResult !== undefined ? { expectedResult: input.expectedResult } : {}),
          ...(input.budgetPlannedCents !== undefined
            ? { budgetPlannedCents: input.budgetPlannedCents }
            : {}),
          ...(input.budgetSpentCents !== undefined ? { budgetSpentCents: input.budgetSpentCents } : {}),
          ...(input.materials !== undefined ? { materials: input.materials } : {}),
          ...(input.fundingSource !== undefined ? { fundingSource: input.fundingSource } : {}),
          ...(input.risksObstacles !== undefined ? { risksObstacles: input.risksObstacles } : {}),
          ...(input.planB !== undefined ? { planB: input.planB } : {}),
          ...(input.observations !== undefined ? { observations: input.observations } : {}),
          ...(input.actualDate !== undefined ? { actualDate: toUtcDate(input.actualDate) } : {}),
          ...(input.actualParticipants !== undefined
            ? { actualParticipants: input.actualParticipants }
            : {}),
          ...(input.actualResult !== undefined ? { actualResult: input.actualResult } : {}),
          ...(input.learnings !== undefined ? { learnings: input.learnings } : {}),
        },
      });

      if (input.participatingChurchIds !== undefined) {
        await tx.actionChurch.deleteMany({ where: { actionId: action.id } });
        const unique = Array.from(new Set(input.participatingChurchIds));
        if (unique.length > 0) {
          await tx.actionChurch.createMany({
            data: unique.map((churchId) => ({ actionId: action.id, churchId })),
          });
        }
      }

      if (input.steps !== undefined) {
        await tx.actionStep.deleteMany({ where: { actionId: action.id } });
        if (input.steps.length > 0) {
          await tx.actionStep.createMany({
            data: input.steps.map((s, idx) => ({
              districtId: district.id,
              actionId: action.id,
              title: s.title,
              responsibleName: s.responsibleName ?? null,
              dueDate: toUtcDate(s.dueDate),
              completed: s.completed,
              sortOrder: idx + 1,
            })),
          });
        }
      }

      if (input.checklistItems !== undefined) {
        await tx.checklistItem.deleteMany({ where: { actionId: action.id } });
        for (let idx = 0; idx < input.checklistItems.length; idx++) {
          const item = input.checklistItems[idx];
          const createdItem = await tx.checklistItem.create({
            data: {
              districtId: district.id,
              actionId: action.id,
              title: item.title,
              responsibleUserId: item.responsibleUserId ?? null,
              responsibleExternalName: item.responsibleExternalName ?? null,
              dueDate: toUtcDate(item.dueDate),
              resolved: item.resolved,
              resolvedAt: item.resolved ? new Date() : null,
              sortOrder: idx + 1,
            },
          });
          if (item.responsibleUserId) {
            await tx.assignment.create({
              data: {
                districtId: district.id,
                userId: item.responsibleUserId,
                targetType: AssignmentTargetType.CHECKLIST_ITEM,
                checklistItemId: createdItem.id,
                role: AssignmentRole.OWNER,
                assignedById: user.id,
              },
            });
          }
        }
      }

      if (input.assignments !== undefined) {
        await tx.assignment.deleteMany({
          where: {
            districtId: district.id,
            targetType: AssignmentTargetType.ACTION,
            actionId: action.id,
          },
        });
        const seen = new Set<string>();
        for (const asgn of input.assignments) {
          if (seen.has(asgn.userId)) continue;
          seen.add(asgn.userId);
          await tx.assignment.create({
            data: {
              districtId: district.id,
              userId: asgn.userId,
              targetType: AssignmentTargetType.ACTION,
              actionId: action.id,
              role: asgn.role as AssignmentRole,
              assignedById: user.id,
            },
          });
        }
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'ACTION_UPDATED',
          entityType: 'action',
          entityId: action.id,
          beforeData: { title: existing.title, status: existing.status },
          afterData: { title: action.title, status: action.status },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return action;
    });

    if (input.assignments !== undefined || input.responsibleUserId !== undefined) {
      await syncConversationParticipantsForAction(district.id, existing.id);
    }

    res.json({ message: 'Ação atualizada com sucesso.', action: updated });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post('/:id/duplicate', requireAdmin, async (req, res, next) => {
  try {
    const input = duplicateActionSchema.parse(req.body ?? {});
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const source = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
      include: {
        indicatorYear: true,
        churches: true,
        steps: { orderBy: { sortOrder: 'asc' } },
        checklistItems: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!source) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    const targetIndicatorId = input.targetIndicatorId ?? source.indicatorYear.indicatorId;
    const targetYearIndex = input.targetYearIndex ?? source.indicatorYear.yearIndex;

    const targetIndicator = await prisma.indicator.findFirst({
      where: {
        id: targetIndicatorId,
        OR: [{ districtId: null }, { districtId: district.id }],
      },
    });
    if (!targetIndicator) {
      throw new AppError(404, 'Item de destino não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const targetIndicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: targetIndicator.id,
      yearIndex: targetYearIndex,
      initialYear: district.initialYear,
    });

    const isSameYear =
      targetYearIndex === source.indicatorYear.yearIndex &&
      targetIndicatorId === source.indicatorYear.indicatorId;

    const copy = await prisma.$transaction(async (tx) => {
      const created = await tx.action.create({
        data: {
          districtId: district.id,
          indicatorYearId: targetIndicatorYear.id,
          ministryAreaId: source.ministryAreaId,
          title: input.title ?? (isSameYear ? `${source.title} (cópia)` : source.title),
          status: ActionStatus.IDEA,
          isTemplate: false,
          targetAudience: source.targetAudience,
          expectedPeople: source.expectedPeople,
          startTime: source.startTime,
          recurrenceNote: source.recurrenceNote,
          churchId: source.churchId,
          customLocation: source.customLocation,
          address: source.address,
          onlineLink: source.onlineLink,
          responsibleUserId: source.responsibleUserId,
          responsibleExternalName: source.responsibleExternalName,
          externalTeam: source.externalTeam,
          guestName: source.guestName,
          durationValue: source.durationValue,
          durationUnit: source.durationUnit,
          objective: source.objective,
          expectedResult: source.expectedResult,
          budgetPlannedCents: source.budgetPlannedCents,
          budgetSpentCents: 0,
          materials: source.materials,
          fundingSource: source.fundingSource,
          risksObstacles: source.risksObstacles,
          planB: source.planB,
          observations: source.observations,
          createdById: user.id,
        },
      });

      if (source.churches.length > 0) {
        await tx.actionChurch.createMany({
          data: source.churches.map((c) => ({ actionId: created.id, churchId: c.churchId })),
        });
      }

      if (source.steps.length > 0) {
        await tx.actionStep.createMany({
          data: source.steps.map((s) => ({
            districtId: district.id,
            actionId: created.id,
            title: s.title,
            responsibleName: s.responsibleName,
            completed: false,
            sortOrder: s.sortOrder,
          })),
        });
      }

      if (source.checklistItems.length > 0) {
        await tx.checklistItem.createMany({
          data: source.checklistItems.map((c) => ({
            districtId: district.id,
            actionId: created.id,
            title: c.title,
            responsibleUserId: c.responsibleUserId,
            responsibleExternalName: c.responsibleExternalName,
            resolved: false,
            sortOrder: c.sortOrder,
          })),
        });
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'ACTION_DUPLICATED',
          entityType: 'action',
          entityId: created.id,
          afterData: { sourceActionId: source.id, targetYearIndex },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return created;
    });

    res.status(201).json({
      message: isSameYear
        ? 'Ação duplicada com sucesso.'
        : `Ação copiada para o Ano ${targetYearIndex} (${targetIndicatorYear.calendarYear}).`,
      action: copy,
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post('/:id/cancel', requireAdmin, async (req, res, next) => {
  try {
    const input = cancelActionSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    const updated = await prisma.action.update({
      where: { id: existing.id },
      data: {
        status: ActionStatus.CANCELLED,
        cancelReason: input.reason,
        cancelledAt: new Date(),
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ACTION_CANCELLED',
      entityType: 'action',
      entityId: updated.id,
      afterData: { cancelReason: input.reason },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Ação cancelada com motivo registrado.', action: updated });
  } catch (err) {
    next(err);
  }
});

actionsRouter.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    await prisma.action.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ACTION_MOVED_TO_TRASH',
      entityType: 'action',
      entityId: existing.id,
      beforeData: { title: existing.title },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: `"${existing.title}" foi enviada para a lixeira e poderá ser restaurada por 30 dias.`,
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post('/:id/restore', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const existing = await prisma.action.findFirst({
      where: { id, districtId: district.id, deletedAt: { gte: cutoff } },
    });
    if (!existing) {
      throw new AppError(404, 'Ação não encontrada na lixeira.', 'ACTION_NOT_FOUND');
    }

    const restored = await prisma.action.update({
      where: { id: existing.id },
      data: { deletedAt: null },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ACTION_RESTORED',
      entityType: 'action',
      entityId: restored.id,
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Ação restaurada com sucesso.', action: restored });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post('/:actionId/steps', requireAdmin, async (req, res, next) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(1, 'Informe o título da etapa.').max(200),
      responsibleName: z.string().trim().max(120).nullable().optional(),
      dueDate: dateOnlySchema.nullable().optional(),
    });
    const input = schema.parse(req.body);
    const { district } = req.auth!;
    const actionId = String(req.params.actionId);

    const action = await prisma.action.findFirst({
      where: { id: actionId, districtId: district.id, deletedAt: null },
    });
    if (!action) {
      throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }

    const lastSort = await prisma.actionStep.aggregate({
      where: { actionId },
      _max: { sortOrder: true },
    });

    const created = await prisma.actionStep.create({
      data: {
        districtId: district.id,
        actionId,
        title: input.title,
        responsibleName: input.responsibleName ?? null,
        dueDate: toUtcDate(input.dueDate),
        completed: false,
        sortOrder: (lastSort._max.sortOrder ?? -1) + 1,
      },
    });

    res.status(201).json({
      message: 'Etapa adicionada ao checklist.',
      step: {
        id: created.id,
        title: created.title,
        responsibleName: created.responsibleName,
        dueDate: created.dueDate ? created.dueDate.toISOString().slice(0, 10) : null,
        completed: created.completed,
      },
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.patch('/:actionId/steps/:stepId', requireAdmin, async (req, res, next) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(1).max(200).optional(),
      completed: z.boolean().optional(),
      responsibleName: z.string().trim().max(120).nullable().optional(),
      dueDate: dateOnlySchema.nullable().optional(),
    });
    const input = schema.parse(req.body);
    const { district } = req.auth!;
    const actionId = String(req.params.actionId);
    const stepId = String(req.params.stepId);

    const existing = await prisma.actionStep.findFirst({
      where: { id: stepId, actionId, districtId: district.id },
      include: { action: { select: { id: true, status: true } } },
    });
    if (!existing) {
      throw new AppError(404, 'Etapa não encontrada.', 'STEP_NOT_FOUND');
    }

    const updated = await prisma.actionStep.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.completed !== undefined ? { completed: input.completed } : {}),
        ...(input.responsibleName !== undefined ? { responsibleName: input.responsibleName } : {}),
        ...(input.dueDate !== undefined ? { dueDate: toUtcDate(input.dueDate) } : {}),
      },
    });

    // If checking a step on an IDEA or PLANNED action, automatically move it to IN_PROGRESS
    if (
      input.completed === true &&
      (existing.action.status === ActionStatus.IDEA ||
        existing.action.status === ActionStatus.PLANNED)
    ) {
      await prisma.action.update({
        where: { id: existing.action.id },
        data: { status: ActionStatus.IN_PROGRESS },
      });
    }

    const allSteps = await prisma.actionStep.findMany({
      where: { actionId, districtId: district.id },
      orderBy: { sortOrder: 'asc' },
    });
    const done = allSteps.filter((s) => s.completed).length;
    const total = allSteps.length;

    res.json({
      message: 'Etapa atualizada.',
      step: {
        id: updated.id,
        title: updated.title,
        responsibleName: updated.responsibleName,
        dueDate: updated.dueDate ? updated.dueDate.toISOString().slice(0, 10) : null,
        completed: updated.completed,
      },
      stepsProgress: {
        done,
        total,
        percentage: total > 0 ? Math.round((done / total) * 100) : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.delete('/:actionId/steps/:stepId', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const actionId = String(req.params.actionId);
    const stepId = String(req.params.stepId);

    const existing = await prisma.actionStep.findFirst({
      where: { id: stepId, actionId, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Etapa não encontrada.', 'STEP_NOT_FOUND');
    }

    await prisma.actionStep.delete({ where: { id: existing.id } });
    res.json({ message: 'Etapa removida.' });
  } catch (err) {
    next(err);
  }
});

actionsRouter.patch('/:actionId/checklist/:itemId', requireAdmin, async (req, res, next) => {
  try {
    const input = updateChecklistItemSchema.parse(req.body);
    const { district } = req.auth!;
    const actionId = String(req.params.actionId);
    const itemId = String(req.params.itemId);

    const existing = await prisma.checklistItem.findFirst({
      where: { id: itemId, actionId, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Pendência não encontrada.', 'CHECKLIST_NOT_FOUND');
    }

    if (input.responsibleUserId) {
      await assertDistrictUsers(district.id, [input.responsibleUserId]);
    }

    await prisma.checklistItem.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.resolved !== undefined
          ? { resolved: input.resolved, resolvedAt: input.resolved ? new Date() : null }
          : {}),
        ...(input.responsibleUserId !== undefined
          ? { responsibleUserId: input.responsibleUserId }
          : {}),
        ...(input.responsibleExternalName !== undefined
          ? { responsibleExternalName: input.responsibleExternalName }
          : {}),
        ...(input.dueDate !== undefined ? { dueDate: toUtcDate(input.dueDate) } : {}),
      },
    });

    const allItems = await prisma.checklistItem.findMany({
      where: { actionId, districtId: district.id },
      orderBy: { sortOrder: 'asc' },
    });

    res.json({
      message: 'Pendência atualizada.',
      readiness: calculateReadiness(allItems),
    });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post(
  '/:actionId/attachments',
  requireAdmin,
  uploadAttachment.single('file'),
  async (req, res, next) => {
    try {
      const { district, user } = req.auth!;
      const actionId = String(req.params.actionId);
      const file = req.file;

      if (!file) {
        throw new AppError(400, 'Selecione um arquivo de até 10 MB.', 'FILE_REQUIRED');
      }

      const ext = ALLOWED_ATTACHMENT_MIMES.get(file.mimetype);
      if (!ext) {
        throw new AppError(
          400,
          'Tipo de arquivo não permitido. Envie imagem (PNG, JPG, WebP), PDF, DOCX, XLSX ou TXT.',
          'INVALID_FILE_TYPE'
        );
      }

      const action = await prisma.action.findFirst({
        where: { id: actionId, districtId: district.id, deletedAt: null },
      });
      if (!action) {
        throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
      }

      const attachmentsDir = path.join(env.storageRoot, 'attachments');
      await fs.mkdir(attachmentsDir, { recursive: true });

      const storedName = `${district.id.slice(0, 8)}-${crypto.randomUUID()}${ext}`;
      const relativePath = path.join('attachments', storedName);
      await fs.writeFile(path.join(env.storageRoot, relativePath), file.buffer);

      const attachment = await prisma.attachment.create({
        data: {
          districtId: district.id,
          targetType: AttachmentTargetType.ACTION,
          actionId: action.id,
          originalName: file.originalname.slice(0, 200),
          mimeType: file.mimetype,
          sizeBytes: file.size,
          storagePath: relativePath,
          uploadedById: user.id,
        },
      });

      res.status(201).json({
        message: 'Anexo enviado com sucesso.',
        attachment: {
          id: attachment.id,
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          downloadUrl: `/api/actions/attachments/${attachment.id}`,
          createdAt: attachment.createdAt.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
