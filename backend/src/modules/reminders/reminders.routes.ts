import { Router } from 'express';
import { z } from 'zod';
import {
  DeliveryChannel,
  ReminderFrequency,
  ReminderTargetType,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { isWebPushConfigured } from '../../services/push.js';
import { isWahaConfigured } from '../../services/whatsapp.js';
import { recordAuditLog } from '../../utils/audit.js';
import { dateOnlySchema } from '../auth/auth.schemas.js';
import { processDueReminders } from './reminders.worker.js';

export const remindersRouter = Router();

remindersRouter.use(requireAuth);

const createReminderSchema = z.object({
  targetType: z.enum(['INDICATOR_YEAR', 'ACTION', 'CHECKLIST_ITEM', 'GOAL']),
  indicatorYearId: z.string().uuid().nullable().optional(),
  actionId: z.string().uuid().nullable().optional(),
  checklistItemId: z.string().uuid().nullable().optional(),
  goalId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2, 'Informe o título do lembrete.').max(160),
  message: z.string().trim().min(2, 'Informe a mensagem do lembrete.').max(1000),
  frequency: z.enum(['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM', 'DAYS_BEFORE']),
  daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).optional(),
  dayOfMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
  monthlyRule: z.string().trim().max(40).nullable().optional(),
  customIntervalDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
  daysBefore: z.coerce.number().int().min(0).max(365).nullable().optional(),
  timeOfDay: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Informe um horário válido (HH:mm).')
    .default('08:00'),
  startDate: dateOnlySchema,
  endDate: dateOnlySchema.nullable().optional(),
  recipientUserIds: z.array(z.string().uuid()).min(1, 'Selecione ao menos um destinatário.'),
  channels: z
    .array(z.enum(['SYSTEM', 'EMAIL', 'PUSH', 'WHATSAPP', 'GOOGLE_CALENDAR']))
    .min(1, 'Selecione ao menos um canal de envio.'),
});

const updateReminderSchema = createReminderSchema
  .omit({ targetType: true })
  .partial()
  .extend({ active: z.boolean().optional() });

const updateNotificationSchema = z.object({
  read: z.boolean().optional(),
  snoozeMinutes: z.coerce.number().int().min(5).max(10080).optional(),
  muted: z.boolean().optional(),
});

const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(5),
  }),
});

remindersRouter.get('/status', (_req, res) => {
  res.json({
    webPushConfigured: isWebPushConfigured(),
    vapidPublicKey: env.VAPID_PUBLIC_KEY || null,
    wahaConfigured: isWahaConfigured(),
  });
});

remindersRouter.get('/', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const actionId = typeof req.query.actionId === 'string' ? req.query.actionId : undefined;
    const indicatorYearId =
      typeof req.query.indicatorYearId === 'string' ? req.query.indicatorYearId : undefined;
    const checklistItemId =
      typeof req.query.checklistItemId === 'string' ? req.query.checklistItemId : undefined;
    const goalId = typeof req.query.goalId === 'string' ? req.query.goalId : undefined;

    const reminders = await prisma.reminder.findMany({
      where: {
        districtId: district.id,
        ...(actionId ? { actionId } : {}),
        ...(indicatorYearId ? { indicatorYearId } : {}),
        ...(checklistItemId ? { checklistItemId } : {}),
        ...(goalId ? { goalId } : {}),
      },
      include: {
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: [{ active: 'desc' }, { startDate: 'asc' }],
    });

    res.json({
      reminders: reminders.map((r) => ({
        id: r.id,
        targetType: r.targetType,
        indicatorYearId: r.indicatorYearId,
        actionId: r.actionId,
        checklistItemId: r.checklistItemId,
        goalId: r.goalId,
        title: r.title,
        message: r.message,
        frequency: r.frequency,
        daysOfWeek: r.daysOfWeek,
        dayOfMonth: r.dayOfMonth,
        monthlyRule: r.monthlyRule,
        customIntervalDays: r.customIntervalDays,
        daysBefore: r.daysBefore,
        timeOfDay: r.timeOfDay,
        startDate: r.startDate.toISOString().slice(0, 10),
        endDate: r.endDate ? r.endDate.toISOString().slice(0, 10) : null,
        recipientUserIds: r.recipientUserIds,
        channels: r.channels,
        active: r.active,
        recentDeliveries: r.deliveries.map((d) => ({
          id: d.id,
          channel: d.channel,
          status: d.status,
          scheduledForKey: d.scheduledForKey,
          lastError: d.lastError,
          sentAt: d.sentAt ? d.sentAt.toISOString() : null,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

remindersRouter.post('/', requireAdmin, async (req, res, next) => {
  try {
    const input = createReminderSchema.parse(req.body);
    const { district, user } = req.auth!;

    // Validate recipients belong to this district
    const uniqueRecipients = Array.from(new Set(input.recipientUserIds));
    const validMembers = await prisma.membership.findMany({
      where: { districtId: district.id, active: true, userId: { in: uniqueRecipients } },
      select: { userId: true },
    });
    if (validMembers.length !== uniqueRecipients.length) {
      throw new AppError(400, 'Selecione apenas destinatários ativos deste distrito.', 'INVALID_RECIPIENT');
    }

    // Validate target belongs to this district
    if (input.actionId) {
      const act = await prisma.action.findFirst({
        where: { id: input.actionId, districtId: district.id, deletedAt: null },
      });
      if (!act) throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');
    }
    if (input.indicatorYearId) {
      const iy = await prisma.indicatorYear.findFirst({
        where: { id: input.indicatorYearId, districtId: district.id },
      });
      if (!iy) throw new AppError(404, 'Item/ano não encontrado.', 'INDICATOR_YEAR_NOT_FOUND');
    }
    if (input.checklistItemId) {
      const ci = await prisma.checklistItem.findFirst({
        where: { id: input.checklistItemId, districtId: district.id },
      });
      if (!ci) throw new AppError(404, 'Pendência não encontrada.', 'CHECKLIST_NOT_FOUND');
    }
    if (input.goalId) {
      const g = await prisma.goal.findFirst({
        where: { id: input.goalId, districtId: district.id },
      });
      if (!g) throw new AppError(404, 'Meta não encontrada.', 'GOAL_NOT_FOUND');
    }

    const created = await prisma.reminder.create({
      data: {
        districtId: district.id,
        targetType: input.targetType as ReminderTargetType,
        indicatorYearId: input.indicatorYearId ?? null,
        actionId: input.actionId ?? null,
        checklistItemId: input.checklistItemId ?? null,
        goalId: input.goalId ?? null,
        title: input.title,
        message: input.message,
        frequency: input.frequency as ReminderFrequency,
        daysOfWeek: input.daysOfWeek ?? [],
        dayOfMonth: input.dayOfMonth ?? null,
        monthlyRule: input.monthlyRule ?? null,
        customIntervalDays: input.customIntervalDays ?? null,
        daysBefore: input.daysBefore ?? null,
        timeOfDay: input.timeOfDay,
        startDate: new Date(`${input.startDate}T00:00:00.000Z`),
        endDate: input.endDate ? new Date(`${input.endDate}T00:00:00.000Z`) : null,
        recipientUserIds: uniqueRecipients,
        channels: input.channels as DeliveryChannel[],
        createdById: user.id,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'REMINDER_CREATED',
      entityType: 'reminder',
      entityId: created.id,
      afterData: { title: created.title, frequency: created.frequency, channels: created.channels },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ message: 'Lembrete criado com sucesso.', reminder: created });
  } catch (err) {
    next(err);
  }
});

remindersRouter.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const input = updateReminderSchema.parse(req.body);
    const { district } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.reminder.findFirst({
      where: { id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Lembrete não encontrado.', 'REMINDER_NOT_FOUND');
    }

    const updated = await prisma.reminder.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.message !== undefined ? { message: input.message } : {}),
        ...(input.frequency !== undefined ? { frequency: input.frequency as ReminderFrequency } : {}),
        ...(input.daysOfWeek !== undefined ? { daysOfWeek: input.daysOfWeek } : {}),
        ...(input.dayOfMonth !== undefined ? { dayOfMonth: input.dayOfMonth } : {}),
        ...(input.monthlyRule !== undefined ? { monthlyRule: input.monthlyRule } : {}),
        ...(input.customIntervalDays !== undefined
          ? { customIntervalDays: input.customIntervalDays }
          : {}),
        ...(input.daysBefore !== undefined ? { daysBefore: input.daysBefore } : {}),
        ...(input.timeOfDay !== undefined ? { timeOfDay: input.timeOfDay } : {}),
        ...(input.startDate !== undefined
          ? { startDate: new Date(`${input.startDate}T00:00:00.000Z`) }
          : {}),
        ...(input.endDate !== undefined
          ? { endDate: input.endDate ? new Date(`${input.endDate}T00:00:00.000Z`) : null }
          : {}),
        ...(input.recipientUserIds !== undefined ? { recipientUserIds: input.recipientUserIds } : {}),
        ...(input.channels !== undefined ? { channels: input.channels as DeliveryChannel[] } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });

    res.json({ message: 'Lembrete atualizado.', reminder: updated });
  } catch (err) {
    next(err);
  }
});

remindersRouter.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.reminder.findFirst({
      where: { id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Lembrete não encontrado.', 'REMINDER_NOT_FOUND');
    }

    await prisma.reminder.delete({ where: { id: existing.id } });
    res.json({ message: 'Lembrete removido.' });
  } catch (err) {
    next(err);
  }
});

remindersRouter.post('/run-now', requireAdmin, async (req, res, next) => {
  try {
    const refIso = typeof req.body?.referenceDate === 'string' ? req.body.referenceDate : null;
    const refDate = refIso ? new Date(refIso) : new Date();
    const result = await processDueReminders(Number.isNaN(refDate.getTime()) ? new Date() : refDate);
    res.json({ message: 'Verificação de lembretes executada.', ...result });
  } catch (err) {
    next(err);
  }
});

// ===== USER NOTIFICATIONS (any role can read, snooze, or mute their own) =====

remindersRouter.get('/notifications', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const now = new Date();
    const notifications = await prisma.notification.findMany({
      where: {
        districtId: district.id,
        userId: user.id,
        muted: false,
        OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });

    const unreadCount = notifications.filter((n) => !n.readAt).length;
    res.json({
      unreadCount,
      notifications: notifications.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        linkUrl: n.linkUrl,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

remindersRouter.patch('/notifications/:id', async (req, res, next) => {
  try {
    const input = updateNotificationSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.notification.findFirst({
      where: { id, districtId: district.id, userId: user.id },
    });
    if (!existing) {
      throw new AppError(404, 'Notificação não encontrada.', 'NOTIFICATION_NOT_FOUND');
    }

    await prisma.notification.update({
      where: { id: existing.id },
      data: {
        ...(input.read !== undefined ? { readAt: input.read ? new Date() : null } : {}),
        ...(input.snoozeMinutes !== undefined
          ? { snoozedUntil: new Date(Date.now() + input.snoozeMinutes * 60_000) }
          : {}),
        ...(input.muted !== undefined ? { muted: input.muted } : {}),
      },
    });

    res.json({ message: 'Notificação atualizada.' });
  } catch (err) {
    next(err);
  }
});

remindersRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    await prisma.notification.updateMany({
      where: { districtId: district.id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ message: 'Todas as notificações foram marcadas como lidas.' });
  } catch (err) {
    next(err);
  }
});

// ===== WEB PUSH SUBSCRIPTIONS =====

remindersRouter.post('/push-subscribe', async (req, res, next) => {
  try {
    const input = pushSubscribeSchema.parse(req.body);
    const { user } = req.auth!;

    await prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: {
        userId: user.id,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: (req.get('user-agent') || '').slice(0, 300),
      },
      create: {
        userId: user.id,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: (req.get('user-agent') || '').slice(0, 300),
      },
    });

    res.status(201).json({ message: 'Notificações Push ativadas neste dispositivo.' });
  } catch (err) {
    next(err);
  }
});

remindersRouter.delete('/push-subscribe', async (req, res, next) => {
  try {
    const { user } = req.auth!;
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { userId: user.id, endpoint },
      });
    }
    res.json({ message: 'Inscrição Push removida.' });
  } catch (err) {
    next(err);
  }
});
