import { describe, expect, it } from 'vitest';
import { ActionStatus, MeasurementType, NumberMode } from '@prisma/client';
import {
  calculateItemProgress,
  calculateWeightedAverage,
  computePartialActionsCredit,
  validateChurchTargetsSum,
} from '../../src/modules/goals/goals.calc.js';

describe('Phase 4 — Mandatory calculation tests (Section 11) & edge cases', () => {
  const mid2027 = new Date('2027-07-02T00:00:00.000Z'); // ~50% of 2027

  it('1. Número acumulado: meta 20, realizado 5 = 25%', () => {
    const res = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2027,
      targetValue: 20,
      entriesSum: 5,
      entriesCount: 2,
      referenceDate: mid2027,
    });
    expect(res.calculable).toBe(true);
    expect(res.rawProgressPercent).toBe(25);
    expect(res.clampedProgressPercent).toBe(25);
  });

  it('2. Número total: base 10, meta 18, atual 14 = 50%', () => {
    const res = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.TOTAL,
      calendarYear: 2027,
      baselineValue: 10,
      targetValue: 18,
      latestEntryValue: 14,
      entriesCount: 1,
      referenceDate: mid2027,
    });
    expect(res.calculable).toBe(true);
    expect(res.rawProgressPercent).toBe(50);
    expect(res.clampedProgressPercent).toBe(50);
  });

  it('3. Percentual: anterior R$ 100.000, atual R$ 106.000, alvo 12% = crescimento 6% e progresso 50%', () => {
    const res = calculateItemProgress({
      measurementType: MeasurementType.PERCENTAGE,
      calendarYear: 2027,
      previousPeriodValue: 100000,
      entriesSum: 106000,
      entriesCount: 1,
      targetValue: 12,
      referenceDate: mid2027,
    });
    expect(res.calculable).toBe(true);
    expect(res.realGrowthPercent).toBe(6);
    expect(res.rawProgressPercent).toBe(50);
    // Percentage compares directly with target growth without time proportion: 50% < 60% -> RED
    expect(res.farol).toBe('RED');
  });

  it('4. Recorrente: 9 de 12 encontros = 75%', () => {
    const res = calculateItemProgress({
      measurementType: MeasurementType.RECURRENT,
      calendarYear: 2027,
      doneOccurrencesCount: 9,
      plannedOccurrencesCount: 12,
      referenceDate: mid2027,
    });
    expect(res.calculable).toBe(true);
    expect(res.rawProgressPercent).toBe(75);
    expect(res.farol).toBe('GREEN'); // 75% vs ~50% expected => 150% >= 90%
  });

  it('5. Obra: meta 2, uma obra com 100% e outra com 50% = 75%', () => {
    const res = calculateItemProgress({
      measurementType: MeasurementType.CONSTRUCTION,
      calendarYear: 2027,
      targetValue: 2,
      activeProjectsProgress: [100, 50],
      referenceDate: mid2027,
    });
    expect(res.calculable).toBe(true);
    expect(res.rawProgressPercent).toBe(75);
  });

  it('6. Item sem meta não altera a média', () => {
    const withGoal1 = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2027,
      targetValue: 10,
      entriesSum: 8,
      referenceDate: mid2027,
    }); // 80%
    const withGoal2 = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2027,
      targetValue: 10,
      entriesSum: 4,
      referenceDate: mid2027,
    }); // 40%
    const withoutGoal = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2027,
      targetValue: null,
      entriesSum: 0,
      referenceDate: mid2027,
    }); // not calculable

    expect(withoutGoal.calculable).toBe(false);
    const avg = calculateWeightedAverage([withGoal1, withGoal2, withoutGoal]);
    expect(avg.average).toBe(60); // (80 + 40) / 2, unaffected by item without goal
    expect(avg.calculableCount).toBe(2);
    expect(avg.totalCount).toBe(3);
  });

  it('handles edge cases: zero base percentage, meta == base, clamping >100% & <0% in averages, future year GRAY', () => {
    // Base zero percentage
    const zeroBase = calculateItemProgress({
      measurementType: MeasurementType.PERCENTAGE,
      calendarYear: 2027,
      previousPeriodValue: 0,
      entriesSum: 50000,
      entriesCount: 1,
      targetValue: 10,
      referenceDate: mid2027,
    });
    expect(zeroBase.calculable).toBe(false);
    expect(zeroBase.warning).toBe('sem base de comparação');

    // Meta == base
    const equalBaseOk = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.TOTAL,
      calendarYear: 2027,
      baselineValue: 15,
      targetValue: 15,
      latestEntryValue: 16,
      referenceDate: mid2027,
    });
    expect(equalBaseOk.rawProgressPercent).toBe(100);

    const equalBaseLow = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.TOTAL,
      calendarYear: 2027,
      baselineValue: 15,
      targetValue: 15,
      latestEntryValue: 12,
      referenceDate: mid2027,
    });
    expect(equalBaseLow.rawProgressPercent).toBe(0);

    // Real value preserved (>100% and negative), clamped 0..100 in average
    const over100 = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2027,
      targetValue: 10,
      entriesSum: 15,
      referenceDate: mid2027,
    });
    expect(over100.rawProgressPercent).toBe(150);
    expect(over100.clampedProgressPercent).toBe(100);

    const negative = calculateItemProgress({
      measurementType: MeasurementType.PERCENTAGE,
      calendarYear: 2027,
      previousPeriodValue: 100000,
      entriesSum: 90000,
      entriesCount: 1,
      targetValue: 10,
      referenceDate: mid2027,
    });
    expect(negative.realGrowthPercent).toBe(-10);
    expect(negative.rawProgressPercent).toBe(-100);
    expect(negative.clampedProgressPercent).toBe(0);

    const avg = calculateWeightedAverage([over100, negative]);
    expect(avg.average).toBe(50); // (100 + 0) / 2

    // Future year is always GRAY
    const future = calculateItemProgress({
      measurementType: MeasurementType.NUMBER,
      numberMode: NumberMode.ACCUMULATED,
      calendarYear: 2029,
      targetValue: 20,
      entriesSum: 5,
      referenceDate: mid2027,
    });
    expect(future.farol).toBe('GRAY');

    // Church targets sum validation
    expect(validateChurchTargetsSum(20, [{ targetValue: 12 }, { targetValue: 8 }]).valid).toBe(true);
    expect(validateChurchTargetsSum(20, [{ targetValue: 10 }, { targetValue: 5 }]).valid).toBe(false);

    // Partial step progress advances ACTIONS indicator automatically as checklist steps are completed
    const partialCredit = computePartialActionsCredit([
      {
        status: ActionStatus.IN_PROGRESS,
        steps: [{ completed: true }, { completed: false }, { completed: false }],
      },
    ]);
    const partialRes = calculateItemProgress({
      measurementType: MeasurementType.ACTIONS,
      calendarYear: 2027,
      targetValue: null,
      doneActionsCount: 0,
      plannedActionsCount: 1,
      partialActionsCredit: partialCredit,
      referenceDate: mid2027,
    });
    expect(partialRes.calculable).toBe(true);
    expect(partialRes.rawProgressPercent).toBe(33.3);

    // Checklist steps also advance CONSTRUCTION & RECURRENT items when actions are tracked via checklist
    const constructionChecklist = calculateItemProgress({
      measurementType: MeasurementType.CONSTRUCTION,
      calendarYear: 2027,
      targetValue: 1,
      activeProjectsProgress: [0],
      doneActionsCount: 0,
      plannedActionsCount: 1,
      partialActionsCredit: 0.5, // 3/6 steps checked
      referenceDate: mid2027,
    });
    expect(constructionChecklist.calculable).toBe(true);
    expect(constructionChecklist.rawProgressPercent).toBe(50);

    const recurrentChecklist = calculateItemProgress({
      measurementType: MeasurementType.RECURRENT,
      calendarYear: 2027,
      targetValue: 1,
      doneOccurrencesCount: 0,
      plannedOccurrencesCount: 0,
      doneActionsCount: 0,
      plannedActionsCount: 1,
      partialActionsCredit: 0.5,
      referenceDate: mid2027,
    });
    expect(recurrentChecklist.calculable).toBe(true);
    expect(recurrentChecklist.rawProgressPercent).toBe(50);
  });
});
