import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppLayout } from '../components/AppLayout';
import { AuthProvider, type SessionData } from '../lib/auth';
import { PwaProvider } from '../lib/pwa';
import { ThemeProvider } from '../lib/theme';
import { ChurchesPage } from '../pages/ChurchesPage';

function makeSession(role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER'): SessionData {
  return {
    user: {
      id: 'user-1',
      name: role === 'VIEWER' ? 'Maria Visualizadora' : 'Pr. Administrador',
      email: 'teste@adventistas.org',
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
      id: 'mem-1',
      role,
      arrivalDate: '2024-01-01',
      timeInDistrict: {
        years: 2,
        months: 11,
        days: 0,
        totalDays: 1065,
        isFuture: false,
        label: '2 anos e 11 meses',
      },
    },
    district: {
      id: 'dist-1',
      name: 'Central',
      association: 'Sul-Mato-Grossense',
      systemName: 'Igreja em Crescimento',
      initialYear: 2027,
    },
  };
}

function mockFetchForRole(role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER') {
  const session = makeSession(role);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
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
    if (url.includes('/api/auth/me')) {
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/churches')) {
      return new Response(
        JSON.stringify({
          churches: [
            {
              id: 'c-1',
              name: 'IASD Central',
              type: 'CHURCH',
              city: 'Campo Grande',
              address: 'Av. Afonso Pena, 100',
              leaders: 'Ancião José',
              memberCount: 320,
              deletedAt: null,
              createdAt: '2026-12-01T12:00:00.000Z',
              updatedAt: '2026-12-01T12:00:00.000Z',
            },
          ],
          summary: {
            totalActive: 1,
            totalChurches: 1,
            totalGroups: 0,
            totalMembers: 320,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function renderChurchesWithLayout(role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER') {
  mockFetchForRole(role);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/igrejas']}>
              <Routes>
                <Route path="/" element={<AppLayout />}>
                  <Route path="igrejas" element={<ChurchesPage />} />
                </Route>
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Phase 2 — Frontend RBAC tests (Viewer read-only vs Admin controls)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides all edit/create/delete buttons and Usuários navigation link for VIEWER', async () => {
    renderChurchesWithLayout('VIEWER');

    await waitFor(() => {
      expect(screen.getByText('IASD Central')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /nova igreja ou grupo/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /editar/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /excluir/i })).toBeNull();
    expect(screen.queryByText(/mostrar lixeira/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /usuários/i })).toBeNull();
  });

  it('shows create/edit/delete controls and Usuários navigation link for ADMIN', async () => {
    renderChurchesWithLayout('ADMIN');

    await waitFor(() => {
      expect(screen.getByText('IASD Central')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /nova igreja ou grupo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /editar/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /usuários/i }).length).toBeGreaterThan(0);
  });
});
