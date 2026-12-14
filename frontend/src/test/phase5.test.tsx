import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, type SessionData } from '../lib/auth';
import { PwaProvider } from '../lib/pwa';
import { ThemeProvider } from '../lib/theme';
import { KanbanPage } from '../pages/KanbanPage';

function makeSession(role: 'ADMIN' | 'VIEWER'): SessionData {
  return {
    user: {
      id: 'u-1',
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
    membership: {
      id: 'm-1',
      role,
      arrivalDate: '2024-01-01',
      timeInDistrict: null,
    },
    district: {
      id: 'd-1',
      name: 'Central',
      association: 'Sul-Mato-Grossense',
      systemName: 'Igreja em Crescimento',
      initialYear: 2027,
    },
  };
}

function renderKanban(role: 'ADMIN' | 'VIEWER') {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/api/auth/me')) {
      return new Response(JSON.stringify(makeSession(role)), {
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
    if (url.includes('/api/kanban')) {
      return new Response(
        JSON.stringify({
          cards: [
            {
              id: 'a-1',
              kind: 'ACTION',
              title: 'Treinamento de Líderes',
              status: 'PLANNED',
              pillarCode: '01-lideranca',
              pillarName: '01 Liderança',
              colorLight: '#3B6FB6',
              colorDark: '#72A4E8',
              indicatorId: 'ind-1',
              indicatorName: 'Treinamentos',
              yearIndex: 1,
              calendarYear: 2027,
              ministryAreaName: 'Jovem',
              churchName: 'IASD Central',
              location: 'IASD Central',
              startDate: '2027-04-10',
              actualDate: null,
              startTime: '15:00',
              responsibleName: 'Pr. João',
              assignees: [],
              readiness: { total: 2, resolved: 1, pending: 1, percentage: 50, missingTitles: ['Som'] },
              isOverdue: false,
              unreadMessagesCount: 0,
              cancelReason: null,
              actualParticipants: null,
              actualResult: null,
              learnings: null,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/api/indicators/catalog')) {
      return new Response(
        JSON.stringify({
          initialYear: 2027,
          years: [{ yearIndex: 1, calendarYear: 2027 }],
          pillars: [],
          ministryAreas: [],
          districtMembers: [],
          annualReviews: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ churches: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <MemoryRouter>
              <KanbanPage />
            </MemoryRouter>
          </AuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Phase 5 — Frontend tests (Kanban columns & Viewer read-only)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders all 5 columns and shows Mover para control for ADMIN', async () => {
    renderKanban('ADMIN');
    await waitFor(() => {
      expect(screen.getByText('Treinamento de Líderes')).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/coluna ideias/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/coluna realizado/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/mover treinamento de líderes para/i)).toBeInTheDocument();
  });

  it('hides Mover para and drag handle for VIEWER', async () => {
    renderKanban('VIEWER');
    await waitFor(() => {
      expect(screen.getByText('Treinamento de Líderes')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText(/mover treinamento de líderes para/i)).toBeNull();
    expect(screen.queryByLabelText(/arrastar treinamento de líderes/i)).toBeNull();
  });
});
