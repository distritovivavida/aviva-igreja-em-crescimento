import { Router } from 'express';
import { ActionStatus, MeasurementType, NumberMode, OccurrenceStatus } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { calculateProjectProgress } from '../indicators/indicators.helpers.js';
import {
  calculateItemProgress,
  calculateWeightedAverage,
  computeAggregateFarol,
  computePartialActionsCredit,
  type ItemProgressResult,
} from '../goals/goals.calc.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export async function buildDistrictDashboardData(params: {
  districtId: string;
  initialYear: number;
  selectedYearIndex: number;
  churchId?: string | null;
  referenceDate?: Date;
}) {
  const referenceDate = params.referenceDate ?? new Date();
  const churchId = params.churchId || null;

  if (churchId) {
    const church = await prisma.church.findFirst({
      where: { id: churchId, districtId: params.districtId, deletedAt: null },
    });
    if (!church) {
      throw new AppError(404, 'Igreja não encontrada neste distrito.', 'CHURCH_NOT_FOUND');
    }
  }

  const [pillars, indicators, configs, indicatorYears, churches] = await Promise.all([
    prisma.pillar.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.indicator.findMany({
      where: { OR: [{ districtId: null }, { districtId: params.districtId }] },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.districtIndicatorConfig.findMany({
      where: { districtId: params.districtId },
    }),
    prisma.indicatorYear.findMany({
      where: { districtId: params.districtId },
      include: {
        actions: {
          where: { deletedAt: null },
          include: {
            churches: { select: { churchId: true } },
            steps: {
              orderBy: { sortOrder: 'asc' },
              select: { id: true, title: true, completed: true },
            },
            checklistItems: { select: { id: true, title: true, resolved: true, dueDate: true } },
          },
          orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
        },
        constructionProjects: {
          where: { deletedAt: null, active: true },
          include: { stages: true },
        },
        occurrences: true,
        goal: {
          include: {
            entries: { orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }] },
            milestones: { orderBy: { month: 'asc' } },
            churchTargets: true,
          },
        },
      },
    }),
    prisma.church.findMany({
      where: { districtId: params.districtId, deletedAt: null },
      orderBy: { name: 'asc' },
    }),
  ]);

  const configMap = new Map(configs.map((c) => [c.indicatorId, c]));
  const iyMap = new Map<string, (typeof indicatorYears)[number]>();
  for (const iy of indicatorYears) {
    iyMap.set(`${iy.indicatorId}:${iy.yearIndex}`, iy);
  }

  const activeIndicators = indicators
    .map((ind) => {
      const cfg = configMap.get(ind.id);
      const active = cfg ? cfg.active : ind.active;
      const effectiveType = cfg?.measurementType ?? ind.measurementType;
      const effectiveNumberMode =
        effectiveType === MeasurementType.NUMBER
          ? (cfg?.numberMode ?? ind.numberMode ?? NumberMode.ACCUMULATED)
          : null;
      return {
        ...ind,
        name: cfg?.customName || ind.name,
        active,
        measurementType: effectiveType,
        numberMode: effectiveNumberMode,
      };
    })
    .filter((i) => i.active);

  function evaluateYear(yearIndex: number) {
    const calendarYear = params.initialYear + (yearIndex - 1);

    const itemResults: Array<{
      indicatorId: string;
      pillarId: string;
      pillarCode: string;
      pillarName: string;
      name: string;
      measurementType: MeasurementType;
      numberMode: NumberMode | null;
      progress: ItemProgressResult;
      totalActionsCount: number;
      plannedActionsCount: number;
      doneActionsCount: number;
      totalProjects: number;
      totalOccurrences: number;
      doneOccurrences: number;
      hasGoal: boolean;
      justification: string | null;
      goalUpdatedAt: Date | null;
      actionPreviews: Array<{
        id: string;
        title: string;
        status: ActionStatus;
        startDate: string | null;
        stepsDone: number;
        stepsTotal: number;
        steps: Array<{ id: string; title: string; completed: boolean }>;
      }>;
    }> = [];

    for (const ind of activeIndicators) {
      const iy = iyMap.get(`${ind.id}:${yearIndex}`);
      const goal = iy?.goal ?? null;

      // Filter actions by church if requested
      const actions = (iy?.actions ?? []).filter((a) => {
        if (!churchId) return true;
        return a.churchId === churchId || a.churches.some((ac) => ac.churchId === churchId);
      });
      const doneActions = actions.filter((a) => a.status === ActionStatus.DONE).length;
      const plannedActions = actions.filter(
        (a) => a.status !== ActionStatus.IDEA && a.status !== ActionStatus.CANCELLED
      ).length;

      // Filter projects by church if requested
      const projects = (iy?.constructionProjects ?? []).filter(
        (p) => !churchId || p.churchId === churchId
      );
      const activeProjectsProgress = projects.map((p) => calculateProjectProgress(p.stages));

      // Filter occurrences (occurrences are district-level)
      const occurrences = iy?.occurrences ?? [];
      const doneOccurrences = occurrences.filter((o) => o.status === OccurrenceStatus.DONE).length;
      const plannedOccurrences = occurrences.filter(
        (o) => o.status !== OccurrenceStatus.CANCELLED
      ).length;

      // Entries & target value (respecting church filter when set)
      const entries = (goal?.entries ?? []).filter((e) => !churchId || e.churchId === churchId);
      const entriesSum = entries.reduce((acc, e) => acc + e.value, 0);
      const latestEntryValue = entries.length > 0 ? entries[0].value : null;

      let effectiveTarget = goal?.targetValue ?? null;
      if (churchId && goal) {
        const churchTarget = goal.churchTargets.find((ct) => ct.churchId === churchId);
        if (churchTarget) effectiveTarget = churchTarget.targetValue;
      }

      const progress = calculateItemProgress({
        measurementType: ind.measurementType,
        numberMode: ind.numberMode,
        calendarYear,
        weight: goal?.weight ?? 1,
        targetValue: effectiveTarget,
        baselineValue: goal?.baselineValue ?? null,
        previousPeriodValue: goal?.previousPeriodValue ?? null,
        doneActionsCount: doneActions,
        plannedActionsCount: plannedActions,
        partialActionsCredit: computePartialActionsCredit(actions),
        entriesSum,
        entriesCount: entries.length,
        latestEntryValue,
        doneOccurrencesCount: doneOccurrences,
        plannedOccurrencesCount: plannedOccurrences,
        activeProjectsProgress,
        milestones: goal?.milestones ?? [],
        referenceDate,
      });

      const pillar = pillars.find((p) => p.id === ind.pillarId)!;

      itemResults.push({
        indicatorId: ind.id,
        pillarId: ind.pillarId,
        pillarCode: pillar.code,
        pillarName: pillar.name,
        name: ind.name,
        measurementType: ind.measurementType,
        numberMode: ind.numberMode,
        progress,
        totalActionsCount: actions.filter((a) => a.status !== ActionStatus.CANCELLED).length,
        plannedActionsCount: plannedActions,
        doneActionsCount: doneActions,
        totalProjects: projects.length,
        totalOccurrences: occurrences.length,
        doneOccurrences: doneOccurrences,
        hasGoal: goal?.targetValue !== null && goal?.targetValue !== undefined,
        justification: goal?.justification ?? null,
        goalUpdatedAt: goal?.updatedAt ?? null,
        actionPreviews: actions
          .filter((a) => a.status !== ActionStatus.CANCELLED)
          .map((a) => ({
            id: a.id,
            title: a.title,
            status: a.status,
            startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
            stepsDone: a.steps.filter((s) => s.completed).length,
            stepsTotal: a.steps.length,
            steps: a.steps,
          })),
      });
    }

    const pillarSummaries = pillars.map((pillar) => {
      const items = itemResults.filter((r) => r.pillarId === pillar.id);
      const avg = calculateWeightedAverage(
        items.map((i) => ({
          calculable: i.progress.calculable,
          clampedProgressPercent: i.progress.clampedProgressPercent,
          weight: i.progress.weight,
        }))
      );
      return {
        id: pillar.id,
        code: pillar.code,
        name: pillar.name,
        colorLight: pillar.colorLight,
        colorDark: pillar.colorDark,
        averagePercent: avg.average,
        calculableItems: avg.calculableCount,
        totalItems: avg.totalCount,
        itemsWithGoal: items.filter((i) => i.hasGoal).length,
        itemsWithActivity: items.filter(
          (i) =>
            i.hasGoal ||
            i.totalActionsCount > 0 ||
            i.totalProjects > 0 ||
            i.totalOccurrences > 0
        ).length,
        plannedActionsCount: items.reduce((s, i) => s + i.plannedActionsCount, 0),
        doneActionsCount: items.reduce((s, i) => s + i.doneActionsCount, 0),
        farol: computeAggregateFarol(avg.average, calendarYear, referenceDate),
        items: items.map((i) => ({
          indicatorId: i.indicatorId,
          pillarCode: i.pillarCode,
          name: i.name,
          measurementType: i.measurementType,
          hasGoal: i.hasGoal,
          justification: i.justification,
          totalActionsCount: i.totalActionsCount,
          plannedActionsCount: i.plannedActionsCount,
          doneActionsCount: i.doneActionsCount,
          totalProjects: i.totalProjects,
          totalOccurrences: i.totalOccurrences,
          doneOccurrences: i.doneOccurrences,
          actionPreviews: i.actionPreviews,
          ...i.progress,
        })),
      };
    });

    const overallAvg = calculateWeightedAverage(
      pillarSummaries.map((p) => ({
        calculable: p.averagePercent !== null,
        clampedProgressPercent: p.averagePercent,
      }))
    );

    const calculableItemsTotal = itemResults.filter((r) => r.progress.calculable).length;
    const totalItems = itemResults.length;

    return {
      yearIndex,
      calendarYear,
      overallPercent: overallAvg.average,
      farol: computeAggregateFarol(overallAvg.average, calendarYear, referenceDate),
      coverage: {
        calculableItems: calculableItemsTotal,
        totalItems,
        pillarsWithData: overallAvg.calculableCount,
        totalPillars: pillars.length,
        label: `baseado em ${calculableItemsTotal} de ${totalItems} itens`,
      },
      pillars: pillarSummaries,
      itemResults,
    };
  }

  const allYears = [1, 2, 3, 4].map((idx) => evaluateYear(idx));
  const selected = allYears[params.selectedYearIndex - 1] ?? allYears[0];
  const cycleAvg = calculateWeightedAverage(
    allYears.map((y) => ({
      calculable: y.overallPercent !== null,
      clampedProgressPercent: y.overallPercent,
    }))
  );

  // Action status breakdown for selected year
  const selectedYearRecords = indicatorYears.filter((iy) => iy.yearIndex === selected.yearIndex);
  const selectedActions = selectedYearRecords.flatMap((iy) =>
    iy.actions
      .filter((a) => !churchId || a.churchId === churchId || a.churches.some((ac) => ac.churchId === churchId))
      .map((a) => ({ ...a, indicatorId: iy.indicatorId, yearIndex: iy.yearIndex }))
  );

  const actionStatusCounts = {
    IDEA: 0,
    PLANNED: 0,
    IN_PROGRESS: 0,
    WAITING: 0,
    DONE: 0,
    CANCELLED: 0,
  };
  for (const a of selectedActions) {
    actionStatusCounts[a.status] += 1;
  }

  // Monthly realized vs expected curve for selected year (actions + entries + occurrences completed per month)
  const totalTrackable = selectedActions.filter(
    (a) => a.status !== ActionStatus.IDEA && a.status !== ActionStatus.CANCELLED
  ).length;
  const monthlySeries = MONTH_SHORT_PT.map((label, idx) => {
    const monthNum = idx + 1;
    const expectedPct = Math.round((monthNum / 12) * 100);
    const doneUpToMonth = selectedActions.filter((a) => {
      if (a.status !== ActionStatus.DONE) return false;
      const d = a.actualDate ?? a.startDate ?? a.updatedAt;
      return d.getUTCMonth() + 1 <= monthNum;
    }).length;
    const partialUpToMonth = computePartialActionsCredit(
      selectedActions.filter((a) => {
        if (a.status === ActionStatus.DONE || a.status === ActionStatus.CANCELLED) return false;
        const d = a.updatedAt;
        return d.getUTCMonth() + 1 <= monthNum;
      })
    );
    const realizedPct =
      totalTrackable > 0
        ? Math.min(100, Math.round(((doneUpToMonth + partialUpToMonth) / totalTrackable) * 100))
        : selected.overallPercent !== null && monthNum <= referenceDate.getUTCMonth() + 1
          ? Math.round(selected.overallPercent)
          : 0;
    return {
      month: monthNum,
      label,
      expected: expectedPct,
      realized: realizedPct,
    };
  });

  // Church contribution breakdown for selected year
  const churchContributions = churches.map((ch) => {
    const chActions = selectedActions.filter(
      (a) =>
        a.status !== ActionStatus.CANCELLED &&
        (a.churchId === ch.id || a.churches.some((ac) => ac.churchId === ch.id))
    );
    const chDone = chActions.filter((a) => a.status === ActionStatus.DONE).length;
    const chInProgress = chActions.filter(
      (a) =>
        a.status === ActionStatus.IN_PROGRESS ||
        (a.status !== ActionStatus.DONE && a.steps.some((s) => s.completed))
    ).length;
    const chPartial = computePartialActionsCredit(chActions);
    const chEffectiveDone = Math.round((chDone + chPartial) * 10) / 10;
    const chProgressPercent =
      chActions.length > 0
        ? Math.min(100, Math.round(((chDone + chPartial) / chActions.length) * 100))
        : 0;
    const chEntriesTotal = selectedYearRecords.reduce((sum, iy) => {
      const entries = (iy.goal?.entries ?? []).filter((e) => e.churchId === ch.id);
      return sum + entries.reduce((s, e) => s + e.value, 0);
    }, 0);
    return {
      churchId: ch.id,
      churchName: ch.name,
      totalActions: chActions.length,
      inProgressActions: chInProgress,
      doneActions: chDone,
      effectiveDoneActions: chEffectiveDone,
      progressPercent: chProgressPercent,
      entriesTotal: Math.round(chEntriesTotal * 100) / 100,
    };
  });

  // "Minha semana": upcoming actions (next 14 days), overdue actions, and pending checklist items
  const todayStart = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    )
  );
  const in14Days = new Date(todayStart.getTime() + 14 * 86_400_000);

  const indMap = new Map(activeIndicators.map((i) => [i.id, i]));
  const pillarMap = new Map(pillars.map((p) => [p.id, p]));

  const allDistrictOpenActions = indicatorYears.flatMap((iy) =>
    iy.actions
      .filter((a) => a.status !== ActionStatus.DONE && a.status !== ActionStatus.CANCELLED)
      .map((a) => {
        const ind = indMap.get(iy.indicatorId);
        const pil = ind ? pillarMap.get(ind.pillarId) : undefined;
        return {
          id: a.id,
          title: a.title,
          status: a.status,
          startDate: a.startDate ? a.startDate.toISOString().slice(0, 10) : null,
          startDateObj: a.startDate,
          indicatorId: iy.indicatorId,
          indicatorName: ind?.name ?? '',
          pillarCode: pil?.code ?? '',
          yearIndex: iy.yearIndex,
          pendingChecklistCount: a.checklistItems.filter((c) => !c.resolved).length,
        };
      })
  );

  const overdueActions = allDistrictOpenActions
    .filter((a) => a.startDateObj && a.startDateObj < todayStart)
    .sort((a, b) => a.startDateObj!.getTime() - b.startDateObj!.getTime())
    .slice(0, 8)
    .map(({ startDateObj: _, ...rest }) => rest);

  const upcomingActions = allDistrictOpenActions
    .filter((a) => a.startDateObj && a.startDateObj >= todayStart && a.startDateObj <= in14Days)
    .sort((a, b) => a.startDateObj!.getTime() - b.startDateObj!.getTime())
    .slice(0, 8)
    .map(({ startDateObj: _, ...rest }) => rest);

  // "Precisa de atenção": items in RED farol, or genuinely unstarted (no goal, no actions, no projects, no occurrences), or ACTIONS with manual goal but 0 actions
  const needsAttention = selected.itemResults
    .map((r) => {
      const hasAnyPlan =
        r.hasGoal ||
        r.progress.calculable ||
        r.totalActionsCount > 0 ||
        r.totalProjects > 0 ||
        r.totalOccurrences > 0;
      const reasons: string[] = [];
      if (r.progress.farol === 'RED') reasons.push('No vermelho');
      if (!hasAnyPlan) {
        reasons.push('Ainda sem plano');
      } else if (r.measurementType === MeasurementType.ACTIONS && r.totalActionsCount === 0) {
        reasons.push('Falta ação');
      }
      return {
        indicatorId: r.indicatorId,
        pillarCode: r.pillarCode,
        name: r.name,
        yearIndex: selected.yearIndex,
        farol: r.progress.farol,
        reasons,
      };
    })
    .filter((item) => item.reasons.length > 0)
    .sort((a, b) => {
      const aRed = a.reasons.includes('No vermelho') ? 0 : 1;
      const bRed = b.reasons.includes('No vermelho') ? 0 : 1;
      return aRed - bRed;
    });

  const itemsWithGoalCount = selected.itemResults.filter((r) => r.hasGoal).length;
  const itemsWithActivityCount = selected.itemResults.filter(
    (r) =>
      r.hasGoal || r.totalActionsCount > 0 || r.totalProjects > 0 || r.totalOccurrences > 0
  ).length;
  const totalTrackableActions =
    actionStatusCounts.PLANNED +
    actionStatusCounts.IN_PROGRESS +
    actionStatusCounts.WAITING +
    actionStatusCounts.DONE;

  const configuredItems = selected.itemResults
    .filter(
      (r) =>
        r.hasGoal || r.totalActionsCount > 0 || r.totalProjects > 0 || r.totalOccurrences > 0
    )
    .map((r) => ({
      indicatorId: r.indicatorId,
      pillarCode: r.pillarCode,
      pillarName: r.pillarName,
      name: r.name,
      measurementType: r.measurementType,
      yearIndex: selected.yearIndex,
      calendarYear: selected.calendarYear,
      hasGoal: r.hasGoal,
      justification: r.justification,
      targetValue: r.progress.targetValue,
      currentValue: r.progress.currentValue,
      progressPercent: r.progress.clampedProgressPercent,
      farol: r.progress.farol,
      plannedActionsCount: r.plannedActionsCount,
      doneActionsCount: r.doneActionsCount,
      totalActionsCount: r.totalActionsCount,
      totalProjects: r.totalProjects,
      totalOccurrences: r.totalOccurrences,
      doneOccurrences: r.doneOccurrences,
      actionPreviews: r.actionPreviews,
    }));

  return {
    selectedYearIndex: selected.yearIndex,
    calendarYear: selected.calendarYear,
    initialYear: params.initialYear,
    churchFilterId: churchId,
    overallPercent: selected.overallPercent,
    farol: selected.farol,
    coverage: selected.coverage,
    planningSummary: {
      itemsWithGoalCount,
      itemsWithActivityCount,
      totalItems: selected.itemResults.length,
      planningPercent:
        selected.itemResults.length > 0
          ? Math.round((itemsWithActivityCount / selected.itemResults.length) * 100)
          : 0,
      totalActionsPlanned: totalTrackableActions,
      totalActionsDone: actionStatusCounts.DONE,
      totalActionsIdeas: actionStatusCounts.IDEA,
    },
    configuredItems,
    cycleAveragePercent: cycleAvg.average,
    cycleYearsWithData: cycleAvg.calculableCount,
    pillars: selected.pillars,
    yearComparison: allYears.map((y) => ({
      yearIndex: y.yearIndex,
      calendarYear: y.calendarYear,
      label: `Ano ${y.yearIndex} (${y.calendarYear})`,
      percent: y.overallPercent ?? 0,
      hasData: y.overallPercent !== null,
      coverageLabel: y.coverage.label,
      farol: y.farol,
    })),
    monthlySeries,
    actionStatusCounts,
    churchContributions,
    myWeek: {
      overdueActions,
      upcomingActions,
    },
    needsAttention,
  };
}

dashboardRouter.get('/', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const currentCalendarYear = new Date().getUTCFullYear();
    const defaultYearIndex =
      currentCalendarYear >= district.initialYear &&
      currentCalendarYear <= district.initialYear + 3
        ? currentCalendarYear - district.initialYear + 1
        : 1;

    const yearParam = req.query.yearIndex ? Number(req.query.yearIndex) : defaultYearIndex;
    const selectedYearIndex =
      Number.isInteger(yearParam) && yearParam >= 1 && yearParam <= 4
        ? yearParam
        : defaultYearIndex;
    const churchId =
      typeof req.query.churchId === 'string' && req.query.churchId.trim()
        ? req.query.churchId.trim()
        : null;

    const data = await buildDistrictDashboardData({
      districtId: district.id,
      initialYear: district.initialYear,
      selectedYearIndex,
      churchId,
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});
