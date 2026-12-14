import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { createApp } from './app.js';
import {
  startReminderScheduler,
  stopReminderScheduler,
} from './modules/reminders/reminders.worker.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`${env.APP_NAME} API escutando em http://localhost:${env.PORT}`);
  void startReminderScheduler();
});

async function shutdown(signal: string) {
  console.log(`Encerrando servidor (${signal})...`);
  await stopReminderScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
