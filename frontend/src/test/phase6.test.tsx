import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConversationBox } from '../components/ConversationBox';
import { AuthProvider, type SessionData } from '../lib/auth';
import { ThemeProvider } from '../lib/theme';

function makeSession(role: 'ADMIN' | 'VIEWER'): SessionData {
  return {
    user: {
      id: 'u-2',
      name: 'Usuário Teste',
      email: 'u@adventistas.org',
      pendingEmail: null,
      phone: null,
      hasAvatar: false,
      avatarUrl: null,
      themePreference: 'light',
      timezone: 'America/Campo_Grande',
      notificationPrefs: {},
      lgpdConsentAt: '2026-12-01T12:00:00.000Z',
      lgpdConsentVersion: '1.0',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
    membership: { id: 'm-2', role, arrivalDate: '2024-01-01', timeInDistrict: null },
    district: {
      id: 'd-1',
      name: 'Central',
      association: 'Sul-Mato-Grossense',
      systemName: 'Igreja em Crescimento',
      initialYear: 2027,
    },
  };
}

describe('Phase 6 — Frontend privacy test for ConversationBox', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows private notice and admin explicit-join button when non-participant ADMIN gets 403', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(JSON.stringify(makeSession('ADMIN')), {
          status: 200,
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
      return new Response(
        JSON.stringify({
          error: 'Você não participa desta conversa.',
          code: 'NOT_A_PARTICIPANT',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <AuthProvider>
            <MemoryRouter>
              <ConversationBox targetType="ACTION" targetId="act-99" />
            </MemoryRouter>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/entrar nesta conversa/i)).toBeInTheDocument();
    });
  });
});
