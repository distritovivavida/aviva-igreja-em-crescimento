import { describe, expect, it } from 'vitest';
import { ActionStatus, RecurrenceFrequency } from '@prisma/client';
import {
  calculateProjectProgress,
  calculateReadiness,
  DEFAULT_PROJECT_STAGES,
  generateYearlyOccurrences,
  validatePlannedActionRequirements,
  validateProjectStagesWeights,
} from '../../src/modules/indicators/indicators.helpers.js';

describe('Phase 3 — Unit tests (Readiness, Planned rules, Works weights, Recurrences)', () => {
  it('calculates readiness index accurately and lists missing items', () => {
    expect(calculateReadiness([])).toEqual({
      total: 0,
      resolved: 0,
      pending: 0,
      percentage: 100,
      missingTitles: [],
    });

    const summary = calculateReadiness([
      { title: 'Reservar templo', resolved: true },
      { title: 'Confirmar pregador', resolved: false },
      { title: 'Imprimir apostilas', resolved: true },
      { title: 'Alugar som', resolved: false },
    ]);
    expect(summary.resolved).toBe(2);
    expect(summary.total).toBe(4);
    expect(summary.percentage).toBe(50);
    expect(summary.missingTitles).toEqual(['Confirmar pregador', 'Alugar som']);
  });

  it('validates default and custom construction stage weights summing to 100% and weighted progress', () => {
    expect(validateProjectStagesWeights(DEFAULT_PROJECT_STAGES)).toEqual({
      valid: true,
      sum: 100,
    });
    expect(validateProjectStagesWeights([{ weightPercent: 60 }, { weightPercent: 30 }]).valid).toBe(
      false
    );

    const progress = calculateProjectProgress([
      { weightPercent: 40, progressPercent: 100, completed: true },
      { weightPercent: 60, progressPercent: 50, completed: false },
    ]);
    expect(progress).toBe(70);
  });

  it('enforces IDEA (minimal) vs PLANNED (date, responsible, location, objective) rules', () => {
    const idea = validatePlannedActionRequirements({ status: ActionStatus.IDEA });
    expect(idea.valid).toBe(true);

    const incompletePlan = validatePlannedActionRequirements({ status: ActionStatus.PLANNED });
    expect(incompletePlan.valid).toBe(false);
    expect(incompletePlan.missingFields).toEqual(['data', 'responsável', 'local', 'objetivo']);

    const validPlan = validatePlannedActionRequirements({
      status: ActionStatus.PLANNED,
      startDate: '2027-03-14',
      responsibleExternalName: 'Ancião Pedro',
      customLocation: 'IASD Central',
      objective: 'Capacitar 40 líderes de jovens',
    });
    expect(validPlan.valid).toBe(true);
  });

  it('generates monthly (clamping day 31 in short months), biweekly and weekly yearly occurrences', () => {
    const monthly = generateYearlyOccurrences({
      calendarYear: 2027,
      frequency: RecurrenceFrequency.MONTHLY,
      dayOfMonth: 31,
      titlePrefix: 'Movimento de oração',
    });
    expect(monthly).toHaveLength(12);
    // Feb 2027 has 28 days, Apr 2027 has 30 days
    expect(monthly[1].scheduledDate.toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(monthly[3].scheduledDate.toISOString().slice(0, 10)).toBe('2027-04-30');

    const weekly = generateYearlyOccurrences({
      calendarYear: 2027,
      frequency: RecurrenceFrequency.WEEKLY,
      dayOfWeek: 3,
      titlePrefix: 'Rede',
    });
    expect(weekly.length).toBeGreaterThanOrEqual(52);
  });
});
