import { describe, expect, it } from 'vitest';
import { ActionStatus } from '@prisma/client';
import {
  detectCalendarConflicts,
  isActionOverdue,
} from '../../src/modules/calendar/calendar.helpers.js';

describe('Phase 5 — Unit tests (Calendar conflict detection & overdue badge)', () => {
  it('detects person, location and overlapping time conflicts', () => {
    const conflicts = detectCalendarConflicts([
      {
        id: 'a1',
        title: 'Treinamento Jovem',
        date: '2027-05-15',
        startTime: '15:00',
        responsibleKey: 'user-1',
        responsibleLabel: 'Pr. João',
        locationKey: 'church-1',
        locationLabel: 'IASD Central',
      },
      {
        id: 'a2',
        title: 'Reunião Anciãos',
        date: '2027-05-15',
        startTime: '15:30',
        responsibleKey: 'user-1',
        responsibleLabel: 'Pr. João',
        locationKey: 'church-2',
        locationLabel: 'IASD Norte',
      },
      {
        id: 'a3',
        title: 'Ensaio Coral',
        date: '2027-05-15',
        startTime: '15:00',
        responsibleKey: 'user-2',
        responsibleLabel: 'Maria',
        locationKey: 'church-1',
        locationLabel: 'IASD Central',
      },
    ]);

    expect(conflicts.some((c) => c.type === 'PERSON')).toBe(true);
    expect(conflicts.some((c) => c.type === 'LOCATION')).toBe(true);
  });

  it('marks overdue only for open planned/in-progress/waiting actions with past startDate', () => {
    const ref = new Date('2027-06-10T12:00:00.000Z');
    expect(isActionOverdue(ActionStatus.PLANNED, new Date('2027-06-05T00:00:00.000Z'), ref)).toBe(
      true
    );
    expect(isActionOverdue(ActionStatus.DONE, new Date('2027-06-05T00:00:00.000Z'), ref)).toBe(
      false
    );
    expect(isActionOverdue(ActionStatus.IDEA, new Date('2027-06-05T00:00:00.000Z'), ref)).toBe(
      false
    );
    expect(isActionOverdue(ActionStatus.PLANNED, new Date('2027-06-15T00:00:00.000Z'), ref)).toBe(
      false
    );
  });
});
