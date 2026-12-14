import { ActionStatus, MeasurementType, NumberMode } from '@prisma/client';

export type TrafficLight = 'GREEN' | 'YELLOW' | 'RED' | 'GRAY';

export function computePartialActionsCredit(
  actions: ReadonlyArray<{
    status: ActionStatus;
    steps?: ReadonlyArray<{ completed: boolean }>;
  }>
): number {
  let credit = 0;
  for (const a of actions) {
    if (a.status === ActionStatus.DONE || a.status === ActionStatus.CANCELLED) continue;
    const steps = a.steps ?? [];
    if (steps.length === 0) continue;
    const doneSteps = steps.filter((s) => s.completed).length;
    if (doneSteps > 0) {
      credit += doneSteps / steps.length;
    }
  }
  return credit;
}

export interface ItemProgressInput {
  measurementType: MeasurementType;
  numberMode?: NumberMode | null;
  calendarYear: number;
  weight?: number;
  targetValue?: number | null;
  baselineValue?: number | null;
  previousPeriodValue?: number | null;
  // For ACTIONS
  doneActionsCount?: number;
  plannedActionsCount?: number; // PLANNED + IN_PROGRESS + WAITING + DONE (excludes IDEA & CANCELLED)
  partialActionsCredit?: number; // fractional progress from completed steps on in-progress actions
  // For NUMBER / PERCENTAGE
  entriesSum?: number;
  entriesCount?: number;
  latestEntryValue?: number | null;
  // For RECURRENT
  doneOccurrencesCount?: number;
  plannedOccurrencesCount?: number;
  // For CONSTRUCTION
  activeProjectsProgress?: number[]; // each 0..100
  // Optional milestones (month 1..12 -> expectedValue)
  milestones?: ReadonlyArray<{ month: number; expectedValue: number }>;
  referenceDate?: Date;
}

export interface ItemProgressResult {
  calculable: boolean;
  warning: string | null;
  rawProgressPercent: number | null;
  clampedProgressPercent: number | null;
  realGrowthPercent: number | null;
  currentValue: number | null;
  targetValue: number | null;
  expectedPercentByNow: number | null;
  farol: TrafficLight;
  weight: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function getYearElapsedProportion(calendarYear: number, referenceDate: Date): number | null {
  const refYear = referenceDate.getUTCFullYear();
  if (calendarYear > refYear) return null; // future year
  if (calendarYear < refYear) return 1; // past year

  const startOfYear = Date.UTC(refYear, 0, 1);
  const startOfNextYear = Date.UTC(refYear + 1, 0, 1);
  const todayUtc = Date.UTC(
    refYear,
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const elapsedDays = Math.max(1, Math.floor((todayUtc - startOfYear) / 86_400_000) + 1);
  const totalDays = Math.round((startOfNextYear - startOfYear) / 86_400_000);
  return Math.min(1, elapsedDays / totalDays);
}

function computeFarol(params: {
  calculable: boolean;
  rawProgressPercent: number | null;
  measurementType: MeasurementType;
  calendarYear: number;
  targetValue?: number | null;
  baselineValue?: number | null;
  numberMode?: NumberMode | null;
  milestones?: ReadonlyArray<{ month: number; expectedValue: number }>;
  referenceDate: Date;
}): { farol: TrafficLight; expectedPercentByNow: number | null } {
  if (!params.calculable || params.rawProgressPercent === null) {
    return { farol: 'GRAY', expectedPercentByNow: null };
  }

  const refYear = params.referenceDate.getUTCFullYear();
  if (params.calendarYear > refYear) {
    return { farol: 'GRAY', expectedPercentByNow: null };
  }

  // Rule: for PERCENTAGE, compare directly against target growth without time proportion
  if (params.measurementType === MeasurementType.PERCENTAGE) {
    const ratio = params.rawProgressPercent;
    const farol: TrafficLight = ratio >= 90 ? 'GREEN' : ratio >= 60 ? 'YELLOW' : 'RED';
    return { farol, expectedPercentByNow: 100 };
  }

  let expectedPercent = 100;
  const elapsed = getYearElapsedProportion(params.calendarYear, params.referenceDate);

  if (elapsed === null) {
    return { farol: 'GRAY', expectedPercentByNow: null };
  }

  if (
    params.milestones &&
    params.milestones.length > 0 &&
    params.targetValue !== null &&
    params.targetValue !== undefined
  ) {
    const currentMonth = params.calendarYear < refYear ? 12 : params.referenceDate.getUTCMonth() + 1;
    const sorted = [...params.milestones].sort((a, b) => a.month - b.month);
    const matching = sorted.filter((m) => m.month <= currentMonth);
    const chosen = matching.length > 0 ? matching[matching.length - 1] : null;
    if (chosen) {
      if (
        params.measurementType === MeasurementType.NUMBER &&
        params.numberMode === NumberMode.TOTAL &&
        params.baselineValue !== null &&
        params.baselineValue !== undefined &&
        params.targetValue !== params.baselineValue
      ) {
        expectedPercent = clampPercent(
          ((chosen.expectedValue - params.baselineValue) /
            (params.targetValue - params.baselineValue)) *
            100
        );
      } else if (params.targetValue > 0) {
        expectedPercent = clampPercent((chosen.expectedValue / params.targetValue) * 100);
      }
    } else {
      expectedPercent = round1(elapsed * 100);
    }
  } else {
    expectedPercent = round1(elapsed * 100);
  }

  if (expectedPercent <= 0) {
    return {
      farol: params.rawProgressPercent >= 100 ? 'GREEN' : 'GRAY',
      expectedPercentByNow: 0,
    };
  }

  const performanceRatio = (params.rawProgressPercent / expectedPercent) * 100;
  const farol: TrafficLight =
    performanceRatio >= 90 ? 'GREEN' : performanceRatio >= 60 ? 'YELLOW' : 'RED';

  return { farol, expectedPercentByNow: round1(expectedPercent) };
}

export function calculateItemProgress(input: ItemProgressInput): ItemProgressResult {
  const referenceDate = input.referenceDate ?? new Date();
  const weight = input.weight && input.weight > 0 ? input.weight : 1;

  let calculable = false;
  let warning: string | null = null;
  let rawProgress: number | null = null;
  let realGrowthPercent: number | null = null;
  let currentValue: number | null = null;
  const targetValue = input.targetValue ?? null;

  switch (input.measurementType) {
    case MeasurementType.ACTIONS: {
      const done = input.doneActionsCount ?? 0;
      const planned = input.plannedActionsCount ?? 0;
      const partial = Math.max(0, input.partialActionsCredit ?? 0);
      currentValue = done;
      const denominator =
        targetValue !== null && targetValue > 0 ? targetValue : planned > 0 ? planned : 0;

      if (denominator <= 0) {
        warning = 'Sem meta nem ações planejadas';
      } else {
        calculable = true;
        rawProgress = ((done + partial) / denominator) * 100;
      }
      break;
    }

    case MeasurementType.NUMBER: {
      const mode = input.numberMode ?? NumberMode.ACCUMULATED;
      const hasEntries = (input.entriesCount ?? 0) > 0;
      const actionDone = input.doneActionsCount ?? 0;
      const actionPlanned = input.plannedActionsCount ?? 0;
      const actionPartial = Math.max(0, input.partialActionsCredit ?? 0);
      const hasActionProgress = actionDone > 0 || actionPartial > 0;

      if (mode === NumberMode.ACCUMULATED) {
        const sum = input.entriesSum ?? 0;
        currentValue = sum;
        if (!hasEntries && sum === 0 && hasActionProgress && actionPlanned > 0) {
          calculable = true;
          rawProgress = ((actionDone + actionPartial) / actionPlanned) * 100;
        } else if (targetValue === null || targetValue <= 0) {
          warning = 'Sem meta definida';
        } else {
          calculable = true;
          rawProgress = (sum / targetValue) * 100;
        }
      } else {
        // TOTAL
        const base = input.baselineValue ?? null;
        if (!hasEntries && hasActionProgress && actionPlanned > 0) {
          currentValue = base ?? 0;
          calculable = true;
          rawProgress = ((actionDone + actionPartial) / actionPlanned) * 100;
        } else if (targetValue === null || base === null) {
          warning = 'Sem meta ou linha de base definida';
        } else {
          const actual =
            input.latestEntryValue !== null && input.latestEntryValue !== undefined
              ? input.latestEntryValue
              : base;
          currentValue = actual;
          calculable = true;
          if (targetValue === base) {
            rawProgress = actual >= targetValue ? 100 : 0;
          } else {
            rawProgress = ((actual - base) / (targetValue - base)) * 100;
          }
        }
      }
      break;
    }

    case MeasurementType.PERCENTAGE: {
      const prev = input.previousPeriodValue ?? null;
      const hasEntries = (input.entriesCount ?? 0) > 0;
      const actual = hasEntries ? (input.entriesSum ?? 0) : null;
      const actionDone = input.doneActionsCount ?? 0;
      const actionPlanned = input.plannedActionsCount ?? 0;
      const actionPartial = Math.max(0, input.partialActionsCredit ?? 0);
      currentValue = actual;

      if (actual === null && (actionDone > 0 || actionPartial > 0) && actionPlanned > 0) {
        calculable = true;
        rawProgress = ((actionDone + actionPartial) / actionPlanned) * 100;
      } else if (targetValue === null || targetValue <= 0) {
        warning = 'Sem meta de crescimento definida';
      } else if (prev === null || prev <= 0) {
        warning = 'sem base de comparação';
      } else if (actual === null) {
        warning = 'Sem lançamentos no período atual';
      } else {
        calculable = true;
        realGrowthPercent = (actual / prev - 1) * 100;
        rawProgress = (realGrowthPercent / targetValue) * 100;
      }
      break;
    }

    case MeasurementType.RECURRENT: {
      const done = input.doneOccurrencesCount ?? 0;
      const planned = input.plannedOccurrencesCount ?? 0;
      const actionDone = input.doneActionsCount ?? 0;
      const actionPlanned = input.plannedActionsCount ?? 0;
      const actionPartial = Math.max(0, input.partialActionsCredit ?? 0);

      if (planned === 0 && done === 0 && (actionPlanned > 0 || actionDone > 0 || actionPartial > 0)) {
        const actionDenom =
          targetValue !== null && targetValue > 0
            ? targetValue
            : Math.max(actionPlanned, 1);
        currentValue = actionDone;
        calculable = true;
        rawProgress = ((actionDone + actionPartial) / actionDenom) * 100;
      } else {
        const denominator = planned > 0 ? planned : targetValue && targetValue > 0 ? targetValue : 0;
        currentValue = done;

        if (denominator <= 0) {
          warning = 'Sem encontros previstos no ano';
        } else {
          calculable = true;
          rawProgress = (done / denominator) * 100;
        }
      }
      break;
    }

    case MeasurementType.CONSTRUCTION: {
      const progresses = input.activeProjectsProgress ?? [];
      const actionDone = input.doneActionsCount ?? 0;
      const actionPlanned = input.plannedActionsCount ?? 0;
      const actionPartial = Math.max(0, input.partialActionsCredit ?? 0);
      const hasActionProgress = actionDone > 0 || actionPartial > 0;
      const projectSum = progresses.reduce((acc, p) => acc + clampPercent(p), 0);

      const projDenom = Math.max(targetValue ?? 0, progresses.length);
      const projRaw = projDenom > 0 ? projectSum / projDenom : null;

      const actionDenom = Math.max(targetValue ?? 0, actionPlanned);
      const actionRaw =
        actionDenom > 0 && (hasActionProgress || progresses.length === 0)
          ? ((actionDone + actionPartial) / actionDenom) * 100
          : null;

      if (projRaw !== null && actionRaw !== null) {
        calculable = true;
        rawProgress = Math.max(projRaw, actionRaw);
        currentValue = Math.max(progresses.length, actionDone);
      } else if (projRaw !== null) {
        calculable = true;
        rawProgress = projRaw;
        currentValue = progresses.length;
      } else if (actionRaw !== null) {
        calculable = true;
        rawProgress = actionRaw;
        currentValue = actionDone;
      } else {
        currentValue = 0;
        warning = 'Sem meta nem obras ativas';
      }
      break;
    }
  }

  const roundedRaw = rawProgress !== null ? round1(rawProgress) : null;
  const clamped = roundedRaw !== null ? round1(clampPercent(roundedRaw)) : null;
  const roundedGrowth = realGrowthPercent !== null ? round1(realGrowthPercent) : null;

  const { farol, expectedPercentByNow } = computeFarol({
    calculable,
    rawProgressPercent: roundedRaw,
    measurementType: input.measurementType,
    calendarYear: input.calendarYear,
    targetValue,
    baselineValue: input.baselineValue,
    numberMode: input.numberMode,
    milestones: input.milestones,
    referenceDate,
  });

  return {
    calculable,
    warning,
    rawProgressPercent: roundedRaw,
    clampedProgressPercent: clamped,
    realGrowthPercent: roundedGrowth,
    currentValue,
    targetValue,
    expectedPercentByNow,
    farol,
    weight,
  };
}

export function calculateWeightedAverage(
  items: ReadonlyArray<{ calculable: boolean; clampedProgressPercent: number | null; weight?: number }>
): { average: number | null; calculableCount: number; totalCount: number } {
  const totalCount = items.length;
  const calculable = items.filter(
    (i) => i.calculable && i.clampedProgressPercent !== null
  );

  if (calculable.length === 0) {
    return { average: null, calculableCount: 0, totalCount };
  }

  let weightedSum = 0;
  let weightSum = 0;
  for (const item of calculable) {
    const w = item.weight && item.weight > 0 ? item.weight : 1;
    weightedSum += clampPercent(item.clampedProgressPercent!) * w;
    weightSum += w;
  }

  return {
    average: round1(weightedSum / weightSum),
    calculableCount: calculable.length,
    totalCount,
  };
}

export function computeAggregateFarol(
  average: number | null,
  calendarYear: number,
  referenceDate: Date = new Date()
): TrafficLight {
  if (average === null) return 'GRAY';
  const elapsed = getYearElapsedProportion(calendarYear, referenceDate);
  if (elapsed === null) return 'GRAY';
  const expected = elapsed * 100;
  if (expected <= 0) return 'GRAY';
  const ratio = (average / expected) * 100;
  if (ratio >= 90) return 'GREEN';
  if (ratio >= 60) return 'YELLOW';
  return 'RED';
}

export function validateChurchTargetsSum(
  targetValue: number | null | undefined,
  churchTargets: ReadonlyArray<{ targetValue: number }>
): { valid: boolean; sum: number } {
  if (churchTargets.length === 0 || targetValue === null || targetValue === undefined) {
    return { valid: true, sum: 0 };
  }
  const sum = churchTargets.reduce((acc, c) => acc + c.targetValue, 0);
  return { valid: Math.abs(sum - targetValue) <= 0.01, sum: Math.round(sum * 100) / 100 };
}
