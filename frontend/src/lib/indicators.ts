export type MeasurementType = 'ACTIONS' | 'RECURRENT' | 'CONSTRUCTION' | 'PERCENTAGE' | 'NUMBER';
export type NumberMode = 'ACCUMULATED' | 'TOTAL';
export type ActionStatus = 'IDEA' | 'PLANNED' | 'IN_PROGRESS' | 'WAITING' | 'DONE' | 'CANCELLED';
export type DurationUnit = 'HOURS' | 'DAYS' | 'WEEKS';
export type RecurrenceFrequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

export interface YearInfo {
  yearIndex: number;
  calendarYear: number;
  label?: string;
}

export interface ActionStepPreview {
  id: string;
  title: string;
  completed: boolean;
}

export interface ActionPreviewItem {
  id: string;
  title: string;
  status: ActionStatus;
  startDate: string | null;
  stepsDone: number;
  stepsTotal: number;
  steps: ActionStepPreview[];
}

export interface IndicatorYearSummary {
  yearIndex: number;
  calendarYear: number;
  totalActions: number;
  plannedActions?: number;
  doneActions: number;
  totalProjects: number;
  totalOccurrences: number;
  doneOccurrences: number;
  hasGoal?: boolean;
  targetValue?: number | null;
  currentValue?: number | null;
  progressPercent?: number | null;
  farol?: 'GREEN' | 'YELLOW' | 'RED' | 'GRAY';
  justification?: string | null;
  actionPreviews?: ActionPreviewItem[];
}

export function formatMetricValue(
  value: number | null | undefined,
  measurementType: MeasurementType
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  const formatted = rounded.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return measurementType === 'PERCENTAGE' ? `${formatted}%` : formatted;
}

export function formatYearCellDisplay(
  measurementType: MeasurementType,
  ys: IndicatorYearSummary
): { filled: boolean; primary: string; secondary: string | null } {
  const hasGoal = Boolean(ys.hasGoal && ys.targetValue !== null && ys.targetValue !== undefined);
  const hasActivity =
    hasGoal || ys.totalActions > 0 || ys.totalProjects > 0 || ys.totalOccurrences > 0;

  if (!hasActivity) {
    return { filled: false, primary: '+ Planejar', secondary: null };
  }

  if (measurementType === 'CONSTRUCTION') {
    const primary = hasGoal
      ? `Meta: ${formatMetricValue(ys.targetValue, measurementType)}`
      : `${ys.totalProjects} obra(s)`;
    const secondary =
      ys.totalProjects > 0
        ? `${ys.totalProjects} obra(s)${ys.progressPercent !== null && ys.progressPercent !== undefined ? ` • ${Math.round(ys.progressPercent)}%` : ''}`
        : 'Nenhuma obra cadastrada';
    return { filled: true, primary, secondary };
  }

  if (measurementType === 'RECURRENT') {
    const primary = hasGoal
      ? `Meta: ${formatMetricValue(ys.targetValue, measurementType)}`
      : `${ys.doneOccurrences}/${ys.totalOccurrences} enc.`;
    const secondary =
      ys.totalOccurrences > 0
        ? `${ys.doneOccurrences}/${ys.totalOccurrences} encontros`
        : ys.totalActions > 0
          ? `${ys.doneActions}/${ys.totalActions} ações`
          : 'Gerar encontros';
    return { filled: true, primary, secondary };
  }

  if (measurementType === 'PERCENTAGE' || measurementType === 'NUMBER') {
    const primary = hasGoal
      ? `Meta: ${formatMetricValue(ys.targetValue, measurementType)}`
      : `Real: ${formatMetricValue(ys.currentValue, measurementType)}`;
    const realText = `Real: ${formatMetricValue(ys.currentValue ?? 0, measurementType)}`;
    const pctText =
      ys.progressPercent !== null && ys.progressPercent !== undefined
        ? ` (${Math.round(ys.progressPercent)}%)`
        : '';
    return {
      filled: true,
      primary,
      secondary: `${realText}${pctText}`,
    };
  }

  // ACTIONS
  const primary = hasGoal
    ? `Meta: ${formatMetricValue(ys.targetValue, measurementType)} ${ys.targetValue === 1 ? 'ação' : 'ações'}`
    : `${ys.doneActions}/${ys.totalActions} ações`;
  const secondary =
    ys.totalActions > 0
      ? `${ys.doneActions} concl. • ${ys.totalActions} cadastrada(s)`
      : '0 ações cadastradas';
  return { filled: true, primary, secondary };
}

export interface CatalogIndicatorItem {
  id: string;
  pillarId: string;
  code: string;
  name: string;
  defaultName: string;
  sortOrder: number;
  measurementType: MeasurementType;
  numberMode: NumberMode | null;
  isSystemDefault: boolean;
  active: boolean;
  yearSummaries: IndicatorYearSummary[];
}

export interface CatalogPillar {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  colorLight: string;
  colorDark: string;
  items: CatalogIndicatorItem[];
}

export interface MinistryAreaItem {
  id: string;
  code: string;
  name: string;
  isSystemDefault: boolean;
}

export interface DistrictMemberBrief {
  userId: string;
  name: string;
  email: string;
  role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER';
  avatarUrl: string | null;
}

export interface AnnualReviewItem {
  yearIndex: number;
  calendarYear: number;
  reviewDate: string | null;
  participants: string;
  assessment: string;
  nextSteps: string;
  completed: boolean;
}

export interface CatalogResponse {
  initialYear: number;
  years: YearInfo[];
  pillars: CatalogPillar[];
  ministryAreas: MinistryAreaItem[];
  districtMembers: DistrictMemberBrief[];
  annualReviews: AnnualReviewItem[];
}

export interface ActionStepDetail {
  id?: string;
  title: string;
  responsibleName: string | null;
  dueDate: string | null;
  completed: boolean;
}

export interface ChecklistItemDetail {
  id?: string;
  title: string;
  responsibleUserId: string | null;
  responsibleUserName?: string | null;
  responsibleExternalName: string | null;
  dueDate: string | null;
  resolved: boolean;
}

export interface ReadinessSummary {
  total: number;
  resolved: number;
  pending: number;
  percentage: number;
  missingTitles: string[];
}

export interface AttachmentDetail {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  downloadUrl: string;
  createdAt: string;
}

export interface ActionDetail {
  id: string;
  title: string;
  status: ActionStatus;
  isTemplate: boolean;
  ministryAreaId: string | null;
  ministryAreaName: string | null;
  targetAudience: string | null;
  expectedPeople: number | null;
  participatingChurches: Array<{ id: string; name: string }>;
  startDate: string | null;
  endDate: string | null;
  isDateConfirmed: boolean;
  startTime: string | null;
  recurrenceNote: string | null;
  churchId: string | null;
  churchName: string | null;
  customLocation: string | null;
  address: string | null;
  onlineLink: string | null;
  responsibleUserId: string | null;
  responsibleUserName: string | null;
  responsibleExternalName: string | null;
  externalTeam: string | null;
  guestName: string | null;
  durationValue: number | null;
  durationUnit: DurationUnit | null;
  objective: string | null;
  expectedResult: string | null;
  budgetPlannedCents: number;
  budgetSpentCents: number;
  materials: string | null;
  fundingSource: string | null;
  risksObstacles: string | null;
  planB: string | null;
  observations: string | null;
  actualDate: string | null;
  actualParticipants: number | null;
  actualResult: string | null;
  learnings: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  deletedAt: string | null;
  steps: ActionStepDetail[];
  checklistItems: ChecklistItemDetail[];
  readiness: ReadinessSummary;
  assignments: Array<{
    id: string;
    userId: string;
    userName: string;
    role: 'OWNER' | 'PARTICIPANT';
  }>;
  attachments: AttachmentDetail[];
}

export interface ProjectStageDetail {
  id?: string;
  name: string;
  weightPercent: number;
  progressPercent: number;
  completed: boolean;
  notes: string | null;
}

export interface ConstructionProjectDetail {
  id: string;
  name: string;
  city: string;
  churchId: string | null;
  churchName: string | null;
  budgetPlannedCents: number;
  budgetSpentCents: number;
  notes: string | null;
  active: boolean;
  deletedAt: string | null;
  progressPercent: number;
  stages: ProjectStageDetail[];
  attachments: AttachmentDetail[];
}

export interface OccurrenceDetail {
  id: string;
  title: string;
  scheduledDate: string;
  actualDate: string | null;
  status: 'PLANNED' | 'DONE' | 'CANCELLED';
  participantsCount: number | null;
  notes: string | null;
}

export interface ItemYearResponse {
  progress: {
    calculable: boolean;
    warning: string | null;
    rawProgressPercent: number | null;
    clampedProgressPercent: number | null;
    realGrowthPercent: number | null;
    currentValue: number | null;
    targetValue: number | null;
    expectedPercentByNow: number | null;
    farol: 'GREEN' | 'YELLOW' | 'RED' | 'GRAY';
    weight: number;
  };
  indicator: {
    id: string;
    code: string;
    name: string;
    measurementType: MeasurementType;
    numberMode: NumberMode | null;
    active: boolean;
    pillar: {
      id: string;
      code: string;
      name: string;
      colorLight: string;
      colorDark: string;
    };
  };
  indicatorYear: {
    id: string;
    yearIndex: number;
    calendarYear: number;
    notes: string;
    recurrenceFrequency: RecurrenceFrequency | null;
    recurrenceDayOfWeek: number | null;
    recurrenceDayOfMonth: number | null;
    assignments: Array<{
      id: string;
      userId: string;
      userName: string;
      role: 'OWNER' | 'PARTICIPANT';
    }>;
  };
  years: YearInfo[];
  actions: ActionDetail[];
  templates: Array<{
    id: string;
    title: string;
    ministryArea: { name: string } | null;
    objective: string | null;
  }>;
  constructionProjects: ConstructionProjectDetail[];
  occurrences: OccurrenceDetail[];
}

export const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  ACTIONS: 'Ações',
  RECURRENT: 'Recorrente',
  CONSTRUCTION: 'Obra',
  PERCENTAGE: 'Percentual (%)',
  NUMBER: 'Número',
};

export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  IDEA: 'Ideia',
  PLANNED: 'Planejado',
  IN_PROGRESS: 'Em andamento',
  WAITING: 'Aguardando',
  DONE: 'Realizado',
  CANCELLED: 'Cancelada',
};

export const DURATION_UNIT_LABELS: Record<DurationUnit, string> = {
  HOURS: 'hora(s)',
  DAYS: 'dia(s)',
  WEEKS: 'semana(s)',
};

export function formatCurrencyBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format((cents || 0) / 100);
}

export function parseCurrencyToCents(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number.parseFloat(cleaned);
  if (Number.isNaN(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function centsToInput(cents: number): string {
  if (!cents) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}
