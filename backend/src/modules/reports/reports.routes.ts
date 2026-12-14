import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import {
  buildReportDataset,
  generateOfficialSheetPdf,
  generatePeriodReportExcel,
  generatePeriodReportPdf,
} from './reports.service.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

function parseReportQuery(query: Record<string, unknown>) {
  const yearIndex = query.yearIndex ? Number(query.yearIndex) : 1;
  const month = query.month ? Number(query.month) : null;
  const churchId =
    typeof query.churchId === 'string' && query.churchId.trim() ? query.churchId.trim() : null;
  const pillarCode =
    typeof query.pillarCode === 'string' && query.pillarCode.trim()
      ? query.pillarCode.trim()
      : null;

  return {
    yearIndex: Number.isInteger(yearIndex) && yearIndex >= 1 && yearIndex <= 4 ? yearIndex : 1,
    month: month && Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    churchId,
    pillarCode,
  };
}

function slugifyFilename(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

reportsRouter.get('/summary', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const filters = parseReportQuery(req.query as Record<string, unknown>);
    const dataset = await buildReportDataset({
      districtId: district.id,
      ...filters,
    });
    res.json(dataset);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/sheet.pdf', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const dataset = await buildReportDataset({ districtId: district.id });
    const pdfBuffer = await generateOfficialSheetPdf(dataset);
    const filename = `ficha-igreja-em-crescimento-${slugifyFilename(district.name)}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/period.pdf', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const filters = parseReportQuery(req.query as Record<string, unknown>);
    const dataset = await buildReportDataset({
      districtId: district.id,
      ...filters,
    });
    const pdfBuffer = await generatePeriodReportPdf(dataset);
    const periodPart = dataset.filter.month
      ? `${dataset.filter.calendarYear}-mes-${String(dataset.filter.month).padStart(2, '0')}`
      : `${dataset.filter.calendarYear}`;
    const filename = `relatorio-${slugifyFilename(district.name)}-${periodPart}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/period.xlsx', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const filters = parseReportQuery(req.query as Record<string, unknown>);
    const dataset = await buildReportDataset({
      districtId: district.id,
      ...filters,
    });
    const xlsxBuffer = await generatePeriodReportExcel(dataset);
    const periodPart = dataset.filter.month
      ? `${dataset.filter.calendarYear}-mes-${String(dataset.filter.month).padStart(2, '0')}`
      : `${dataset.filter.calendarYear}`;
    const filename = `relatorio-${slugifyFilename(district.name)}-${periodPart}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(xlsxBuffer.length));
    res.send(xlsxBuffer);
  } catch (err) {
    next(err);
  }
});
