import webpush from 'web-push';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';

export interface SentPushRecord {
  userId: string;
  title: string;
  body: string;
  url: string;
  sentAt: Date;
}

export const testPushOutbox: SentPushRecord[] = [];

export function clearTestPushOutbox() {
  testPushOutbox.length = 0;
}

let vapidConfigured = false;
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  vapidConfigured = true;
}

export function isWebPushConfigured(): boolean {
  return vapidConfigured;
}

export async function sendWebPushToUser(
  userId: string,
  payload: { title: string; body: string; url?: string }
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    testPushOutbox.push({
      userId,
      title: payload.title,
      body: payload.body,
      url: payload.url || '/',
      sentAt: new Date(),
    });
    return;
  }

  if (!vapidConfigured) {
    return;
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/',
  });

  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        serialized
      );
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined);
      } else {
        throw err;
      }
    }
  }
}
