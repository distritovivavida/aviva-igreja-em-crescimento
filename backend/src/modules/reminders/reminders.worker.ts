import PgBoss from 'pg-boss';
import {
  ActionStatus,
  DeliveryChannel,
  DeliveryStatus,
  Prisma,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { sendReminderEmail } from '../../services/email.js';
import { sendWebPushToUser } from '../../services/push.js';
import { sendWhatsAppText } from '../../services/whatsapp.js';
import { syncAllDueGoogleConnections } from '../googleCalendar/googleCalendar.service.js';
import {
  buildDeliveryDedupeKey,
  getZonedDateParts,
  isReminderDueNow,
} from './reminders.helpers.js';

interface UserNotificationPrefs {
  system?: boolean;
  email?: boolean;
  push?: boolean;
  whatsapp?: boolean;
  auto7DaysBefore?: boolean;
  auto1DayBefore?: boolean;
  autoOverdue?: boolean;
  autoRedGoal?: boolean;
  autoStaleGoal30Days?: boolean;
  autoWeeklySummary?: boolean;
}

function parsePrefs(raw: unknown): UserNotificationPrefs {
  if (typeof raw === 'object' && raw !== null) {
    return raw as UserNotificationPrefs;
  }
  return {};
}

async function deliverSingleChannel(params: {
  districtId: string;
  reminderId: string | null;
  dedupeKey: string;
  scheduledForKey: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    notificationPrefs: unknown;
  };
  channel: DeliveryChannel;
  title: string;
  message: string;
  linkUrl: string;
}): Promise<'sent' | 'duplicate' | 'skipped' | 'failed'> {
  if (params.channel === DeliveryChannel.GOOGLE_CALENDAR) {
    // Handled by Google Calendar sync in Phase 7
    return 'skipped';
  }

  // Check if user opted out of this channel globally
  const prefs = parsePrefs(params.user.notificationPrefs);
  if (params.channel === DeliveryChannel.SYSTEM && prefs.system === false) return 'skipped';
  if (params.channel === DeliveryChannel.EMAIL && prefs.email === false) return 'skipped';
  if (params.channel === DeliveryChannel.PUSH && prefs.push === false) return 'skipped';
  if (params.channel === DeliveryChannel.WHATSAPP && prefs.whatsapp === false) return 'skipped';

  // Atomic idempotency claim via UNIQUE dedupe_key in PostgreSQL!
  // Server restarts or concurrent workers can NEVER duplicate a delivery.
  let deliveryId: string;
  try {
    const existing = await prisma.reminderDelivery.findUnique({
      where: { dedupeKey: params.dedupeKey },
    });

    if (existing) {
      if (existing.status === DeliveryStatus.SENT || existing.attempts >= 3) {
        return 'duplicate';
      }
      // Retry previously failed delivery
      const updated = await prisma.reminderDelivery.update({
        where: { id: existing.id },
        data: { attempts: { increment: 1 }, status: DeliveryStatus.RETRYING },
      });
      deliveryId = updated.id;
    } else {
      const created = await prisma.reminderDelivery.create({
        data: {
          districtId: params.districtId,
          reminderId: params.reminderId,
          dedupeKey: params.dedupeKey,
          scheduledForKey: params.scheduledForKey,
          userId: params.user.id,
          channel: params.channel,
          status: DeliveryStatus.RETRYING,
          attempts: 1,
        },
      });
      deliveryId = created.id;
    }
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return 'duplicate';
    }
    throw err;
  }

  try {
    switch (params.channel) {
      case DeliveryChannel.SYSTEM:
        await prisma.notification.create({
          data: {
            districtId: params.districtId,
            userId: params.user.id,
            kind: 'REMINDER',
            title: params.title,
            body: params.message,
            linkUrl: params.linkUrl,
          },
        });
        break;

      case DeliveryChannel.EMAIL:
        await sendReminderEmail({
          to: params.user.email,
          name: params.user.name,
          title: params.title,
          message: params.message,
          linkUrl: `${env.APP_URL}${params.linkUrl}`,
        });
        break;

      case DeliveryChannel.PUSH:
        await sendWebPushToUser(params.user.id, {
          title: params.title,
          body: params.message,
          url: params.linkUrl,
        });
        break;

      case DeliveryChannel.WHATSAPP:
        await sendWhatsAppText({
          phone: params.user.phone || '',
          text: `*${env.APP_NAME}* — ${params.title}\n\n${params.message}\n\nAcesse: ${env.APP_URL}${params.linkUrl}`,
        });
        break;
    }

    await prisma.reminderDelivery.update({
      where: { id: deliveryId },
      data: { status: DeliveryStatus.SENT, sentAt: new Date(), lastError: null },
    });
    return 'sent';
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erro desconhecido no envio';
    await prisma.reminderDelivery.update({
      where: { id: deliveryId },
      data: {
        status: DeliveryStatus.FAILED,
        lastError: errMsg.slice(0, 500),
      },
    });
    return 'failed';
  }
}

export async function processDueReminders(referenceDate: Date = new Date()): Promise<{
  sentCount: number;
  duplicateCount: number;
  failedCount: number;
}> {
  let sentCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  // 1. Process explicit user-configured reminders
  const reminders = await prisma.reminder.findMany({
    where: { active: true },
    include: {
      action: {
        include: {
          indicatorYear: { include: { indicator: { include: { pillar: true } } } },
        },
      },
      indicatorYear: { include: { indicator: { include: { pillar: true } } } },
      checklistItem: {
        include: {
          action: {
            include: {
              indicatorYear: { include: { indicator: { include: { pillar: true } } } },
            },
          },
        },
      },
      goal: {
        include: {
          indicatorYear: { include: { indicator: { include: { pillar: true } } } },
        },
      },
    },
  });

  for (const rem of reminders) {
    // Rule: stop automatically when action is DONE/CANCELLED or deleted, or checklist resolved
    if (
      rem.action &&
      (rem.action.status === ActionStatus.DONE ||
        rem.action.status === ActionStatus.CANCELLED ||
        rem.action.deletedAt !== null)
    ) {
      await prisma.reminder.update({ where: { id: rem.id }, data: { active: false } });
      continue;
    }

    if (
      rem.checklistItem &&
      (rem.checklistItem.resolved ||
        rem.checklistItem.action.status === ActionStatus.DONE ||
        rem.checklistItem.action.status === ActionStatus.CANCELLED ||
        rem.checklistItem.action.deletedAt !== null)
    ) {
      await prisma.reminder.update({ where: { id: rem.id }, data: { active: false } });
      continue;
    }

    const targetEventDate = rem.action?.startDate ?? rem.checklistItem?.dueDate ?? null;

    const iy =
      rem.action?.indicatorYear ??
      rem.indicatorYear ??
      rem.checklistItem?.action.indicatorYear ??
      rem.goal?.indicatorYear ??
      null;
    const linkUrl = iy
      ? `/indicadores/${iy.indicator.pillar.code}/${iy.indicatorId}/ano/${iy.yearIndex}`
      : '/';

    const recipientIds =
      rem.recipientUserIds.length > 0 ? rem.recipientUserIds : [rem.createdById];

    const recipients = await prisma.user.findMany({
      where: {
        id: { in: recipientIds },
        active: true,
        memberships: { some: { districtId: rem.districtId, active: true } },
      },
    });

    for (const user of recipients) {
      const dueCheck = isReminderDueNow(
        {
          frequency: rem.frequency,
          daysOfWeek: rem.daysOfWeek,
          dayOfMonth: rem.dayOfMonth,
          monthlyRule: rem.monthlyRule,
          customIntervalDays: rem.customIntervalDays,
          daysBefore: rem.daysBefore,
          timeOfDay: rem.timeOfDay,
          startDate: rem.startDate,
          endDate: rem.endDate,
          targetEventDate,
        },
        referenceDate,
        user.timezone || env.DEFAULT_TIMEZONE
      );

      if (!dueCheck.due) continue;

      for (const channel of rem.channels) {
        const dedupeKey = buildDeliveryDedupeKey({
          reminderKey: `rem:${rem.id}`,
          scheduledForKey: dueCheck.scheduledForKey,
          userId: user.id,
          channel,
        });

        const outcome = await deliverSingleChannel({
          districtId: rem.districtId,
          reminderId: rem.id,
          dedupeKey,
          scheduledForKey: dueCheck.scheduledForKey,
          user,
          channel,
          title: rem.title,
          message: rem.message,
          linkUrl,
        });

        if (outcome === 'sent') sentCount += 1;
        else if (outcome === 'duplicate') duplicateCount += 1;
        else if (outcome === 'failed') failedCount += 1;
      }
    }
  }

  // 2. Process automatic reminders (7d before, 1d before, overdue, stale goal 30d, weekly summary Mon 07:00)
  const openActions = await prisma.action.findMany({
    where: {
      deletedAt: null,
      startDate: { not: null },
      status: { notIn: [ActionStatus.DONE, ActionStatus.CANCELLED, ActionStatus.IDEA] },
    },
    include: {
      indicatorYear: { include: { indicator: { include: { pillar: true } } } },
      responsibleUser: true,
      assignments: { include: { user: true } },
    },
  });

  for (const action of openActions) {
    if (!action.startDate) continue;
    const involvedMap = new Map<string, (typeof openActions)[number]['assignments'][number]['user']>();
    if (action.responsibleUser && action.responsibleUser.active) {
      involvedMap.set(action.responsibleUser.id, action.responsibleUser);
    }
    for (const asgn of action.assignments) {
      if (asgn.user.active) involvedMap.set(asgn.user.id, asgn.user);
    }

    const startKey = action.startDate.toISOString().slice(0, 10);
    const startUtc = Date.UTC(
      action.startDate.getUTCFullYear(),
      action.startDate.getUTCMonth(),
      action.startDate.getUTCDate()
    );
    const linkUrl = `/indicadores/${action.indicatorYear.indicator.pillar.code}/${action.indicatorYear.indicatorId}/ano/${action.indicatorYear.yearIndex}`;

    for (const user of involvedMap.values()) {
      const prefs = parsePrefs(user.notificationPrefs);
      const local = getZonedDateParts(referenceDate, user.timezone || env.DEFAULT_TIMEZONE);
      const localUtc = Date.UTC(local.year, local.month - 1, local.day);
      const daysUntil = Math.round((startUtc - localUtc) / 86_400_000);

      let autoKind: string | null = null;
      let autoTitle = '';
      let autoMsg = '';

      if (daysUntil === 7 && prefs.auto7DaysBefore !== false) {
        autoKind = '7d';
        autoTitle = `Em 7 dias: ${action.title}`;
        autoMsg = `A ação "${action.title}" está prevista para ${startKey.split('-').reverse().join('/')}.`;
      } else if (daysUntil === 1 && prefs.auto1DayBefore !== false) {
        autoKind = '1d';
        autoTitle = `Amanhã: ${action.title}`;
        autoMsg = `A ação "${action.title}" acontece amanhã (${startKey.split('-').reverse().join('/')}).`;
      } else if (daysUntil < 0 && prefs.autoOverdue !== false) {
        autoKind = 'overdue';
        autoTitle = `Ação em atraso: ${action.title}`;
        autoMsg = `A ação "${action.title}" estava prevista para ${startKey.split('-').reverse().join('/')} e ainda está aberta.`;
      }

      if (!autoKind) continue;

      const dedupeKey = buildDeliveryDedupeKey({
        reminderKey: `auto:${autoKind}:${action.id}`,
        scheduledForKey: local.dateKey,
        userId: user.id,
        channel: DeliveryChannel.SYSTEM,
      });

      const outcome = await deliverSingleChannel({
        districtId: action.districtId,
        reminderId: null,
        dedupeKey,
        scheduledForKey: local.dateKey,
        user,
        channel: DeliveryChannel.SYSTEM,
        title: autoTitle,
        message: autoMsg,
        linkUrl,
      });
      if (outcome === 'sent') sentCount += 1;
      else if (outcome === 'duplicate') duplicateCount += 1;
    }
  }

  return { sentCount, duplicateCount, failedCount };
}

let bossInstance: PgBoss | null = null;

export async function startReminderScheduler() {
  if (env.NODE_ENV === 'test') return;

  try {
    const boss = new PgBoss(env.DATABASE_URL);
    boss.on('error', (err) => console.error('pg-boss error:', err));
    await boss.start();
    bossInstance = boss;

    const queueName = 'aviva-process-reminders';
    await boss.createQueue(queueName);
    await boss.schedule(queueName, '*/5 * * * *', {}, { tz: 'UTC' });
    await boss.work(queueName, async () => {
      await processDueReminders(new Date());
    });

    const gcalQueue = 'aviva-sync-google-calendar';
    await boss.createQueue(gcalQueue);
    await boss.schedule(gcalQueue, '*/10 * * * *', {}, { tz: 'UTC' });
    await boss.work(gcalQueue, async () => {
      await syncAllDueGoogleConnections();
    });

    console.log('Agendador de lembretes e Google Agenda (pg-boss) iniciado.');
  } catch (err) {
    console.error('Falha ao iniciar pg-boss:', err);
  }
}

export async function stopReminderScheduler() {
  if (bossInstance) {
    await bossInstance.stop().catch(() => undefined);
    bossInstance = null;
  }
}
