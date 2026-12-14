import { env } from '../../config/env.js';

export class InvalidGrantError extends Error {
  constructor(message = 'invalid_grant') {
    super(message);
    this.name = 'InvalidGrantError';
  }
}

export interface GoogleTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  scope?: string;
}

export interface GoogleEventInput {
  summary: string;
  description?: string;
  location?: string;
  date: string; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD
  startTime?: string | null; // HH:mm
  timeZone: string;
}

export interface GoogleRemoteEvent {
  id: string;
  etag?: string;
  status: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  updated?: string; // ISO
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

export interface GoogleCalendarApiAdapter {
  exchangeCode(code: string): Promise<GoogleTokenResponse>;
  refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse>;
  revokeToken(token: string): Promise<void>;
  getUserEmail(accessToken: string): Promise<string>;
  createSecondaryCalendar(accessToken: string, summary: string, timeZone: string): Promise<string>;
  createEvent(
    accessToken: string,
    calendarId: string,
    input: GoogleEventInput
  ): Promise<{ id: string; etag?: string; updated?: string }>;
  updateEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    input: GoogleEventInput
  ): Promise<{ id: string; etag?: string; updated?: string }>;
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>;
  listEventsIncremental(
    accessToken: string,
    calendarId: string,
    syncToken?: string | null
  ): Promise<{ items: GoogleRemoteEvent[]; nextSyncToken?: string }>;
  queryFreeBusy(
    accessToken: string,
    timeMin: string,
    timeMax: string,
    timeZone: string
  ): Promise<Array<{ start: string; end: string }>>;
}

function buildGoogleEventBody(input: GoogleEventInput) {
  if (input.startTime && /^\d{2}:\d{2}$/.test(input.startTime)) {
    const startDt = `${input.date}T${input.startTime}:00`;
    const [h, m] = input.startTime.split(':').map(Number);
    const endH = String(Math.min(23, h + 1)).padStart(2, '0');
    const endDt = `${input.date}T${endH}:${String(m).padStart(2, '0')}:00`;
    return {
      summary: input.summary,
      description: input.description || '',
      location: input.location || '',
      start: { dateTime: startDt, timeZone: input.timeZone },
      end: { dateTime: endDt, timeZone: input.timeZone },
    };
  }

  const endBase = input.endDate && input.endDate >= input.date ? input.endDate : input.date;
  const exclusiveEnd = new Date(new Date(`${endBase}T00:00:00.000Z`).getTime() + 86_400_000)
    .toISOString()
    .slice(0, 10);

  return {
    summary: input.summary,
    description: input.description || '',
    location: input.location || '',
    start: { date: input.date },
    end: { date: exclusiveEnd },
  };
}

class RealGoogleCalendarAdapter implements GoogleCalendarApiAdapter {
  async exchangeCode(code: string): Promise<GoogleTokenResponse> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
      }),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      if (data.error === 'invalid_grant') throw new InvalidGrantError();
      throw new Error(`Erro OAuth Google (${res.status}): ${String(data.error_description || data.error || '')}`);
    }
    return {
      accessToken: String(data.access_token),
      refreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
      expiresIn: Number(data.expires_in || 3600),
      scope: data.scope ? String(data.scope) : undefined,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token',
      }),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      if (data.error === 'invalid_grant') throw new InvalidGrantError();
      throw new Error(`Erro ao renovar token Google (${res.status})`);
    }
    return {
      accessToken: String(data.access_token),
      expiresIn: Number(data.expires_in || 3600),
      scope: data.scope ? String(data.scope) : undefined,
    };
  }

  async revokeToken(token: string): Promise<void> {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
    }).catch(() => undefined);
  }

  async getUserEmail(accessToken: string): Promise<string> {
    const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as { email?: string };
    return data.email || 'conta@google.com';
  }

  async createSecondaryCalendar(
    accessToken: string,
    summary: string,
    timeZone: string
  ): Promise<string> {
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ summary, timeZone }),
    });
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || !data.id) {
      throw new Error(data.error?.message || 'Erro ao criar agenda secundária no Google.');
    }
    return data.id;
  }

  async createEvent(accessToken: string, calendarId: string, input: GoogleEventInput) {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildGoogleEventBody(input)),
      }
    );
    const data = (await res.json()) as { id?: string; etag?: string; updated?: string };
    if (!res.ok || !data.id) {
      throw new Error(`Erro ao criar evento no Google (${res.status}).`);
    }
    return { id: data.id, etag: data.etag, updated: data.updated };
  }

  async updateEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    input: GoogleEventInput
  ) {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildGoogleEventBody(input)),
      }
    );
    const data = (await res.json()) as { id?: string; etag?: string; updated?: string };
    if (!res.ok || !data.id) {
      throw new Error(`Erro ao atualizar evento no Google (${res.status}).`);
    }
    return { id: data.id, etag: data.etag, updated: data.updated };
  }

  async deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      throw new Error(`Erro ao excluir evento no Google (${res.status}).`);
    }
  }

  async listEventsIncremental(
    accessToken: string,
    calendarId: string,
    syncToken?: string | null
  ): Promise<{ items: GoogleRemoteEvent[]; nextSyncToken?: string }> {
    const params = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true' });
    if (syncToken) params.set('syncToken', syncToken);

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.status === 410) {
      // Sync token expired -> full re-sync without syncToken
      return this.listEventsIncremental(accessToken, calendarId, null);
    }
    const data = (await res.json()) as {
      items?: GoogleRemoteEvent[];
      nextSyncToken?: string;
    };
    if (!res.ok) {
      throw new Error(`Erro ao sincronizar eventos do Google (${res.status}).`);
    }
    return {
      items: data.items ?? [],
      nextSyncToken: data.nextSyncToken,
    };
  }

  async queryFreeBusy(
    accessToken: string,
    timeMin: string,
    timeMax: string,
    timeZone: string
  ) {
    const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        timeMin,
        timeMax,
        timeZone,
        items: [{ id: 'primary' }],
      }),
    });
    const data = (await res.json()) as {
      calendars?: { primary?: { busy?: Array<{ start: string; end: string }> } };
    };
    if (!res.ok) return [];
    return data.calendars?.primary?.busy ?? [];
  }
}

let activeAdapter: GoogleCalendarApiAdapter = new RealGoogleCalendarAdapter();

export function getGoogleCalendarAdapter(): GoogleCalendarApiAdapter {
  return activeAdapter;
}

export function setGoogleCalendarAdapterForTests(adapter: GoogleCalendarApiAdapter) {
  activeAdapter = adapter;
}

export function resetGoogleCalendarAdapter() {
  activeAdapter = new RealGoogleCalendarAdapter();
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}
