import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler } from './middleware/errorHandler.js';
import { actionsRouter } from './modules/actions/actions.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { calendarRouter } from './modules/calendar/calendar.routes.js';
import { churchesRouter } from './modules/churches/churches.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { districtRouter } from './modules/district/district.routes.js';
import { extrasRouter } from './modules/extras/extras.routes.js';
import { goalsRouter } from './modules/goals/goals.routes.js';
import { googleCalendarRouter } from './modules/googleCalendar/googleCalendar.routes.js';
import { indicatorsRouter } from './modules/indicators/indicators.routes.js';
import { kanbanRouter } from './modules/kanban/kanban.routes.js';
import { messagesRouter } from './modules/messages/messages.routes.js';
import { profileRouter } from './modules/profile/profile.routes.js';
import { remindersRouter } from './modules/reminders/reminders.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { worksRouter } from './modules/works/works.routes.js';
import { processDueReminders } from './modules/reminders/reminders.worker.js';
import { syncAllDueGoogleConnections } from './modules/googleCalendar/googleCalendar.service.js';

export function createApp() {
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  app.use(
    cors({
      origin: env.APP_URL,
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', appName: env.APP_NAME, timestamp: new Date().toISOString() });
  });

  app.get('/api/cron/reminders', async (req, res, next) => {
    try {
      const authHeader = req.get('authorization') || '';
      const isVercelCron = Boolean(req.get('x-vercel-cron'));
      if (env.CRON_SECRET && !isVercelCron && authHeader !== `Bearer ${env.CRON_SECRET}`) {
        res.status(401).json({ error: 'Não autorizado.' });
        return;
      }
      const reminders = await processDueReminders(new Date());
      await syncAllDueGoogleConnections().catch(() => undefined);
      res.json({ ok: true, reminders });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      appName: env.APP_NAME,
      defaultAssociation: env.DEFAULT_ASSOCIATION,
      defaultTimezone: env.DEFAULT_TIMEZONE,
      defaultInitialYear: env.DEFAULT_INITIAL_YEAR,
      allowedEmailDomains: env.allowedEmailDomains,
    });
  });

  app.use('/api', csrfProtection);
  app.use('/api/auth', authRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/churches', churchesRouter);
  app.use('/api/district', districtRouter);
  app.use('/api/indicators', indicatorsRouter);
  app.use('/api/actions', actionsRouter);
  app.use('/api/works', worksRouter);
  app.use('/api/goals', goalsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/kanban', kanbanRouter);
  app.use('/api/calendar', calendarRouter);
  app.use('/api/reminders', remindersRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/google-calendar', googleCalendarRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api', extrasRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota não encontrada.', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  return app;
}
