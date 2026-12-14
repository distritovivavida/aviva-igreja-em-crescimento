import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db/prisma.js';
import {
  InvalidGrantError,
  resetGoogleCalendarAdapter,
  setGoogleCalendarAdapterForTests,
  type GoogleCalendarApiAdapter,
  type GoogleEventInput,
  type GoogleRemoteEvent,
} from '../../src/modules/googleCalendar/googleCalendar.client.js';
import { clearTestEmailOutbox, testEmailOutbox } from '../../src/services/email.js';

const app = createApp();

function extractToken(url: string): string {
  return new URL(url).searchParams.get('token') || '';
}

async function createAgentWithCsrf() {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf').expect(200);
  return { agent, csrfToken: csrfRes.body.csrfToken as string };
}

async function registerAndLoginPastor(params: {
  name: string;
  email: string;
  password: string;
  districtName: string;
}) {
  const { agent, csrfToken } = await createAgentWithCsrf();
  clearTestEmailOutbox();

  await agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: params.name,
      email: params.email,
      password: params.password,
      passwordConfirmation: params.password,
      districtName: params.districtName,
      association: 'Sul-Mato-Grossense',
      arrivalDate: '2024-01-10',
      acceptPrivacyPolicy: true,
    })
    .expect(201);

  const verifyToken = extractToken(testEmailOutbox[0].actionUrl);
  await agent
    .post('/api/auth/verify-email')
    .set('X-CSRF-Token', csrfToken)
    .send({ token: verifyToken })
    .expect(200);

  const login = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: params.email, password: params.password })
    .expect(200);

  return { agent, csrfToken, userId: login.body.user.id as string };
}

class InMemoryGoogleAdapter implements GoogleCalendarApiAdapter {
  public events = new Map<string, GoogleRemoteEvent & { input?: GoogleEventInput }>();
  public createCalls = 0;
  public updateCalls = 0;
  public deleteCalls = 0;
  public revokeCalls = 0;
  public forceInvalidGrant = false;
  private seq = 1;

  async exchangeCode(_code: string) {
    return {
      accessToken: 'access-tok-1',
      refreshToken: 'refresh-tok-1',
      expiresIn: 3600,
      scope: 'https://www.googleapis.com/auth/calendar.app.created',
    };
  }

  async refreshAccessToken(_refreshToken: string) {
    if (this.forceInvalidGrant) throw new InvalidGrantError();
    return { accessToken: 'access-tok-refreshed', expiresIn: 3600 };
  }

  async revokeToken(_token: string) {
    this.revokeCalls += 1;
  }

  async getUserEmail(_accessToken: string) {
    return 'conta.pessoal@gmail.com';
  }

  async createSecondaryCalendar(_accessToken: string, _summary: string, _timeZone: string) {
    return 'cal-planejamento-distrital-1';
  }

  async createEvent(_accessToken: string, _calendarId: string, input: GoogleEventInput) {
    this.createCalls += 1;
    const id = `g-ev-${this.seq++}`;
    const updated = new Date().toISOString();
    this.events.set(id, {
      id,
      etag: `"etag-${this.seq}"`,
      status: 'confirmed',
      summary: input.summary,
      updated,
      start: input.startTime ? { dateTime: `${input.date}T${input.startTime}:00` } : { date: input.date },
      input,
    });
    return { id, etag: `"etag-${this.seq}"`, updated };
  }

  async updateEvent(
    _accessToken: string,
    _calendarId: string,
    eventId: string,
    input: GoogleEventInput
  ) {
    this.updateCalls += 1;
    const updated = new Date().toISOString();
    this.events.set(eventId, {
      id: eventId,
      etag: `"etag-upd-${this.updateCalls}"`,
      status: 'confirmed',
      summary: input.summary,
      updated,
      start: input.startTime ? { dateTime: `${input.date}T${input.startTime}:00` } : { date: input.date },
      input,
    });
    return { id: eventId, etag: `"etag-upd-${this.updateCalls}"`, updated };
  }

  async deleteEvent(_accessToken: string, _calendarId: string, eventId: string) {
    this.deleteCalls += 1;
    this.events.delete(eventId);
  }

  async listEventsIncremental(_accessToken: string, _calendarId: string, _syncToken?: string | null) {
    if (this.forceInvalidGrant) throw new InvalidGrantError();
    return {
      items: Array.from(this.events.values()),
      nextSyncToken: `sync-tok-${this.seq + this.updateCalls}`,
    };
  }

  async queryFreeBusy() {
    return [{ start: '2027-05-10T14:00:00Z', end: '2027-05-10T15:00:00Z' }];
  }
}

async function cleanTestData() {
  await prisma.auditLog.deleteMany();
  await prisma.calendarEvent.deleteMany();
  await prisma.calendarConnection.deleteMany();
  await prisma.action.deleteMany();
  await prisma.indicatorYear.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.church.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.district.deleteMany();
  await prisma.user.deleteMany();
}

describe('Phase 7 — Integration tests (Google Calendar sync without duplicates, pull, delete flag, invalid_grant & reconnect)', () => {
  let mockGoogle: InMemoryGoogleAdapter;

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    clearTestEmailOutbox();
    await cleanTestData();
    mockGoogle = new InMemoryGoogleAdapter();
    setGoogleCalendarAdapterForTests(mockGoogle);
  });

  afterAll(async () => {
    resetGoogleCalendarAdapter();
    await cleanTestData();
    await prisma.$disconnect();
  });

  it('syncs create/edit/delete without duplicating, pulls admin changes, marks removedInGoogle + recreates, handles invalid_grant and reconnects', async () => {
    const pastor = await registerAndLoginPastor({
      name: 'Pr. Agenda',
      email: 'pr.agenda@adventistas.org',
      password: 'SenhaAgenda123!',
      districtName: 'Distrito Agenda',
    });

    const catalogRes = await pastor.agent.get('/api/indicators/catalog').expect(200);
    const treinamentosId = catalogRes.body.pillars[0].items[0].id as string;

    // Create a scheduled action
    const a1Res = await pastor.agent
      .post('/api/actions')
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({
        indicatorId: treinamentosId,
        yearIndex: 1,
        title: 'Treinamento Música',
        status: 'PLANNED',
        startDate: '2027-06-10',
        startTime: '19:00',
        customLocation: 'IASD Central',
        responsibleUserId: pastor.userId,
        objective: 'Treinar equipes de louvor',
      })
      .expect(201);
    const actionId = a1Res.body.action.id as string;

    // 1. Connect Google Calendar via OAuth flow (using different Google account gmail.com!)
    const urlRes = await pastor.agent.get('/api/google-calendar/connect-url?freebusy=false').expect(200);
    const state = urlRes.body.state as string;

    const cbRes = await pastor.agent
      .get(`/api/google-calendar/callback?code=auth-code-xyz&state=${encodeURIComponent(state)}`)
      .expect(302);
    expect(cbRes.headers.location).toContain('status=conectado');

    // Initial sync created exactly 1 event in Google
    expect(mockGoogle.createCalls).toBe(1);
    expect(mockGoogle.events.size).toBe(1);

    // Tokens stored encrypted in DB (never plaintext!)
    const dbConn = await prisma.calendarConnection.findUnique({ where: { userId: pastor.userId } });
    expect(dbConn!.encryptedAccessToken).not.toContain('access-tok-1');
    expect(dbConn!.encryptedRefreshToken).not.toContain('refresh-tok-1');
    expect(dbConn!.googleEmail).toBe('conta.pessoal@gmail.com');

    // 2. Syncing again does NOT duplicate the event!
    const syncAgain = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncAgain.body.summary.created).toBe(0);
    expect(mockGoogle.createCalls).toBe(1);
    expect(mockGoogle.events.size).toBe(1);

    // 3. Edit action -> updates existing event in place (still 1 event, zero duplicates!)
    await pastor.agent
      .patch(`/api/actions/${actionId}`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .send({ title: 'Treinamento Música Atualizado' })
      .expect(200);

    const syncEdit = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncEdit.body.summary.updated).toBe(1);
    expect(mockGoogle.createCalls).toBe(1);
    expect(mockGoogle.updateCalls).toBe(1);

    // 4. Admin edits date/time directly in Google -> incremental pull updates action in system!
    const [googleEventId, remoteEv] = Array.from(mockGoogle.events.entries())[0];
    mockGoogle.events.set(googleEventId, {
      ...remoteEv,
      start: { dateTime: '2027-06-15T20:30:00' },
      updated: new Date(Date.now() + 60_000).toISOString(),
    });

    const syncPull = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncPull.body.summary.pulled).toBe(1);

    const updatedAction = await prisma.action.findUnique({ where: { id: actionId } });
    expect(updatedAction!.startDate?.toISOString().slice(0, 10)).toBe('2027-06-15');
    expect(updatedAction!.startTime).toBe('20:30');

    // 5. Deleting event in Google does NOT delete action -> marks removedInGoogle & allows recreate!
    mockGoogle.events.set(googleEventId, {
      ...mockGoogle.events.get(googleEventId)!,
      status: 'cancelled',
      updated: new Date(Date.now() + 120_000).toISOString(),
    });
    const syncRemoved = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncRemoved.body.summary.removedInGoogle).toBe(1);

    // Action still exists in system!
    const stillAlive = await prisma.action.findUnique({ where: { id: actionId } });
    expect(stillAlive?.deletedAt).toBeNull();

    const statusRemoved = await pastor.agent.get('/api/google-calendar/status').expect(200);
    expect(statusRemoved.body.removedEvents).toHaveLength(1);

    // Recreate in Google works!
    await pastor.agent
      .post(`/api/google-calendar/events/${actionId}/recreate`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(mockGoogle.createCalls).toBe(2);

    // 6. Simulate invalid_grant -> marks RECONNECT_REQUIRED, then reconnects cleanly!
    mockGoogle.forceInvalidGrant = true;
    await prisma.calendarConnection.update({
      where: { userId: pastor.userId },
      data: { tokenExpiresAt: new Date(Date.now() - 10_000) },
    });
    const syncFail = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncFail.body.summary.status).toBe('RECONNECT_REQUIRED');

    // Reconnect succeeds!
    mockGoogle.forceInvalidGrant = false;
    const reconnectUrl = await pastor.agent
      .get('/api/google-calendar/connect-url?freebusy=true')
      .expect(200);
    await pastor.agent
      .get(
        `/api/google-calendar/callback?code=new-auth-code&state=${encodeURIComponent(
          reconnectUrl.body.state
        )}`
      )
      .expect(302);

    const statusAfterReconnect = await pastor.agent.get('/api/google-calendar/status').expect(200);
    expect(statusAfterReconnect.body.connection.status).toBe('CONNECTED');
    expect(statusAfterReconnect.body.connection.freebusyEnabled).toBe(true);

    // 7. Deleting action in system deletes event in Google
    await pastor.agent
      .delete(`/api/actions/${actionId}`)
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    const syncAfterDel = await pastor.agent
      .post('/api/google-calendar/sync-now')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(syncAfterDel.body.summary.deleted).toBe(1);
    expect(mockGoogle.deleteCalls).toBe(1);

    // 8. Disconnect revokes token
    await pastor.agent
      .delete('/api/google-calendar/disconnect')
      .set('X-CSRF-Token', pastor.csrfToken)
      .expect(200);
    expect(mockGoogle.revokeCalls).toBe(1);
  });
});
