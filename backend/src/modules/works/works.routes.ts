import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  AttachmentTargetType,
  OccurrenceStatus,
  RecurrenceFrequency,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import {
  calculateProjectProgress,
  DEFAULT_PROJECT_STAGES,
  generateYearlyOccurrences,
  validateProjectStagesWeights,
} from '../indicators/indicators.helpers.js';
import { getOrCreateIndicatorYear } from '../indicators/indicators.routes.js';

export const worksRouter = Router();

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_PROJECT_MIMES = new Map<string, string>([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf'],
]);

const uploadProjectFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

const stageSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome da etapa.').max(120),
  weightPercent: z.coerce.number().int().min(0).max(100),
  progressPercent: z.coerce.number().int().min(0).max(100).default(0),
  completed: z.boolean().default(false),
  notes: z.string().trim().max(500).nullable().optional(),
});

const createProjectSchema = z.object({
  indicatorId: z.string().uuid(),
  yearIndex: z.coerce.number().int().min(1).max(4),
  churchId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2, 'Informe o nome do projeto/igreja.').max(160),
  city: z.string().trim().min(2, 'Informe a cidade.').max(120),
  budgetPlannedCents: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  budgetSpentCents: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  notes: z.string().trim().max(2000).nullable().optional(),
  stages: z.array(stageSchema).optional(),
});

const updateProjectSchema = z.object({
  churchId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(160).optional(),
  city: z.string().trim().min(2).max(120).optional(),
  budgetPlannedCents: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  budgetSpentCents: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  active: z.boolean().optional(),
  stages: z.array(stageSchema).optional(),
});

const generateOccurrencesSchema = z.object({
  indicatorId: z.string().uuid(),
  yearIndex: z.coerce.number().int().min(1).max(4),
  frequency: z.enum(['WEEKLY', 'BIWEEKLY', 'MONTHLY']),
  dayOfWeek: z.coerce.number().int().min(0).max(6).optional(),
  dayOfMonth: z.coerce.number().int().min(1).max(31).optional(),
  titlePrefix: z.string().trim().min(2).max(100).optional(),
});

const createOccurrenceSchema = z.object({
  indicatorId: z.string().uuid(),
  yearIndex: z.coerce.number().int().min(1).max(4),
  title: z.string().trim().min(2).max(160),
  scheduledDate: dateOnlySchema,
  status: z.enum(['PLANNED', 'DONE', 'CANCELLED']).default('PLANNED'),
  participantsCount: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const updateOccurrenceSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  scheduledDate: dateOnlySchema.optional(),
  actualDate: dateOnlySchema.nullable().optional(),
  status: z.enum(['PLANNED', 'DONE', 'CANCELLED']).optional(),
  participantsCount: z.coerce.number().int().min(0).max(500000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

worksRouter.use(requireAuth);

// ===== CONSTRUCTION PROJECTS (OBRAS) =====

worksRouter.post('/projects', requireAdmin, async (req, res, next) => {
  try {
    const input = createProjectSchema.parse(req.body);
    const { district, user } = req.auth!;

    const indicator = await prisma.indicator.findFirst({
      where: { id: input.indicatorId, OR: [{ districtId: null }, { districtId: district.id }] },
    });
    if (!indicator) {
      throw new AppError(404, 'Item de indicador não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const stagesToCreate =
      input.stages && input.stages.length > 0
        ? input.stages
        : DEFAULT_PROJECT_STAGES.map((s) => ({
            name: s.name,
            weightPercent: s.weightPercent,
            progressPercent: 0,
            completed: false,
            notes: null,
          }));

    const weightCheck = validateProjectStagesWeights(stagesToCreate);
    if (!weightCheck.valid) {
      throw new AppError(
        400,
        `Os pesos das etapas da obra devem somar exatamente 100% (soma atual: ${weightCheck.sum}%).`,
        'INVALID_STAGE_WEIGHTS'
      );
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex: input.yearIndex,
      initialYear: district.initialYear,
    });

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.constructionProject.create({
        data: {
          districtId: district.id,
          indicatorYearId: indicatorYear.id,
          churchId: input.churchId ?? null,
          name: input.name,
          city: input.city,
          budgetPlannedCents: input.budgetPlannedCents,
          budgetSpentCents: input.budgetSpentCents,
          notes: input.notes ?? null,
        },
      });

      await tx.projectStage.createMany({
        data: stagesToCreate.map((s, idx) => ({
          districtId: district.id,
          projectId: created.id,
          name: s.name,
          weightPercent: s.weightPercent,
          progressPercent: s.completed ? 100 : s.progressPercent,
          completed: s.completed || s.progressPercent === 100,
          completedAt: s.completed || s.progressPercent === 100 ? new Date() : null,
          notes: s.notes ?? null,
          sortOrder: idx + 1,
        })),
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'CONSTRUCTION_PROJECT_CREATED',
          entityType: 'construction_project',
          entityId: created.id,
          afterData: { name: created.name, city: created.city },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return tx.constructionProject.findUniqueOrThrow({
        where: { id: created.id },
        include: { stages: { orderBy: { sortOrder: 'asc' } } },
      });
    });

    res.status(201).json({
      message: 'Projeto de obra criado com sucesso.',
      project: {
        ...project,
        progressPercent: calculateProjectProgress(project.stages),
      },
    });
  } catch (err) {
    next(err);
  }
});

worksRouter.patch('/projects/:id', requireAdmin, async (req, res, next) => {
  try {
    const input = updateProjectSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.constructionProject.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Projeto de obra não encontrado.', 'PROJECT_NOT_FOUND');
    }

    if (input.stages) {
      const weightCheck = validateProjectStagesWeights(input.stages);
      if (!weightCheck.valid) {
        throw new AppError(
          400,
          `Os pesos das etapas devem somar exatamente 100% (soma atual: ${weightCheck.sum}%).`,
          'INVALID_STAGE_WEIGHTS'
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.constructionProject.update({
        where: { id: existing.id },
        data: {
          ...(input.churchId !== undefined ? { churchId: input.churchId } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.budgetPlannedCents !== undefined
            ? { budgetPlannedCents: input.budgetPlannedCents }
            : {}),
          ...(input.budgetSpentCents !== undefined
            ? { budgetSpentCents: input.budgetSpentCents }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });

      if (input.stages) {
        await tx.projectStage.deleteMany({ where: { projectId: existing.id } });
        await tx.projectStage.createMany({
          data: input.stages.map((s, idx) => ({
            districtId: district.id,
            projectId: existing.id,
            name: s.name,
            weightPercent: s.weightPercent,
            progressPercent: s.completed ? 100 : s.progressPercent,
            completed: s.completed || s.progressPercent === 100,
            completedAt: s.completed || s.progressPercent === 100 ? new Date() : null,
            notes: s.notes ?? null,
            sortOrder: idx + 1,
          })),
        });
      }

      const full = await tx.constructionProject.findUniqueOrThrow({
        where: { id: existing.id },
        include: { stages: { orderBy: { sortOrder: 'asc' } } },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'CONSTRUCTION_PROJECT_UPDATED',
          entityType: 'construction_project',
          entityId: full.id,
          afterData: {
            name: full.name,
            progressPercent: calculateProjectProgress(full.stages),
          },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return full;
    });

    res.json({
      message: 'Projeto de obra atualizado.',
      project: {
        ...updated,
        progressPercent: calculateProjectProgress(updated.stages),
      },
    });
  } catch (err) {
    next(err);
  }
});

worksRouter.delete('/projects/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.constructionProject.findFirst({
      where: { id, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Projeto de obra não encontrado.', 'PROJECT_NOT_FOUND');
    }

    await prisma.constructionProject.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CONSTRUCTION_PROJECT_MOVED_TO_TRASH',
      entityType: 'construction_project',
      entityId: existing.id,
      beforeData: { name: existing.name },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Obra enviada para a lixeira (30 dias).' });
  } catch (err) {
    next(err);
  }
});

worksRouter.post('/projects/:id/restore', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const id = String(req.params.id);
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const existing = await prisma.constructionProject.findFirst({
      where: { id, districtId: district.id, deletedAt: { gte: cutoff } },
    });
    if (!existing) {
      throw new AppError(404, 'Obra não encontrada na lixeira.', 'PROJECT_NOT_FOUND');
    }

    await prisma.constructionProject.update({
      where: { id: existing.id },
      data: { deletedAt: null },
    });

    res.json({ message: 'Obra restaurada com sucesso.' });
  } catch (err) {
    next(err);
  }
});

worksRouter.post(
  '/projects/:id/attachments',
  requireAdmin,
  uploadProjectFile.single('file'),
  async (req, res, next) => {
    try {
      const { district, user } = req.auth!;
      const id = String(req.params.id);
      const file = req.file;
      if (!file) {
        throw new AppError(400, 'Selecione uma foto ou documento de até 10 MB.', 'FILE_REQUIRED');
      }

      const ext = ALLOWED_PROJECT_MIMES.get(file.mimetype);
      if (!ext) {
        throw new AppError(400, 'Envie apenas PNG, JPG, WebP ou PDF.', 'INVALID_FILE_TYPE');
      }

      const project = await prisma.constructionProject.findFirst({
        where: { id, districtId: district.id, deletedAt: null },
      });
      if (!project) {
        throw new AppError(404, 'Projeto de obra não encontrado.', 'PROJECT_NOT_FOUND');
      }

      const attachmentsDir = path.join(env.storageRoot, 'attachments');
      await fs.mkdir(attachmentsDir, { recursive: true });
      const storedName = `obra-${district.id.slice(0, 8)}-${crypto.randomUUID()}${ext}`;
      const relativePath = path.join('attachments', storedName);
      await fs.writeFile(path.join(env.storageRoot, relativePath), file.buffer);

      const attachment = await prisma.attachment.create({
        data: {
          districtId: district.id,
          targetType: AttachmentTargetType.CONSTRUCTION_PROJECT,
          constructionProjectId: project.id,
          originalName: file.originalname.slice(0, 200),
          mimeType: file.mimetype,
          sizeBytes: file.size,
          storagePath: relativePath,
          uploadedById: user.id,
        },
      });

      res.status(201).json({
        message: 'Foto/anexo da obra enviado.',
        attachment: {
          id: attachment.id,
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          downloadUrl: `/api/actions/attachments/${attachment.id}`,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===== RECURRENT OCCURRENCES (ENCONTROS) =====

worksRouter.post('/occurrences/generate', requireAdmin, async (req, res, next) => {
  try {
    const input = generateOccurrencesSchema.parse(req.body);
    const { district, user } = req.auth!;

    const indicator = await prisma.indicator.findFirst({
      where: { id: input.indicatorId, OR: [{ districtId: null }, { districtId: district.id }] },
    });
    if (!indicator) {
      throw new AppError(404, 'Item de indicador não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex: input.yearIndex,
      initialYear: district.initialYear,
    });

    const generated = generateYearlyOccurrences({
      calendarYear: indicatorYear.calendarYear,
      frequency: input.frequency as RecurrenceFrequency,
      dayOfWeek: input.dayOfWeek,
      dayOfMonth: input.dayOfMonth,
      titlePrefix: input.titlePrefix || indicator.name,
    });

    const existingDates = new Set(
      (
        await prisma.actionOccurrence.findMany({
          where: { districtId: district.id, indicatorYearId: indicatorYear.id },
          select: { scheduledDate: true },
        })
      ).map((o) => o.scheduledDate.toISOString().slice(0, 10))
    );

    const toInsert = generated.filter(
      (g) => !existingDates.has(g.scheduledDate.toISOString().slice(0, 10))
    );

    await prisma.$transaction(async (tx) => {
      await tx.indicatorYear.update({
        where: { id: indicatorYear.id },
        data: {
          recurrenceFrequency: input.frequency as RecurrenceFrequency,
          recurrenceDayOfWeek: input.dayOfWeek ?? null,
          recurrenceDayOfMonth: input.dayOfMonth ?? null,
        },
      });

      if (toInsert.length > 0) {
        await tx.actionOccurrence.createMany({
          data: toInsert.map((item) => ({
            districtId: district.id,
            indicatorYearId: indicatorYear.id,
            title: item.title,
            scheduledDate: item.scheduledDate,
            status: OccurrenceStatus.PLANNED,
            sortOrder: item.sortOrder,
          })),
        });
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'OCCURRENCES_GENERATED',
          entityType: 'indicator_year',
          entityId: indicatorYear.id,
          afterData: { frequency: input.frequency, createdCount: toInsert.length },
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    res.status(201).json({
      message: `${toInsert.length} encontro(s) gerado(s) para ${indicatorYear.calendarYear}.`,
      createdCount: toInsert.length,
    });
  } catch (err) {
    next(err);
  }
});

worksRouter.post('/occurrences', requireAdmin, async (req, res, next) => {
  try {
    const input = createOccurrenceSchema.parse(req.body);
    const { district } = req.auth!;

    const indicator = await prisma.indicator.findFirst({
      where: { id: input.indicatorId, OR: [{ districtId: null }, { districtId: district.id }] },
    });
    if (!indicator) {
      throw new AppError(404, 'Item não encontrado.', 'INDICATOR_NOT_FOUND');
    }

    const indicatorYear = await getOrCreateIndicatorYear({
      districtId: district.id,
      indicatorId: indicator.id,
      yearIndex: input.yearIndex,
      initialYear: district.initialYear,
    });

    const created = await prisma.actionOccurrence.create({
      data: {
        districtId: district.id,
        indicatorYearId: indicatorYear.id,
        title: input.title,
        scheduledDate: new Date(`${input.scheduledDate}T00:00:00.000Z`),
        status: input.status as OccurrenceStatus,
        actualDate:
          input.status === 'DONE' ? new Date(`${input.scheduledDate}T00:00:00.000Z`) : null,
        participantsCount: input.participantsCount ?? null,
        notes: input.notes ?? null,
      },
    });

    res.status(201).json({ message: 'Encontro adicionado.', occurrence: created });
  } catch (err) {
    next(err);
  }
});

worksRouter.patch('/occurrences/:id', requireAdmin, async (req, res, next) => {
  try {
    const input = updateOccurrenceSchema.parse(req.body);
    const { district } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.actionOccurrence.findFirst({
      where: { id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Encontro não encontrado.', 'OCCURRENCE_NOT_FOUND');
    }

    const nextStatus = (input.status as OccurrenceStatus | undefined) ?? existing.status;
    let nextActualDate = existing.actualDate;
    if (input.actualDate !== undefined) {
      nextActualDate = input.actualDate ? new Date(`${input.actualDate}T00:00:00.000Z`) : null;
    } else if (nextStatus === OccurrenceStatus.DONE && !existing.actualDate) {
      nextActualDate = new Date();
    } else if (nextStatus !== OccurrenceStatus.DONE) {
      nextActualDate = null;
    }

    const updated = await prisma.actionOccurrence.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.scheduledDate !== undefined
          ? { scheduledDate: new Date(`${input.scheduledDate}T00:00:00.000Z`) }
          : {}),
        status: nextStatus,
        actualDate: nextActualDate,
        ...(input.participantsCount !== undefined
          ? { participantsCount: input.participantsCount }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    res.json({ message: 'Encontro atualizado.', occurrence: updated });
  } catch (err) {
    next(err);
  }
});

worksRouter.delete('/occurrences/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.actionOccurrence.findFirst({
      where: { id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Encontro não encontrado.', 'OCCURRENCE_NOT_FOUND');
    }

    await prisma.actionOccurrence.delete({ where: { id: existing.id } });
    res.json({ message: 'Encontro removido.' });
  } catch (err) {
    next(err);
  }
});
