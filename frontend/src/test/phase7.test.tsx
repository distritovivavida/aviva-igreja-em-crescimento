import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GoogleCalendarSection } from '../components/GoogleCalendarSection';
import { AuthProvider } from '../lib/auth';
import { ThemeProvider } from '../lib/theme';

describe('Phase 7 — Frontend tests (Google Agenda section in Meus Dados)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows reconnect button and removed event recreate action when RECONNECT_REQUIRED', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/google-calendar/status')) {
        return new Response(
          JSON.stringify({
            oauthConfigured: true,
            connection: {
              id: 'conn-1',
              googleEmail: 'pastor.pessoal@gmail.com',
              secondaryCalendarName: 'Planejamento Distrital',
              scopeMode: 'ASSIGNED_ONLY',
              freebusyEnabled: false,
              status: 'RECONNECT_REQUIRED',
              lastSyncedAt: '2026-12-04T12:00:00.000Z',
              lastError: 'invalid_grant',
            },
            removedEvents: [
              { actionId: 'a-1', title: 'Treinamento Jovem', startDate: '2027-04-10' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/auth/me')) {
        return new Response(JSON.stringify({ error: 'Não autenticado' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/config')) {
        return new Response(
          JSON.stringify({
            appName: 'Igreja em Crescimento',
            defaultAssociation: 'Sul-Mato-Grossense',
            defaultTimezone: 'America/Campo_Grande',
            defaultInitialYear: 2027,
            allowedEmailDomains: ['adventistas.org'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <AuthProvider>
            <MemoryRouter>
              <GoogleCalendarSection />
            </MemoryRouter>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('pastor.pessoal@gmail.com')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /reconectar google agenda/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /recriar na agenda/i })).toBeInTheDocument();
  });
});
