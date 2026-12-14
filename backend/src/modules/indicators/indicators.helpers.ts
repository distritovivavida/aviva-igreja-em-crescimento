import { ActionStatus, RecurrenceFrequency } from '@prisma/client';

export interface StageInput {
  name: string;
  weightPercent: number;
  progressPercent?: number;
  completed?: boolean;
  notes?: string | null;
}

export const DEFAULT_PROJECT_STAGES: ReadonlyArray<{ name: string; weightPercent: number }> = [
  { name: 'Terreno', weightPercent: 15 },
  { name: 'Documentação', weightPercent: 15 },
  { name: 'Projeto', weightPercent: 15 },
  { name: 'Recursos', weightPercent: 20 },
  { name: 'Execução', weightPercent: 25 },
  { name: 'Inauguração', weightPercent: 10 },
];

export interface ReadinessSummary {
  total: number;
  resolved: number;
  pending: number;
  percentage: number;
  missingTitles: string[];
}

export function calculateReadiness(
  items: ReadonlyArray<{ title: string; resolved: boolean }>
): ReadinessSummary {
  const total = items.length;
  if (total === 0) {
    return { total: 0, resolved: 0, pending: 0, percentage: 100, missingTitles: [] };
  }
  const resolved = items.filter((i) => i.resolved).length;
  const missingTitles = items.filter((i) => !i.resolved).map((i) => i.title);
  return {
    total,
    resolved,
    pending: total - resolved,
    percentage: Math.round((resolved / total) * 100),
    missingTitles,
  };
}

export function validateProjectStagesWeights(stages: ReadonlyArray<{ weightPercent: number }>): {
  valid: boolean;
  sum: number;
} {
  if (stages.length === 0) return { valid: false, sum: 0 };
  const sum = stages.reduce((acc, s) => acc + s.weightPercent, 0);
  const allNonNegative = stages.every((s) => Number.isInteger(s.weightPercent) && s.weightPercent >= 0);
  return { valid: allNonNegative && sum === 100, sum };
}

export function calculateProjectProgress(
  stages: ReadonlyArray<{ weightPercent: number; progressPercent: number; completed?: boolean }>
): number {
  if (stages.length === 0) return 0;
  const totalWeight = stages.reduce((acc, s) => acc + s.weightPercent, 0);
  if (totalWeight <= 0) return 0;
  const weighted = stages.reduce((acc, s) => {
    const pct = s.completed ? 100 : Math.max(0, Math.min(100, s.progressPercent));
    return acc + (s.weightPercent * pct) / totalWeight;
  }, 0);
  return Math.round(weighted * 10) / 10;
}

const STATUSES_REQUIRING_PLAN = new Set<ActionStatus>([
  ActionStatus.PLANNED,
  ActionStatus.IN_PROGRESS,
  ActionStatus.WAITING,
  ActionStatus.DONE,
]);

export function validatePlannedActionRequirements(action: {
  status: ActionStatus;
  startDate?: Date | string | null;
  responsibleUserId?: string | null;
  responsibleExternalName?: string | null;
  churchId?: string | null;
  customLocation?: string | null;
  onlineLink?: string | null;
  objective?: string | null;
}): { valid: boolean; missingFields: string[] } {
  if (!STATUSES_REQUIRING_PLAN.has(action.status)) {
    return { valid: true, missingFields: [] };
  }

  const missing: string[] = [];
  if (!action.startDate) {
    missing.push('data');
  }
  const hasResponsible =
    Boolean(action.responsibleUserId?.trim()) || Boolean(action.responsibleExternalName?.trim());
  if (!hasResponsible) {
    missing.push('responsável');
  }
  const hasLocation =
    Boolean(action.churchId?.trim()) ||
    Boolean(action.customLocation?.trim()) ||
    Boolean(action.onlineLink?.trim());
  if (!hasLocation) {
    missing.push('local');
  }
  if (!action.objective?.trim()) {
    missing.push('objetivo');
  }

  return { valid: missing.length === 0, missingFields: missing };
}

export function generateYearlyOccurrences(params: {
  calendarYear: number;
  frequency: RecurrenceFrequency;
  dayOfWeek?: number; // 0 (Dom) .. 6 (Sáb)
  dayOfMonth?: number; // 1 .. 31 (clamped to last day of short months)
  titlePrefix: string;
}): Array<{ title: string; scheduledDate: Date; sortOrder: number }> {
  const results: Array<{ title: string; scheduledDate: Date; sortOrder: number }> = [];

  if (params.frequency === RecurrenceFrequency.MONTHLY) {
    const desiredDay = Math.max(1, Math.min(31, params.dayOfMonth ?? 1));
    for (let month = 0; month < 12; month++) {
      const lastDay = new Date(Date.UTC(params.calendarYear, month + 1, 0)).getUTCDate();
      const clampedDay = Math.min(desiredDay, lastDay);
      const scheduledDate = new Date(Date.UTC(params.calendarYear, month, clampedDay));
      results.push({
        title: `${params.titlePrefix} — Encontro ${month + 1}`,
        scheduledDate,
        sortOrder: month + 1,
      });
    }
    return results;
  }

  const targetDow = Math.max(0, Math.min(6, params.dayOfWeek ?? 3)); // default Wednesday
  const stepDays = params.frequency === RecurrenceFrequency.WEEKLY ? 7 : 14;
  const cursor = new Date(Date.UTC(params.calendarYear, 0, 1));
  const diff = (targetDow - cursor.getUTCDay() + 7) % 7;
  cursor.setUTCDate(cursor.getUTCDate() + diff);

  let index = 1;
  while (cursor.getUTCFullYear() === params.calendarYear) {
    results.push({
      title: `${params.titlePrefix} — Encontro ${index}`,
      scheduledDate: new Date(cursor.getTime()),
      sortOrder: index,
    });
    index += 1;
    cursor.setUTCDate(cursor.getUTCDate() + stepDays);
  }

  return results;
}
