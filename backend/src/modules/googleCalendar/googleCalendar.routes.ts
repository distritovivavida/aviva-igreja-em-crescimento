import { Router } from 'express';
import { z } from 'zod';
import { CalendarSyncScope } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { isGoogleOAuthConfigured } from './googleCalendar.client.js';
import {
  buildGoogleConnectUrl,
  disconnectGoogleCalendar,
  getUserFreeBusy,
  handleGoogleOAuthCallback,
  recreateRemovedGoogleEvent,
  syncConnectionById,
} from './googleCalendar.service.js';

export const googleCalendarRouter = Router();

const updateSettingsSchema = z.object({
  scopeMode: z.enum(['ASSIGNED_ONLY', 'ALL_DISTRICT']),
});

// Public OAuth callback (secured via HMAC-signed state)
googleCalendarRouter.get('/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

  if (errorParam || !code || !state) {
    res.redirect(
      `${env.APP_URL}/meus-dados?aba=google&erro=${encodeURIComponent(
        errorParam || 'Autorização cancelada.'
      )}`
    );
    return;
  }

  try {
    await handleGoogleOAuthCallback({ code, state });
    res.redirect(`${env.APP_URL}/meus-dados?aba=google&status=conectado`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao conectar Google Agenda.';
    res.redirect(`${env.APP_URL}/meus-dados?aba=google&erro=${encodeURIComponent(msg)}`);
  }
});

googleCalendarRouter.use(requireAuth);

googleCalendarRouter.get('/status', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const connection = await prisma.calendarConnection.findFirst({
      where: { userId: user.id, districtId: district.id },
    });

    const removedEvents = connection
      ? await prisma.calendarEvent.findMany({
          where: { userId: user.id, districtId: district.id, removedInGoogle: true },
          include: {
            action: { select: { id: true, title: true, startDate: true } },
          },
        })
      : [];

    res.json({
      oauthConfigured: isGoogleOAuthConfigured(),
      connection: connection
        ? {
            id: connection.id,
            googleEmail: connection.googleEmail,
            secondaryCalendarName: connection.secondaryCalendarName,
            scopeMode: connection.scopeMode,
            freebusyEnabled: connection.freebusyEnabled,
            status: connection.status,
            lastSyncedAt: connection.lastSyncedAt ? connection.lastSyncedAt.toISOString() : null,
            lastError: connection.lastError,
          }
        : null,
      removedEvents: removedEvents.map((e) => ({
        actionId: e.actionId,
        title: e.action.title,
        startDate: e.action.startDate ? e.action.startDate.toISOString().slice(0, 10) : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.get('/connect-url', (req, res, next) => {
  try {
    if (!isGoogleOAuthConfigured() && env.NODE_ENV !== 'test') {
      throw new AppError(
        400,
        'Credenciais OAuth do Google (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET) ainda não estão configuradas no arquivo .env do servidor.',
        'GOOGLE_NOT_CONFIGURED'
      );
    }

    const { user, district } = req.auth!;
    const includeFreebusy = req.query.freebusy === 'true';
    const { url, state } = buildGoogleConnectUrl({
      userId: user.id,
      districtId: district.id,
      includeFreebusy,
    });

    res.json({ url, ...(env.NODE_ENV === 'test' ? { state } : {}) });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.patch('/settings', async (req, res, next) => {
  try {
    const input = updateSettingsSchema.parse(req.body);
    const { user, district } = req.auth!;

    const existing = await prisma.calendarConnection.findFirst({
      where: { userId: user.id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Google Agenda não conectado.', 'NOT_CONNECTED');
    }

    await prisma.calendarConnection.update({
      where: { id: existing.id },
      data: { scopeMode: input.scopeMode as CalendarSyncScope },
    });

    const summary = await syncConnectionById(existing.id);
    res.json({ message: 'Preferência de sincronização atualizada.', summary });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.post('/sync-now', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const existing = await prisma.calendarConnection.findFirst({
      where: { userId: user.id, districtId: district.id },
    });
    if (!existing) {
      throw new AppError(404, 'Google Agenda não conectado.', 'NOT_CONNECTED');
    }

    const summary = await syncConnectionById(existing.id);
    res.json({
      message:
        summary.status === 'RECONNECT_REQUIRED'
          ? 'Autorização expirada. Clique em Reconectar Google Agenda.'
          : 'Sincronização concluída com sucesso.',
      summary,
    });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.post('/events/:actionId/recreate', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const actionId = String(req.params.actionId);
    await recreateRemovedGoogleEvent(user.id, district.id, actionId);
    res.json({ message: 'Evento recriado na agenda "Planejamento Distrital".' });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.get('/freebusy', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const start = typeof req.query.start === 'string' ? req.query.start : new Date().toISOString();
    const end =
      typeof req.query.end === 'string'
        ? req.query.end
        : new Date(Date.now() + 30 * 86_400_000).toISOString();

    const busy = await getUserFreeBusy(user.id, district.id, start, end);
    res.json({ busy });
  } catch (err) {
    next(err);
  }
});

googleCalendarRouter.delete('/disconnect', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    await disconnectGoogleCalendar(user.id, district.id);
    res.json({ message: 'Google Agenda desconectado e autorização revogada.' });
  } catch (err) {
    next(err);
  }
});
