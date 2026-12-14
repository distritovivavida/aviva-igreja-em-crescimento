import fs from 'node:fs';
import path from 'node:path';
import { ActionStatus, MeasurementType, NumberMode, OccurrenceStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';
import { calculateProjectProgress } from '../indicators/indicators.helpers.js';
import {
  calculateItemProgress,
  calculateWeightedAverage,
  computeAggregateFarol,
  computePartialActionsCredit,
  type TrafficLight,
} from '../goals/goals.calc.js';

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  ACTIONS: 'Ações',
  RECURRENT: 'Recorrente',
  CONSTRUCTION: 'Obra',
  PERCENTAGE: 'Percentual',
  NUMBER: 'Número',
};

const FAROL_LABELS: Record<TrafficLight, string> = {
  GREEN: 'No prazo',
  YELLOW: 'Atenção',
  RED: 'Atrasado',
  GRAY: 'Sem dados',
};

const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  IDEA: 'Ideia',
  PLANNED: 'Planejado',
  IN_PROGRESS: 'Em andamento',
  WAITING: 'Aguardando',
  DONE: 'Realizado',
  CANCELLED: 'Cancelado',
};

function formatDateBr(date: Date | null | undefined): string {
  if (!date) return '—';
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatNumberBr(value: number | null | undefined, isPercent = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  const formatted = rounded.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return isPercent ? `${formatted}%` : formatted;
}

function resolveOfficialPngIconPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'frontend', 'public', 'brand', 'icon.png'),
    path.resolve(process.cwd(), '..', 'frontend', 'public', 'brand', 'icon.png'),
    path.resolve(process.cwd(), 'public', 'brand', 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 0) return candidate;
    }
  }
  return null;
}

export interface SheetCellSummary {
  yearIndex: number;
  calendarYear: number;
  targetValue: number | null;
  currentValue: number | null;
  progressPercent: number | null;
  farol: TrafficLight;
  compactText: string;
}

export interface SheetItemRow {
  indicatorId: string;
  pillarCode: string;
  pillarName: string;
  pillarOrder: number;
  name: string;
  measurementType: MeasurementType;
  numberMode: NumberMode | null;
  years: SheetCellSummary[];
}

export interface ReportDataset {
  generatedAt: Date;
  district: {
    id: string;
    name: string;
    association: string;
    systemName: string;
    initialYear: number;
  };
  pastorName: string;
  filter: {
    yearIndex: number;
    calendarYear: number;
    month: number | null;
    churchId: string | null;
    churchName: string | null;
    pillarCode: string | null;
  };
  pillars: Array<{
    id: string;
    code: string;
    name: string;
    sortOrder: number;
    averagePercent: number | null;
    farol: TrafficLight;
    items: SheetItemRow[];
  }>;
  overallPercent: number | null;
  overallFarol: TrafficLight;
  coverageLabel: string;
  annualReviews: Array<{
    yearIndex: number;
    calendarYear: number;
    completed: boolean;
    reviewDate: string | null;
    participants: string | null;
    assessment: string | null;
    nextSteps: string | null;
  }>;
  churchesSummary: Array<{
    id: string;
    name: string;
    city: string;
    memberCount: number;
    totalActions: number;
    doneActions: number;
    entriesTotal: number;
  }>;
  periodActions: Array<{
    id: string;
    title: string;
    pillarName: string;
    indicatorName: string;
    yearIndex: number;
    calendarYear: number;
    status: ActionStatus;
    startDate: string | null;
    location: string;
    responsible: string;
    budgetPlanned: number | null;
    budgetSpent: number | null;
    readinessText: string;
  }>;
}

export async function buildReportDataset(params: {
  districtId: string;
  yearIndex?: number;
  month?: number | null;
  churchId?: string | null;
  pillarCode?: string | null;
}): Promise<ReportDataset> {
  const district = await prisma.district.findUnique({ where: { id: params.districtId } });
  if (!district) {
    throw new AppError(404, 'Distrito não encontrado.', 'DISTRICT_NOT_FOUND');
  }

  let churchName: string | null = null;
  if (params.churchId) {
    const church = await prisma.church.findFirst({
      where: { id: params.churchId, districtId: district.id, deletedAt: null },
    });
    if (!church) {
      throw new AppError(404, 'Igreja não encontrada neste distrito.', 'CHURCH_NOT_FOUND');
    }
    churchName = church.name;
  }

  const selectedYearIndex =
    params.yearIndex && params.yearIndex >= 1 && params.yearIndex <= 4 ? params.yearIndex : 1;
  const selectedMonth =
    params.month && params.month >= 1 && params.month <= 12 ? params.month : null;
  const referenceDate = new Date();

  const [primaryMembership, pillars, indicators, configs, indicatorYears, annualReviews, churches] =
    await Promise.all([
      prisma.membership.findFirst({
        where: { districtId: district.id, role: 'PRIMARY_ADMIN', active: true },
        include: { user: { select: { name: true } } },
      }),
      prisma.pillar.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.indicator.findMany({
        where: { OR: [{ districtId: null }, { districtId: district.id }] },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.districtIndicatorConfig.findMany({
        where: { districtId: district.id },
      }),
      prisma.indicatorYear.findMany({
        where: { districtId: district.id },
        include: {
          actions: {
            where: { deletedAt: null },
            include: {
              church: { select: { name: true } },
              churches: { select: { churchId: true } },
              responsibleUser: { select: { name: true } },
              steps: { select: { completed: true } },
              checklistItems: { select: { resolved: true } },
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
      prisma.annualReview.findMany({
        where: { districtId: district.id },
        orderBy: { yearIndex: 'asc' },
      }),
      prisma.church.findMany({
        where: { districtId: district.id, deletedAt: null },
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

  const filteredPillars = params.pillarCode
    ? pillars.filter((p) => p.code === params.pillarCode)
    : pillars;

  const periodActions: ReportDataset['periodActions'] = [];
  const pillarRows: ReportDataset['pillars'] = [];

  for (const pillar of filteredPillars) {
    const pillarIndicators = activeIndicators.filter((i) => i.pillarId === pillar.id);
    const items: SheetItemRow[] = [];

    for (const ind of pillarIndicators) {
      const years: SheetCellSummary[] = [];

      for (let yi = 1; yi <= 4; yi++) {
        const calendarYear = district.initialYear + (yi - 1);
        const iy = iyMap.get(`${ind.id}:${yi}`);
        const goal = iy?.goal ?? null;

        const actions = (iy?.actions ?? []).filter((a) => {
          if (
            params.churchId &&
            a.churchId !== params.churchId &&
            !a.churches.some((ac) => ac.churchId === params.churchId)
          ) {
            return false;
          }
          if (selectedMonth && yi === selectedYearIndex) {
            const ref = a.actualDate ?? a.startDate ?? a.createdAt;
            return ref.getUTCMonth() + 1 === selectedMonth;
          }
          return true;
        });

        if (yi === selectedYearIndex) {
          for (const a of actions) {
            const totalChecklist = a.checklistItems.length;
            const resolvedChecklist = a.checklistItems.filter((c) => c.resolved).length;
            periodActions.push({
              id: a.id,
              title: a.title,
              pillarName: pillar.name,
              indicatorName: ind.name,
              yearIndex: yi,
              calendarYear,
              status: a.status,
              startDate: a.startDate ? formatDateBr(a.startDate) : null,
              location: a.church?.name || a.customLocation || (a.onlineLink ? 'Online' : '—'),
              responsible: a.responsibleUser?.name || a.responsibleExternalName || '—',
              budgetPlanned: a.budgetPlannedCents ? a.budgetPlannedCents / 100 : null,
              budgetSpent: a.budgetSpentCents ? a.budgetSpentCents / 100 : null,
              readinessText:
                totalChecklist > 0 ? `${resolvedChecklist}/${totalChecklist}` : 'Sem pendências',
            });
          }
        }

        const doneActions = actions.filter((a) => a.status === ActionStatus.DONE).length;
        const plannedActions = actions.filter(
          (a) => a.status !== ActionStatus.IDEA && a.status !== ActionStatus.CANCELLED
        ).length;

        const projects = (iy?.constructionProjects ?? []).filter(
          (p) => !params.churchId || p.churchId === params.churchId
        );
        const activeProjectsProgress = projects.map((p) => calculateProjectProgress(p.stages));

        const occurrences = (iy?.occurrences ?? []).filter((o) => {
          if (selectedMonth && yi === selectedYearIndex) {
            return o.scheduledDate.getUTCMonth() + 1 === selectedMonth;
          }
          return true;
        });
        const doneOccurrences = occurrences.filter((o) => o.status === OccurrenceStatus.DONE).length;
        const plannedOccurrences = occurrences.filter(
          (o) => o.status !== OccurrenceStatus.CANCELLED
        ).length;

        const entries = (goal?.entries ?? []).filter((e) => {
          if (params.churchId && e.churchId !== params.churchId) return false;
          if (selectedMonth && yi === selectedYearIndex) {
            return e.entryDate.getUTCMonth() + 1 === selectedMonth;
          }
          return true;
        });
        const entriesSum = entries.reduce((acc, e) => acc + e.value, 0);
        const latestEntryValue = entries.length > 0 ? entries[0].value : null;

        let effectiveTarget = goal?.targetValue ?? null;
        if (params.churchId && goal) {
          const ct = goal.churchTargets.find((t) => t.churchId === params.churchId);
          if (ct) effectiveTarget = ct.targetValue;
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

        let compactText = '—';
        if (ind.measurementType === MeasurementType.PERCENTAGE) {
          if (effectiveTarget !== null || progress.currentValue !== null) {
            compactText = `${formatNumberBr(progress.currentValue, true)} / ${formatNumberBr(effectiveTarget, true)}`;
          } else {
            compactText = '___ %';
          }
        } else if (ind.measurementType === MeasurementType.ACTIONS) {
          const denom = effectiveTarget ?? (plannedActions > 0 ? plannedActions : null);
          if (denom !== null) {
            compactText = `${doneActions}/${denom} (${progress.clampedProgressPercent !== null ? `${Math.round(progress.clampedProgressPercent)}%` : '—'})`;
          }
        } else if (ind.measurementType === MeasurementType.CONSTRUCTION) {
          if (projects.length > 0) {
            compactText = `${projects.length} obra(s) — ${Math.round(progress.clampedProgressPercent ?? 0)}%`;
          }
        } else if (ind.measurementType === MeasurementType.RECURRENT) {
          if (plannedOccurrences > 0) {
            compactText = `${doneOccurrences}/${plannedOccurrences} (${Math.round(progress.clampedProgressPercent ?? 0)}%)`;
          }
        } else if (
          effectiveTarget !== null ||
          entries.length > 0 ||
          (progress.currentValue !== null && progress.currentValue !== 0)
        ) {
          compactText = `${formatNumberBr(progress.currentValue)} / ${formatNumberBr(effectiveTarget)}`;
        }

        years.push({
          yearIndex: yi,
          calendarYear,
          targetValue: effectiveTarget,
          currentValue: progress.currentValue,
          progressPercent: progress.clampedProgressPercent,
          farol: progress.farol,
          compactText,
        });
      }

      items.push({
        indicatorId: ind.id,
        pillarCode: pillar.code,
        pillarName: pillar.name,
        pillarOrder: pillar.sortOrder,
        name: ind.name,
        measurementType: ind.measurementType,
        numberMode: ind.numberMode,
        years,
      });
    }

    const selectedItemsProgress = items.map((item) => {
      const cell = item.years[selectedYearIndex - 1];
      return {
        calculable: cell.progressPercent !== null,
        clampedProgressPercent: cell.progressPercent,
      };
    });
    const avg = calculateWeightedAverage(selectedItemsProgress);

    pillarRows.push({
      id: pillar.id,
      code: pillar.code,
      name: pillar.name,
      sortOrder: pillar.sortOrder,
      averagePercent: avg.average,
      farol: computeAggregateFarol(
        avg.average,
        district.initialYear + (selectedYearIndex - 1),
        referenceDate
      ),
      items,
    });
  }

  const allSelectedItems = pillarRows.flatMap((p) =>
    p.items.map((i) => i.years[selectedYearIndex - 1])
  );
  const calculableCount = allSelectedItems.filter((c) => c.progressPercent !== null).length;
  const overallAvg = calculateWeightedAverage(
    pillarRows.map((p) => ({
      calculable: p.averagePercent !== null,
      clampedProgressPercent: p.averagePercent,
    }))
  );

  // Churches summary for selected year
  const selectedYearRecords = indicatorYears.filter((iy) => iy.yearIndex === selectedYearIndex);
  const churchesSummary = churches.map((ch) => {
    const chActions = selectedYearRecords.flatMap((iy) =>
      iy.actions.filter(
        (a) =>
          a.status !== ActionStatus.CANCELLED &&
          (a.churchId === ch.id || a.churches.some((ac) => ac.churchId === ch.id)) &&
          (!selectedMonth || (a.actualDate ?? a.startDate ?? a.createdAt).getUTCMonth() + 1 === selectedMonth)
      )
    );
    const doneActions = chActions.filter((a) => a.status === ActionStatus.DONE).length;
    const entriesTotal = selectedYearRecords.reduce((sum, iy) => {
      const entries = (iy.goal?.entries ?? []).filter(
        (e) =>
          e.churchId === ch.id &&
          (!selectedMonth || e.entryDate.getUTCMonth() + 1 === selectedMonth)
      );
      return sum + entries.reduce((s, e) => s + e.value, 0);
    }, 0);
    return {
      id: ch.id,
      name: ch.name,
      city: ch.city,
      memberCount: ch.memberCount,
      totalActions: chActions.length,
      doneActions,
      entriesTotal: Math.round(entriesTotal * 100) / 100,
    };
  });

  const reviewMap = new Map(annualReviews.map((r) => [r.yearIndex, r]));
  const reviewsList = [1, 2, 3, 4].map((yi) => {
    const r = reviewMap.get(yi);
    return {
      yearIndex: yi,
      calendarYear: district.initialYear + (yi - 1),
      completed: r?.completed ?? false,
      reviewDate: r?.reviewDate ? formatDateBr(r.reviewDate) : null,
      participants: r?.participants ?? null,
      assessment: r?.assessment ?? null,
      nextSteps: r?.nextSteps ?? null,
    };
  });

  return {
    generatedAt: referenceDate,
    district: {
      id: district.id,
      name: district.name,
      association: district.association,
      systemName: district.systemName,
      initialYear: district.initialYear,
    },
    pastorName: primaryMembership?.user.name ?? 'Não informado',
    filter: {
      yearIndex: selectedYearIndex,
      calendarYear: district.initialYear + (selectedYearIndex - 1),
      month: selectedMonth,
      churchId: params.churchId ?? null,
      churchName,
      pillarCode: params.pillarCode ?? null,
    },
    pillars: pillarRows,
    overallPercent: overallAvg.average,
    overallFarol: computeAggregateFarol(
      overallAvg.average,
      district.initialYear + (selectedYearIndex - 1),
      referenceDate
    ),
    coverageLabel: `baseado em ${calculableCount} de ${allSelectedItems.length} itens`,
    annualReviews: reviewsList,
    churchesSummary,
    periodActions,
  };
}

function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/**
 * Generates the official "Igreja em Crescimento" 6-block x 4-year PDF sheet
 * strictly in LIGHT THEME for printing and official presentation.
 */
export async function generateOfficialSheetPdf(data: ReportDataset): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: 28,
    info: {
      Title: `${data.district.systemName} — Ficha 4 Anos (${data.district.name})`,
      Author: data.pastorName,
    },
  });

  const pageWidth = doc.page.width;
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;
  const primaryBlue = '#1F4E79';
  const accentGold = '#B6892C';
  const softHeaderBg = '#EBF2F8';
  const borderColor = '#CBD5E1';
  const textDark = '#1E293B';
  const textMuted = '#475569';

  // Top light banner (always light theme)
  doc.rect(margin, margin, contentWidth, 64).fill('#F4F8FC').stroke(borderColor);

  const logoPath = resolveOfficialPngIconPath();
  let headerTextX = margin + 12;
  if (logoPath) {
    try {
      doc.image(logoPath, margin + 10, margin + 10, { fit: [42, 42] });
      headerTextX = margin + 62;
    } catch {
      // ignore invalid image file, keep clean typography fallback
    }
  }

  doc
    .fillColor(textMuted)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(`ASSOCIAÇÃO ${data.district.association.toUpperCase()}`, headerTextX, margin + 10);

  doc
    .fillColor(primaryBlue)
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(data.district.systemName.toUpperCase(), headerTextX, margin + 22);

  doc
    .fillColor(accentGold)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(
      `CICLO DE 4 ANOS (${data.district.initialYear} A ${data.district.initialYear + 3})`,
      headerTextX,
      margin + 44
    );

  // Pastor & District right-aligned box
  const infoX = margin + contentWidth - 195;
  doc
    .fillColor(textDark)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(`PASTOR: `, infoX, margin + 12, { continued: true })
    .font('Helvetica')
    .text(data.pastorName);
  doc
    .font('Helvetica-Bold')
    .text(`DISTRITO: `, infoX, margin + 26, { continued: true })
    .font('Helvetica')
    .text(data.district.name);
  doc
    .font('Helvetica-Bold')
    .fillColor(textMuted)
    .fontSize(7.5)
    .text(`EMITIDO EM: ${formatDateBr(data.generatedAt)}`, infoX, margin + 43);

  // Table header
  let y = margin + 74;
  const colBlockW = 78;
  const colItemW = 158;
  const colYearW = (contentWidth - colBlockW - colItemW) / 4;

  const drawTableHeader = (topY: number) => {
    doc.rect(margin, topY, contentWidth, 20).fill(primaryBlue);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
    doc.text('INDICADOR', margin + 5, topY + 6, { width: colBlockW - 6 });
    doc.text('ITEM', margin + colBlockW + 5, topY + 6, { width: colItemW - 8 });
    for (let yi = 1; yi <= 4; yi++) {
      const cx = margin + colBlockW + colItemW + (yi - 1) * colYearW;
      const calYear = data.district.initialYear + (yi - 1);
      doc.text(`ANO ${yi} (${calYear})`, cx + 3, topY + 6, {
        width: colYearW - 6,
        align: 'center',
      });
    }
    return topY + 20;
  };

  y = drawTableHeader(y);

  for (const pillar of data.pillars) {
    const rowHeight = 19;
    const blockHeight = pillar.items.length * rowHeight;

    if (y + blockHeight > doc.page.height - 105) {
      doc.addPage();
      y = drawTableHeader(margin);
    }

    // Pillar left block cell spanning all its items
    doc
      .rect(margin, y, colBlockW, blockHeight)
      .fill(softHeaderBg)
      .stroke(borderColor);

    const numLabel = String(pillar.sortOrder).padStart(2, '0');
    const titleOnly = pillar.name.replace(/^\d+\s*/, '').toUpperCase();
    doc
      .fillColor(primaryBlue)
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(titleOnly, margin + 4, y + Math.max(4, blockHeight / 2 - 14), {
        width: colBlockW - 8,
        align: 'center',
      });
    doc
      .fillColor(accentGold)
      .font('Helvetica-Bold')
      .fontSize(14)
      .text(numLabel, margin + 4, y + Math.max(14, blockHeight / 2 - 2), {
        width: colBlockW - 8,
        align: 'center',
      });

    for (let idx = 0; idx < pillar.items.length; idx++) {
      const item = pillar.items[idx];
      const rowY = y + idx * rowHeight;
      const rowBg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';

      doc
        .rect(margin + colBlockW, rowY, colItemW, rowHeight)
        .fill(rowBg)
        .stroke(borderColor);
      doc
        .fillColor(textDark)
        .font('Helvetica')
        .fontSize(7.5)
        .text(item.name, margin + colBlockW + 5, rowY + 5, {
          width: colItemW - 8,
          height: rowHeight - 4,
          ellipsis: true,
        });

      for (let yi = 0; yi < 4; yi++) {
        const cell = item.years[yi];
        const cx = margin + colBlockW + colItemW + yi * colYearW;
        doc.rect(cx, rowY, colYearW, rowHeight).fill(rowBg).stroke(borderColor);
        doc
          .fillColor(cell.compactText === '—' || cell.compactText === '___ %' ? '#94A3B8' : textDark)
          .font(cell.progressPercent !== null ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(7)
          .text(cell.compactText, cx + 3, rowY + 5.5, {
            width: colYearW - 6,
            align: 'center',
            ellipsis: true,
          });
      }
    }

    y += blockHeight + 4;
  }

  // Bottom: Acompanhamento anual do pastor e do campo
  if (y + 72 > doc.page.height - margin) {
    doc.addPage();
    y = margin;
  }

  doc.rect(margin, y, contentWidth, 66).fill('#F4F8FC').stroke(primaryBlue);
  doc
    .fillColor(primaryBlue)
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('ACOMPANHAMENTO ANUAL DO PASTOR E DO CAMPO', margin + 10, y + 8);

  const boxW = (contentWidth - 20) / 4;
  for (let i = 0; i < data.annualReviews.length; i++) {
    const rev = data.annualReviews[i];
    const bx = margin + 10 + i * boxW;
    const by = y + 24;
    const mark = rev.completed ? '[X]' : '[  ]';
    doc
      .fillColor(textDark)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(`${mark} Ano ${rev.yearIndex} (${rev.calendarYear})`, bx, by, { width: boxW - 6 });
    doc
      .fillColor(textMuted)
      .font('Helvetica')
      .fontSize(7)
      .text(rev.reviewDate ? `Data: ${rev.reviewDate}` : 'Pendente', bx, by + 13, {
        width: boxW - 6,
      });
    if (rev.assessment) {
      doc.text(rev.assessment, bx, by + 23, {
        width: boxW - 8,
        height: 16,
        ellipsis: true,
      });
    }
  }

  return pdfToBuffer(doc);
}

/**
 * Generates a detailed Monthly or Annual PDF Report by indicator & church (always light theme).
 */
export async function generatePeriodReportPdf(data: ReportDataset): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: 34,
    info: {
      Title: `Relatório ${data.filter.calendarYear} — ${data.district.name}`,
      Author: data.pastorName,
    },
  });

  const margin = 34;
  const contentWidth = doc.page.width - margin * 2;
  const primaryBlue = '#1F4E79';
  const borderColor = '#CBD5E1';
  const textDark = '#1E293B';
  const textMuted = '#475569';

  const periodLabel = data.filter.month
    ? `${MONTH_NAMES_PT[data.filter.month - 1]} de ${data.filter.calendarYear} (Ano ${data.filter.yearIndex})`
    : `Anual — Ano ${data.filter.yearIndex} (${data.filter.calendarYear})`;

  // Header
  doc.rect(margin, margin, contentWidth, 68).fill('#F4F8FC').stroke(borderColor);
  doc
    .fillColor(primaryBlue)
    .font('Helvetica-Bold')
    .fontSize(15)
    .text(`${data.district.systemName} — Relatório Detalhado`, margin + 12, margin + 10);
  doc
    .fillColor(textDark)
    .font('Helvetica')
    .fontSize(9)
    .text(
      `Distrito: ${data.district.name} (${data.district.association}) • Pastor: ${data.pastorName}`,
      margin + 12,
      margin + 30
    );
  doc
    .fillColor(textMuted)
    .fontSize(8.5)
    .text(
      `Período: ${periodLabel} • Igreja: ${data.filter.churchName ?? 'Todas as igrejas'} • Emitido em: ${formatDateBr(data.generatedAt)}`,
      margin + 12,
      margin + 46
    );

  // Executive KPIs
  let y = margin + 80;
  doc.rect(margin, y, contentWidth, 34).fill('#EBF2F8').stroke(borderColor);
  doc
    .fillColor(primaryBlue)
    .font('Helvetica-Bold')
    .fontSize(10)
    .text(
      `Progresso Geral: ${data.overallPercent !== null ? `${Math.round(data.overallPercent)}%` : 'Sem dados'} (${FAROL_LABELS[data.overallFarol]})`,
      margin + 12,
      y + 10
    );
  doc
    .fillColor(textMuted)
    .font('Helvetica')
    .fontSize(8.5)
    .text(`Cobertura: ${data.coverageLabel}`, margin + contentWidth - 200, y + 11, {
      width: 188,
      align: 'right',
    });

  y += 46;

  // Indicators breakdown
  for (const pillar of data.pillars) {
    if (y > doc.page.height - 100) {
      doc.addPage();
      y = margin;
    }

    doc.rect(margin, y, contentWidth, 20).fill(primaryBlue);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(
        `${pillar.name} — ${pillar.averagePercent !== null ? `${Math.round(pillar.averagePercent)}%` : 'Sem dados'} (${FAROL_LABELS[pillar.farol]})`,
        margin + 8,
        y + 5
      );
    y += 22;

    // Column headers
    doc.rect(margin, y, contentWidth, 16).fill('#F1F5F9').stroke(borderColor);
    doc.fillColor(textMuted).font('Helvetica-Bold').fontSize(7.5);
    doc.text('Item', margin + 6, y + 4, { width: 205 });
    doc.text('Tipo', margin + 215, y + 4, { width: 65 });
    doc.text('Meta', margin + 282, y + 4, { width: 60, align: 'right' });
    doc.text('Realizado', margin + 345, y + 4, { width: 65, align: 'right' });
    doc.text('Progresso', margin + 415, y + 4, { width: 55, align: 'right' });
    doc.text('Farol', margin + 474, y + 4, { width: 50, align: 'center' });
    y += 16;

    for (const item of pillar.items) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = margin;
      }
      const cell = item.years[data.filter.yearIndex - 1];
      const isPct = item.measurementType === MeasurementType.PERCENTAGE;
      doc.rect(margin, y, contentWidth, 17).fill('#FFFFFF').stroke('#E2E8F0');
      doc.fillColor(textDark).font('Helvetica').fontSize(8);
      doc.text(item.name, margin + 6, y + 4.5, { width: 205, ellipsis: true });
      doc.text(MEASUREMENT_LABELS[item.measurementType], margin + 215, y + 4.5, { width: 65 });
      doc.text(formatNumberBr(cell.targetValue, isPct), margin + 282, y + 4.5, {
        width: 60,
        align: 'right',
      });
      doc.text(formatNumberBr(cell.currentValue, isPct), margin + 345, y + 4.5, {
        width: 65,
        align: 'right',
      });
      doc
        .font('Helvetica-Bold')
        .text(
          cell.progressPercent !== null ? `${Math.round(cell.progressPercent)}%` : '—',
          margin + 415,
          y + 4.5,
          { width: 55, align: 'right' }
        );
      doc.font('Helvetica').text(FAROL_LABELS[cell.farol], margin + 474, y + 4.5, {
        width: 50,
        align: 'center',
      });
      y += 17;
    }

    y += 10;
  }

  // Churches summary
  if (data.churchesSummary.length > 0) {
    if (y > doc.page.height - 110) {
      doc.addPage();
      y = margin;
    }
    doc
      .fillColor(primaryBlue)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('Participação por Igreja / Grupo', margin, y);
    y += 18;

    doc.rect(margin, y, contentWidth, 16).fill('#F1F5F9').stroke(borderColor);
    doc.fillColor(textMuted).font('Helvetica-Bold').fontSize(7.5);
    doc.text('Igreja / Grupo', margin + 6, y + 4, { width: 190 });
    doc.text('Cidade', margin + 200, y + 4, { width: 110 });
    doc.text('Membros', margin + 315, y + 4, { width: 55, align: 'right' });
    doc.text('Ações (Real./Tot.)', margin + 375, y + 4, { width: 80, align: 'right' });
    doc.text('Lançamentos', margin + 458, y + 4, { width: 64, align: 'right' });
    y += 16;

    for (const ch of data.churchesSummary) {
      if (y > doc.page.height - 50) {
        doc.addPage();
        y = margin;
      }
      doc.rect(margin, y, contentWidth, 17).fill('#FFFFFF').stroke('#E2E8F0');
      doc.fillColor(textDark).font('Helvetica').fontSize(8);
      doc.text(ch.name, margin + 6, y + 4.5, { width: 190, ellipsis: true });
      doc.text(ch.city, margin + 200, y + 4.5, { width: 110, ellipsis: true });
      doc.text(String(ch.memberCount), margin + 315, y + 4.5, { width: 55, align: 'right' });
      doc.text(`${ch.doneActions}/${ch.totalActions}`, margin + 375, y + 4.5, {
        width: 80,
        align: 'right',
      });
      doc.text(formatNumberBr(ch.entriesTotal), margin + 458, y + 4.5, {
        width: 64,
        align: 'right',
      });
      y += 17;
    }
  }

  return pdfToBuffer(doc);
}

/**
 * Generates an Excel (.xlsx) workbook with 4 sheets matching the live district numbers.
 */
export async function generatePeriodReportExcel(data: ReportDataset): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = data.district.systemName;
  wb.created = data.generatedAt;

  // Sheet 1: Ficha 4 Anos
  const wsSheet = wb.addWorksheet('Ficha 4 Anos');
  wsSheet.addRow([
    `${data.district.systemName} — Distrito ${data.district.name} (${data.district.association})`,
  ]);
  wsSheet.addRow([
    `Pastor: ${data.pastorName}`,
    `Ciclo: ${data.district.initialYear} a ${data.district.initialYear + 3}`,
    `Emitido em: ${formatDateBr(data.generatedAt)}`,
  ]);
  wsSheet.addRow([]);
  const headerRow1 = wsSheet.addRow([
    'Indicador',
    'Item',
    'Tipo',
    `Ano 1 (${data.district.initialYear})`,
    `Ano 2 (${data.district.initialYear + 1})`,
    `Ano 3 (${data.district.initialYear + 2})`,
    `Ano 4 (${data.district.initialYear + 3})`,
  ]);
  headerRow1.font = { bold: true };

  for (const pillar of data.pillars) {
    for (const item of pillar.items) {
      wsSheet.addRow([
        pillar.name,
        item.name,
        MEASUREMENT_LABELS[item.measurementType],
        item.years[0]?.compactText ?? '—',
        item.years[1]?.compactText ?? '—',
        item.years[2]?.compactText ?? '—',
        item.years[3]?.compactText ?? '—',
      ]);
    }
  }

  wsSheet.addRow([]);
  wsSheet.addRow(['Acompanhamento anual do pastor e do campo']);
  for (const rev of data.annualReviews) {
    wsSheet.addRow([
      `Ano ${rev.yearIndex} (${rev.calendarYear})`,
      rev.completed ? 'Realizado' : 'Pendente',
      rev.reviewDate ?? '—',
      rev.participants ?? '',
      rev.assessment ?? '',
      rev.nextSteps ?? '',
    ]);
  }
  wsSheet.columns.forEach((col) => {
    col.width = 24;
  });

  // Sheet 2: Detalhamento do Período
  const wsDetail = wb.addWorksheet(`Ano ${data.filter.yearIndex} (${data.filter.calendarYear})`);
  const headerRow2 = wsDetail.addRow([
    'Indicador',
    'Item',
    'Tipo de Medição',
    'Meta',
    'Realizado',
    'Progresso (%)',
    'Farol',
  ]);
  headerRow2.font = { bold: true };

  for (const pillar of data.pillars) {
    for (const item of pillar.items) {
      const cell = item.years[data.filter.yearIndex - 1];
      wsDetail.addRow([
        pillar.name,
        item.name,
        MEASUREMENT_LABELS[item.measurementType],
        cell.targetValue ?? '',
        cell.currentValue ?? '',
        cell.progressPercent !== null ? Math.round(cell.progressPercent * 100) / 100 : '',
        FAROL_LABELS[cell.farol],
      ]);
    }
  }
  wsDetail.columns.forEach((col) => {
    col.width = 22;
  });

  // Sheet 3: Por Igreja
  const wsChurches = wb.addWorksheet('Por Igreja');
  const headerRow3 = wsChurches.addRow([
    'Igreja / Grupo',
    'Cidade',
    'Membros',
    'Ações Realizadas',
    'Total de Ações',
    'Total de Lançamentos',
  ]);
  headerRow3.font = { bold: true };
  for (const ch of data.churchesSummary) {
    wsChurches.addRow([
      ch.name,
      ch.city,
      ch.memberCount,
      ch.doneActions,
      ch.totalActions,
      ch.entriesTotal,
    ]);
  }
  wsChurches.columns.forEach((col) => {
    col.width = 22;
  });

  // Sheet 4: Ações do Período
  const wsActions = wb.addWorksheet('Ações do Período');
  const headerRow4 = wsActions.addRow([
    'Indicador',
    'Item',
    'Ano',
    'Título da Ação',
    'Situação',
    'Data',
    'Local',
    'Responsável',
    'Orçamento Previsto (R$)',
    'Orçamento Gasto (R$)',
    'Prontidão',
  ]);
  headerRow4.font = { bold: true };
  for (const a of data.periodActions) {
    wsActions.addRow([
      a.pillarName,
      a.indicatorName,
      `Ano ${a.yearIndex} (${a.calendarYear})`,
      a.title,
      ACTION_STATUS_LABELS[a.status],
      a.startDate ?? '—',
      a.location,
      a.responsible,
      a.budgetPlanned ?? '',
      a.budgetSpent ?? '',
      a.readinessText,
    ]);
  }
  wsActions.columns.forEach((col) => {
    col.width = 20;
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
