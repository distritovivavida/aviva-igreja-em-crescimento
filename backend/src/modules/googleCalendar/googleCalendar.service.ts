import {
  ActionStatus,
  CalendarConnectionStatus,
  CalendarSyncScope,
  MembershipRole,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { recordAuditLog } from '../../utils/audit.js';
import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyOAuthState,
} from '../../utils/tokenCrypto.js';
import {
  getGoogleCalendarAdapter,
  InvalidGrantError,
  type GoogleEventInput,
} from './googleCalendar.client.js';

const SCOPE_APP_CREATED = 'https://www.googleapis.com/auth/calendar.app.created';
const SCOPE_FREEBUSY = 'https://www.googleapis.com/auth/calendar.freebusy';
const SCOPE_EMAIL = 'https://www.googleapis.com/auth/userinfo.email';
const SECONDARY_CALENDAR_NAME = 'Planejamento Distrital';

interface OAuthStatePayload {
  userId: string;
  districtId: string;
  includeFreebusy: boolean;
  exp: number;
}

export function buildGoogleConnectUrl(params: {
  userId: string;
  districtId: string;
  includeFreebusy: boolean;
}): { url: string; state: string } {
  const state = signOAuthState({
    userId: params.userId,
    districtId: params.districtId,
    includeFreebusy: params.includeFreebusy,
    exp: Date.now() + 15 * 60 * 1000,
  });

  const scopes = [SCOPE_APP_CREATED, SCOPE_EMAIL];
  if (params.includeFreebusy) scopes.push(SCOPE_FREEBUSY);

  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: scopes.join(' '),
    state,
  });

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
    state,
  };
}

export function parseGoogleOAuthState(state: string): OAuthStatePayload | null {
  const parsed = verifyOAuthState<OAuthStatePayload>(state);
  if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
    return null;
  }
  return parsed;
}

export async function handleGoogleOAuthCallback(params: { code: string; state: string }) {
  const stateData = parseGoogleOAuthState(params.state);
  if (!stateData) {
    throw new Error('Estado OAuth inválido ou expirado. Tente conectar novamente.');
  }

  const adapter = getGoogleCalendarAdapter();
  const tokens = await adapter.exchangeCode(params.code);
  const googleEmail = await adapter.getUserEmail(tokens.accessToken);

  const user = await prisma.user.findUnique({ where: { id: stateData.userId } });
  const timeZone = user?.timezone || env.DEFAULT_TIMEZONE;

  const existing = await prisma.calendarConnection.findUnique({
    where: { userId: stateData.userId },
  });

  const secondaryCalendarId =
    existing?.secondaryCalendarId ||
    (await adapter.createSecondaryCalendar(
      tokens.accessToken,
      SECONDARY_CALENDAR_NAME,
      timeZone
    ));

  const encryptedAccessToken = encryptSecret(tokens.accessToken);
  const encryptedRefreshToken = tokens.refreshToken
    ? encryptSecret(tokens.refreshToken)
    : existing?.encryptedRefreshToken || encryptSecret(tokens.accessToken);

  const freebusyGranted =
    stateData.includeFreebusy ||
    Boolean(tokens.scope?.includes('calendar.freebusy')) ||
    Boolean(existing?.freebusyEnabled);

  const connection = await prisma.calendarConnection.upsert({
    where: { userId: stateData.userId },
    update: {
      districtId: stateData.districtId,
      googleEmail,
      secondaryCalendarId,
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
      freebusyEnabled: freebusyGranted,
      status: CalendarConnectionStatus.CONNECTED,
      lastError: null,
      retryCount: 0,
      nextRetryAt: null,
    },
    create: {
      districtId: stateData.districtId,
      userId: stateData.userId,
      googleEmail,
      secondaryCalendarId,
      secondaryCalendarName: SECONDARY_CALENDAR_NAME,
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
      scopeMode: CalendarSyncScope.ASSIGNED_ONLY,
      freebusyEnabled: freebusyGranted,
      status: CalendarConnectionStatus.CONNECTED,
    },
  });

  await recordAuditLog({
    districtId: stateData.districtId,
    userId: stateData.userId,
    actorLabel: user?.name ?? null,
    action: existing ? 'GOOGLE_CALENDAR_RECONNECTED' : 'GOOGLE_CALENDAR_CONNECTED',
    entityType: 'calendar_connection',
    entityId: connection.id,
    afterData: { googleEmail, freebusyEnabled: freebusyGranted },
  });

  await syncConnectionById(connection.id);
  return connection;
}

async function ensureFreshAccessToken(connection: {
  id: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  tokenExpiresAt: Date;
}): Promise<string> {
  if (connection.tokenExpiresAt.getTime() > Date.now() + 60_000) {
    return decryptSecret(connection.encryptedAccessToken);
  }

  const adapter = getGoogleCalendarAdapter();
  const refreshToken = decryptSecret(connection.encryptedRefreshToken);
  const refreshed = await adapter.refreshAccessToken(refreshToken);

  await prisma.calendarConnection.update({
    where: { id: connection.id },
    data: {
      encryptedAccessToken: encryptSecret(refreshed.accessToken),
      tokenExpiresAt: new Date(Date.now() + refreshed.expiresIn * 1000),
    },
  });

  return refreshed.accessToken;
}

function extractRemoteDateAndTime(remote: {
  start?: { date?: string; dateTime?: string };
}): { date: string | null; time: string | null } {
  if (remote.start?.date) {
    return { date: remote.start.date.slice(0, 10), time: null };
  }
  if (remote.start?.dateTime) {
    const match = remote.start.dateTime.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (match) return { date: match[1], time: match[2] };
  }
  return { date: null, time: null };
}

export function resolveConflictWinner(localUpdatedAt: Date, remoteUpdatedAt: Date | null): 'REMOTE' | 'LOCAL' {
  if (!remoteUpdatedAt) return 'LOCAL';
  return remoteUpdatedAt.getTime() > localUpdatedAt.getTime() ? 'REMOTE' : 'LOCAL';
}

export async function syncConnectionById(connectionId: string): Promise<{
  created: number;
  updated: number;
  deleted: number;
  pulled: number;
  removedInGoogle: number;
  status: CalendarConnectionStatus;
}> {
  const connection = await prisma.calendarConnection.findUnique({
    where: { id: connectionId },
    include: {
      user: {
        include: {
          memberships: { where: { active: true }, take: 1 },
        },
      },
    },
  });

  if (!connection) {
    throw new Error('Conexão do Google Agenda não encontrada.');
  }

  const membership = connection.user.memberships[0];
  if (!membership || !connection.user.active) {
    return { created: 0, updated: 0, deleted: 0, pulled: 0, removedInGoogle: 0, status: connection.status };
  }

  const isAdmin = membership.role !== MembershipRole.VIEWER;
  const timeZone = connection.user.timezone || env.DEFAULT_TIMEZONE;
  const adapter = getGoogleCalendarAdapter();

  let created = 0;
  let updated = 0;
  let deleted = 0;
  let pulled = 0;
  let removedInGoogle = 0;

  try {
    const accessToken = await ensureFreshAccessToken(connection);

    // 1. PULL incremental changes from Google secondary calendar via syncToken
    const remoteRes = await adapter.listEventsIncremental(
      accessToken,
      connection.secondaryCalendarId,
      connection.syncToken
    );

    const existingMappings = await prisma.calendarEvent.findMany({
      where: { userId: connection.userId, districtId: connection.districtId },
      include: { action: true },
    });
    const mappingByGoogleId = new Map(existingMappings.map((m) => [m.googleEventId, m]));
    const viewerNeedsOverwrite = new Set<string>();

    for (const remote of remoteRes.items) {
      const mapping = mappingByGoogleId.get(remote.id);
      if (!mapping) continue;

      if (remote.status === 'cancelled') {
        // Rule: deleting in Google NEVER deletes the action! Mark "removedInGoogle"
        if (!mapping.removedInGoogle) {
          await prisma.calendarEvent.update({
            where: { id: mapping.id },
            data: { removedInGoogle: true, lastSyncedAt: new Date() },
          });
          removedInGoogle += 1;
        }
        continue;
      }

      const remoteUpdatedAt = remote.updated ? new Date(remote.updated) : null;
      const { date: remoteDate, time: remoteTime } = extractRemoteDateAndTime(remote);
      if (!remoteDate) continue;

      const localDate = mapping.action.startDate
        ? mapping.action.startDate.toISOString().slice(0, 10)
        : null;
      const localTime = mapping.action.startTime ?? null;
      const changed = remoteDate !== localDate || remoteTime !== localTime;
      if (!changed) continue;

      if (!isAdmin) {
        // Rule: viewer edits in Google NEVER propagate back — overwrite them on push!
        viewerNeedsOverwrite.add(mapping.actionId);
        continue;
      }

      // Admin edit in Google: most recent change wins
      if (resolveConflictWinner(mapping.action.updatedAt, remoteUpdatedAt) === 'REMOTE') {
        await prisma.action.update({
          where: { id: mapping.actionId },
          data: {
            startDate: new Date(`${remoteDate}T00:00:00.000Z`),
            startTime: remoteTime,
          },
        });
        await prisma.calendarEvent.update({
          where: { id: mapping.id },
          data: {
            etag: remote.etag ?? mapping.etag,
            lastRemoteUpdatedAt: remoteUpdatedAt,
            lastSyncedAt: new Date(),
          },
        });
        await recordAuditLog({
          districtId: connection.districtId,
          userId: connection.userId,
          actorLabel: connection.user.name,
          action: 'GOOGLE_CALENDAR_PULL_APPLIED',
          entityType: 'action',
          entityId: mapping.actionId,
          beforeData: { startDate: localDate, startTime: localTime },
          afterData: { startDate: remoteDate, startTime: remoteTime },
        });
        pulled += 1;
      }
    }

    // 2. PUSH eligible system actions -> Google (create, update, delete without duplicating)
    const eligibleActions = await prisma.action.findMany({
      where: {
        districtId: connection.districtId,
        deletedAt: null,
        status: { not: ActionStatus.CANCELLED },
        startDate: { not: null },
        ...(connection.scopeMode === CalendarSyncScope.ASSIGNED_ONLY
          ? {
              OR: [
                { createdById: connection.userId },
                { responsibleUserId: connection.userId },
                { assignments: { some: { userId: connection.userId } } },
              ],
            }
          : {}),
      },
      include: {
        church: { select: { name: true } },
        indicatorYear: { include: { indicator: true } },
      },
    });

    const refreshedMappings = await prisma.calendarEvent.findMany({
      where: { userId: connection.userId, districtId: connection.districtId },
    });
    const mappingByActionId = new Map(refreshedMappings.map((m) => [m.actionId, m]));
    const eligibleIds = new Set(eligibleActions.map((a) => a.id));

    for (const action of eligibleActions) {
      if (!action.startDate) continue;
      const existingMap = mappingByActionId.get(action.id);
      if (existingMap?.removedInGoogle) {
        // Respect user deletion in Google until they click "Recriar"
        continue;
      }

      const eventInput: GoogleEventInput = {
        summary:
          action.status === ActionStatus.DONE
            ? `✓ ${action.title}`
            : action.title,
        description: [
          `Indicador: ${action.indicatorYear.indicator.name} (Ano ${action.indicatorYear.yearIndex})`,
          action.objective ? `Objetivo: ${action.objective}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        location: action.church?.name || action.customLocation || action.onlineLink || '',
        date: (action.status === ActionStatus.DONE && action.actualDate
          ? action.actualDate
          : action.startDate
        )
          .toISOString()
          .slice(0, 10),
        endDate: action.endDate ? action.endDate.toISOString().slice(0, 10) : null,
        startTime: action.startTime,
        timeZone,
      };

      if (!existingMap) {
        const res = await adapter.createEvent(
          accessToken,
          connection.secondaryCalendarId,
          eventInput
        );
        await prisma.calendarEvent.create({
          data: {
            districtId: connection.districtId,
            userId: connection.userId,
            actionId: action.id,
            googleCalendarId: connection.secondaryCalendarId,
            googleEventId: res.id,
            etag: res.etag ?? null,
            lastRemoteUpdatedAt: res.updated ? new Date(res.updated) : new Date(),
            lastSyncedAt: new Date(),
          },
        });
        created += 1;
      } else if (
        viewerNeedsOverwrite.has(action.id) ||
        action.updatedAt.getTime() > existingMap.lastSyncedAt.getTime()
      ) {
        const res = await adapter.updateEvent(
          accessToken,
          connection.secondaryCalendarId,
          existingMap.googleEventId,
          eventInput
        );
        await prisma.calendarEvent.update({
          where: { id: existingMap.id },
          data: {
            etag: res.etag ?? existingMap.etag,
            lastRemoteUpdatedAt: res.updated ? new Date(res.updated) : new Date(),
            lastSyncedAt: new Date(),
          },
        });
        updated += 1;
      }
    }

    // Delete Google events for actions deleted/cancelled/out-of-scope in the system
    for (const mapping of refreshedMappings) {
      if (!eligibleIds.has(mapping.actionId)) {
        if (!mapping.removedInGoogle) {
          await adapter.deleteEvent(
            accessToken,
            connection.secondaryCalendarId,
            mapping.googleEventId
          );
        }
        await prisma.calendarEvent.delete({ where: { id: mapping.id } });
        deleted += 1;
      }
    }

    await prisma.calendarConnection.update({
      where: { id: connection.id },
      data: {
        syncToken: remoteRes.nextSyncToken ?? connection.syncToken,
        status: CalendarConnectionStatus.CONNECTED,
        lastSyncedAt: new Date(),
        lastError: null,
        retryCount: 0,
        nextRetryAt: null,
      },
    });

    return {
      created,
      updated,
      deleted,
      pulled,
      removedInGoogle,
      status: CalendarConnectionStatus.CONNECTED,
    };
  } catch (err) {
    if (err instanceof InvalidGrantError) {
      await prisma.calendarConnection.update({
        where: { id: connection.id },
        data: {
          status: CalendarConnectionStatus.RECONNECT_REQUIRED,
          lastError:
            'A autorização com o Google expirou ou foi revogada (invalid_grant). Reconecte sua conta em Meus Dados.',
        },
      });
      return {
        created,
        updated,
        deleted,
        pulled,
        removedInGoogle,
        status: CalendarConnectionStatus.RECONNECT_REQUIRED,
      };
    }

    const nextRetry = connection.retryCount + 1;
    const backoffMinutes = Math.min(60, Math.pow(2, nextRetry) * 2);
    const errMsg = err instanceof Error ? err.message : 'Erro na sincronização com Google Agenda.';
    await prisma.calendarConnection.update({
      where: { id: connection.id },
      data: {
        status: CalendarConnectionStatus.ERROR,
        lastError: errMsg.slice(0, 500),
        retryCount: nextRetry,
        nextRetryAt: new Date(Date.now() + backoffMinutes * 60_000),
      },
    });
    return {
      created,
      updated,
      deleted,
      pulled,
      removedInGoogle,
      status: CalendarConnectionStatus.ERROR,
    };
  }
}

export async function recreateRemovedGoogleEvent(
  userId: string,
  districtId: string,
  actionId: string
) {
  const connection = await prisma.calendarConnection.findFirst({
    where: { userId, districtId, status: CalendarConnectionStatus.CONNECTED },
    include: { user: true },
  });
  if (!connection) {
    throw new Error('Conecte o Google Agenda antes de recriar eventos.');
  }

  const mapping = await prisma.calendarEvent.findUnique({
    where: { userId_actionId: { userId, actionId } },
    include: {
      action: {
        include: { church: { select: { name: true } }, indicatorYear: { include: { indicator: true } } },
      },
    },
  });
  if (!mapping || mapping.districtId !== districtId) {
    throw new Error('Evento não encontrado.');
  }

  const accessToken = await ensureFreshAccessToken(connection);
  const adapter = getGoogleCalendarAdapter();
  const action = mapping.action;
  if (!action.startDate) {
    throw new Error('A ação não possui data definida.');
  }

  const res = await adapter.createEvent(accessToken, connection.secondaryCalendarId, {
    summary: action.status === ActionStatus.DONE ? `✓ ${action.title}` : action.title,
    description: action.objective || '',
    location: action.church?.name || action.customLocation || action.onlineLink || '',
    date: action.startDate.toISOString().slice(0, 10),
    endDate: action.endDate ? action.endDate.toISOString().slice(0, 10) : null,
    startTime: action.startTime,
    timeZone: connection.user.timezone || env.DEFAULT_TIMEZONE,
  });

  await prisma.calendarEvent.update({
    where: { id: mapping.id },
    data: {
      googleEventId: res.id,
      etag: res.etag ?? null,
      removedInGoogle: false,
      lastSyncedAt: new Date(),
    },
  });
}

export async function disconnectGoogleCalendar(userId: string, districtId: string) {
  const connection = await prisma.calendarConnection.findFirst({
    where: { userId, districtId },
  });
  if (!connection) return;

  const adapter = getGoogleCalendarAdapter();
  try {
    const refresh = decryptSecret(connection.encryptedRefreshToken);
    await adapter.revokeToken(refresh);
  } catch {
    // ignore revoke errors if already revoked
  }

  await prisma.$transaction([
    prisma.calendarEvent.deleteMany({ where: { userId, districtId } }),
    prisma.calendarConnection.delete({ where: { id: connection.id } }),
  ]);

  await recordAuditLog({
    districtId,
    userId,
    action: 'GOOGLE_CALENDAR_DISCONNECTED',
    entityType: 'calendar_connection',
    entityId: connection.id,
  });
}

export async function syncAllDueGoogleConnections() {
  const now = new Date();
  const connections = await prisma.calendarConnection.findMany({
    where: {
      status: { in: [CalendarConnectionStatus.CONNECTED, CalendarConnectionStatus.ERROR] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    select: { id: true },
  });

  for (const conn of connections) {
    await syncConnectionById(conn.id).catch(() => undefined);
  }
}

export async function getUserFreeBusy(
  userId: string,
  districtId: string,
  timeMin: string,
  timeMax: string
) {
  const connection = await prisma.calendarConnection.findFirst({
    where: {
      userId,
      districtId,
      status: CalendarConnectionStatus.CONNECTED,
      freebusyEnabled: true,
    },
    include: { user: true },
  });
  if (!connection) return [];
  const accessToken = await ensureFreshAccessToken(connection);
  return getGoogleCalendarAdapter().queryFreeBusy(
    accessToken,
    timeMin,
    timeMax,
    connection.user.timezone || env.DEFAULT_TIMEZONE
  );
}
