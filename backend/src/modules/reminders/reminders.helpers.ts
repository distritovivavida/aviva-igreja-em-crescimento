import { DeliveryChannel, ReminderFrequency } from '@prisma/client';

export interface ZonedDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  dayOfWeek: number; // 0 (Sun)..6 (Sat)
  hour: number;
  minute: number;
  dateKey: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
}

export function getZonedDateParts(date: Date, timeZone: string): ZonedDateParts {
  const safeTz = (() => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone });
      return timeZone;
    } catch {
      return 'America/Campo_Grande';
    }
  })();

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = Number(map.get('year'));
  const month = Number(map.get('month'));
  const day = Number(map.get('day'));
  const rawHour = Number(map.get('hour'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.get('minute'));

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = utcDate.getUTCDay();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return { year, month, day, dayOfWeek, hour, minute, dateKey, hhmm };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDayOfMonth(year: number, month: number, desiredDay: number): number {
  return Math.min(Math.max(1, desiredDay), getDaysInMonth(year, month));
}

export function isLastWeekdayOfMonth(year: number, month: number, day: number, targetDow: number): boolean {
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (dow !== targetDow) return false;
  return day + 7 > getDaysInMonth(year, month);
}

export function buildDeliveryDedupeKey(params: {
  reminderKey: string;
  scheduledForKey: string;
  userId: string;
  channel: DeliveryChannel;
}): string {
  return `${params.reminderKey}:${params.scheduledForKey}:${params.userId}:${params.channel}`;
}

export interface ReminderScheduleCheckInput {
  frequency: ReminderFrequency;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  monthlyRule: string | null; // e.g. 'LAST_DOW_5' (last Friday)
  customIntervalDays: number | null;
  daysBefore: number | null;
  timeOfDay: string; // HH:mm
  startDate: Date;
  endDate: Date | null;
  targetEventDate?: Date | null;
}

export function isReminderDueNow(
  reminder: ReminderScheduleCheckInput,
  now: Date,
  recipientTimeZone: string
): { due: boolean; scheduledForKey: string } {
  const local = getZonedDateParts(now, recipientTimeZone);
  const startKey = reminder.startDate.toISOString().slice(0, 10);
  const endKey = reminder.endDate ? reminder.endDate.toISOString().slice(0, 10) : null;

  if (local.hhmm < reminder.timeOfDay) {
    return { due: false, scheduledForKey: local.dateKey };
  }

  if (reminder.frequency === ReminderFrequency.DAYS_BEFORE) {
    if (!reminder.targetEventDate || reminder.daysBefore === null) {
      return { due: false, scheduledForKey: local.dateKey };
    }
    const targetMs = Date.UTC(
      reminder.targetEventDate.getUTCFullYear(),
      reminder.targetEventDate.getUTCMonth(),
      reminder.targetEventDate.getUTCDate()
    );
    const dueDate = new Date(targetMs - reminder.daysBefore * 86_400_000);
    const dueKey = dueDate.toISOString().slice(0, 10);
    return { due: local.dateKey === dueKey, scheduledForKey: dueKey };
  }

  if (local.dateKey < startKey) {
    return { due: false, scheduledForKey: local.dateKey };
  }
  if (endKey && local.dateKey > endKey) {
    return { due: false, scheduledForKey: local.dateKey };
  }

  switch (reminder.frequency) {
    case ReminderFrequency.ONCE:
      return { due: local.dateKey === startKey, scheduledForKey: startKey };

    case ReminderFrequency.DAILY:
      return { due: true, scheduledForKey: local.dateKey };

    case ReminderFrequency.WEEKLY: {
      const allowed = reminder.daysOfWeek.length > 0 ? reminder.daysOfWeek : [reminder.startDate.getUTCDay()];
      return { due: allowed.includes(local.dayOfWeek), scheduledForKey: local.dateKey };
    }

    case ReminderFrequency.MONTHLY: {
      if (reminder.monthlyRule && reminder.monthlyRule.startsWith('LAST_DOW_')) {
        const targetDow = Number(reminder.monthlyRule.replace('LAST_DOW_', ''));
        if (Number.isInteger(targetDow) && targetDow >= 0 && targetDow <= 6) {
          return {
            due: isLastWeekdayOfMonth(local.year, local.month, local.day, targetDow),
            scheduledForKey: local.dateKey,
          };
        }
      }
      const desiredDay = reminder.dayOfMonth ?? reminder.startDate.getUTCDate();
      const effectiveDay = clampDayOfMonth(local.year, local.month, desiredDay);
      return { due: local.day === effectiveDay, scheduledForKey: local.dateKey };
    }

    case ReminderFrequency.CUSTOM: {
      const interval = Math.max(1, reminder.customIntervalDays ?? 7);
      const localUtc = Date.UTC(local.year, local.month - 1, local.day);
      const startUtc = Date.UTC(
        reminder.startDate.getUTCFullYear(),
        reminder.startDate.getUTCMonth(),
        reminder.startDate.getUTCDate()
      );
      const diffDays = Math.floor((localUtc - startUtc) / 86_400_000);
      return { due: diffDays >= 0 && diffDays % interval === 0, scheduledForKey: local.dateKey };
    }
  }
}
