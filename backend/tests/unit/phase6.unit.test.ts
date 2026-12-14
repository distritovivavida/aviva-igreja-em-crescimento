import { describe, expect, it } from 'vitest';
import { DeliveryChannel, ReminderFrequency } from '@prisma/client';
import {
  buildDeliveryDedupeKey,
  clampDayOfMonth,
  isLastWeekdayOfMonth,
  isReminderDueNow,
} from '../../src/modules/reminders/reminders.helpers.js';
import { normalizePhoneToWhatsAppChatId } from '../../src/services/whatsapp.js';

describe('Phase 6 — Unit tests (Reminders schedule, short month clamping, timezone, dedupe key, WhatsApp phone)', () => {
  it('clamps day 31 in short months (Feb -> 28/29, Apr -> 30) and supports last Friday rule', () => {
    expect(clampDayOfMonth(2027, 2, 31)).toBe(28);
    expect(clampDayOfMonth(2028, 2, 31)).toBe(29); // leap year
    expect(clampDayOfMonth(2027, 4, 31)).toBe(30);

    // Last Friday of January 2027 is Jan 29, 2027
    expect(isLastWeekdayOfMonth(2027, 1, 29, 5)).toBe(true);
    expect(isLastWeekdayOfMonth(2027, 1, 22, 5)).toBe(false);
  });

  it('evaluates reminder due time in recipient timezone (America/Campo_Grande UTC-4)', () => {
    // 12:30 UTC = 08:30 America/Campo_Grande
    const nowUtc = new Date('2027-02-28T12:30:00.000Z');
    const due = isReminderDueNow(
      {
        frequency: ReminderFrequency.MONTHLY,
        daysOfWeek: [],
        dayOfMonth: 31, // clamped to Feb 28!
        monthlyRule: null,
        customIntervalDays: null,
        daysBefore: null,
        timeOfDay: '08:00',
        startDate: new Date('2027-01-01T00:00:00.000Z'),
        endDate: null,
      },
      nowUtc,
      'America/Campo_Grande'
    );
    expect(due.due).toBe(true);
    expect(due.scheduledForKey).toBe('2027-02-28');

    // Before 08:00 local (11:00 UTC = 07:00 Campo Grande) -> not due yet
    const earlyUtc = new Date('2027-02-28T11:00:00.000Z');
    const notYet = isReminderDueNow(
      {
        frequency: ReminderFrequency.MONTHLY,
        daysOfWeek: [],
        dayOfMonth: 31,
        monthlyRule: null,
        customIntervalDays: null,
        daysBefore: null,
        timeOfDay: '08:00',
        startDate: new Date('2027-01-01T00:00:00.000Z'),
        endDate: null,
      },
      earlyUtc,
      'America/Campo_Grande'
    );
    expect(notYet.due).toBe(false);
  });

  it('generates deterministic unique dedupe keys and normalizes Brazilian WhatsApp phones', () => {
    const k1 = buildDeliveryDedupeKey({
      reminderKey: 'rem:1',
      scheduledForKey: '2027-03-10',
      userId: 'u-1',
      channel: DeliveryChannel.WHATSAPP,
    });
    const k2 = buildDeliveryDedupeKey({
      reminderKey: 'rem:1',
      scheduledForKey: '2027-03-10',
      userId: 'u-1',
      channel: DeliveryChannel.WHATSAPP,
    });
    expect(k1).toBe(k2);
    expect(normalizePhoneToWhatsAppChatId('(67) 99999-1234')).toBe('5567999991234@c.us');
    expect(normalizePhoneToWhatsAppChatId('5567999991234')).toBe('5567999991234@c.us');
    expect(normalizePhoneToWhatsAppChatId('123')).toBeNull();
  });
});
