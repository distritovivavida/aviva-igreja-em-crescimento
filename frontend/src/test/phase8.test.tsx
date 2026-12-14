import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GlobalSearchBar } from '../components/GlobalSearchBar';
import { ReportsPage } from '../pages/ReportsPage';
import { AuthProvider } from '../lib/auth';
import { PwaProvider } from '../lib/pwa';
import { ThemeProvider } from '../lib/theme';

const MOCK_SESSION = {
  user: {
    id: 'u-1',
    name: 'Pr. Teste',
    email: 'pr.teste@adventistas.org',
    pendingEmail: null,
    phone: null,
    hasAvatar: false,
    avatarUrl: null,
    themePreference: 'light',
    timezone: 'America/Campo_Grande',
    notificationPrefs: {},
    lgpdConsentAt: '2026-01-01T00:00:00.000Z',
    lgpdConsentVersion: '1.0',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  membership: {
    id: 'm-1',
    role: 'PRIMARY_ADMIN',
    arrivalDate: '2024-01-10',
    timeInDistrict: null,
  },
  district: {
    id: 'd-1',
    name: 'Distrito Central',
    association: 'Sul-Mato-Grossense',
    systemName: 'Igreja em Crescimento',
    initialYear: 2027,
  },
};

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </AuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Phase 8 — Frontend tests (Reports PDF/Excel & Global Search)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders ReportsPage with Official 6x4 PDF, Period PDF/Excel buttons, and live preview', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(JSON.stringify(MOCK_SESSION), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/churches')) {
        return new Response(JSON.stringify({ churches: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/reports/summary')) {
        return new Response(
          JSON.stringify({
            district: MOCK_SESSION.district,
            pastorName: 'Pr. Teste',
            filter: { yearIndex: 1, calendarYear: 2027, month: null, churchId: null, churchName: null, pillarCode: null },
            overallPercent: 50,
            overallFarol: 'YELLOW',
            coverageLabel: 'baseado em 1 de 27 itens',
            pillars: [
              {
                id: 'p-1',
                code: '01-lideranca',
                name: '01 Liderança',
                averagePercent: 50,
                farol: 'YELLOW',
                items: [
                  {
                    indicatorId: 'ind-1',
                    name: 'Treinamentos',
                    years: [
                      { yearIndex: 1, calendarYear: 2027, progressPercent: 50, farol: 'YELLOW', compactText: '1/2 (50%)' },
                      { yearIndex: 2, calendarYear: 2028, progressPercent: null, farol: 'GRAY', compactText: '—' },
                      { yearIndex: 3, calendarYear: 2029, progressPercent: null, farol: 'GRAY', compactText: '—' },
                      { yearIndex: 4, calendarYear: 2030, progressPercent: null, farol: 'GRAY', compactText: '—' },
                    ],
                  },
                ],
              },
            ],
            annualReviews: [],
            churchesSummary: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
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
    });

    wrap(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText('Treinamentos')).toBeInTheDocument();
    });
    expect(screen.getByText('1/2 (50%)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /baixar ficha 4 anos/i })).toHaveAttribute(
      'href',
      '/api/reports/sheet.pdf'
    );
    expect(screen.getByRole('link', { name: /exportar excel/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/reports/period.xlsx')
    );
  });

  it('displays categorized global search results in GlobalSearchBar', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/search')) {
        return new Response(
          JSON.stringify({
            query: 'Jovem',
            indicators: [
              { id: 'ind-j', name: 'Comunidade Jovem', pillarCode: '05-novas-geracoes', pillarName: '05 Novas Gerações' },
            ],
            actions: [
              {
                id: 'act-1',
                title: 'Vigília Jovem Distrital',
                status: 'PLANNED',
                startDate: '2027-06-12',
                indicatorId: 'ind-j',
                indicatorName: 'Comunidade Jovem',
                pillarCode: '05-novas-geracoes',
                yearIndex: 1,
              },
            ],
            churches: [],
            projects: [],
            conversations: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/auth/me')) {
        return new Response(JSON.stringify(MOCK_SESSION), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    wrap(<GlobalSearchBar />);
    const input = screen.getByLabelText(/busca global no distrito/i);
    fireEvent.change(input, { target: { value: 'Jovem' } });

    await waitFor(() => {
      expect(screen.getByText('Vigília Jovem Distrital')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/Comunidade Jovem/).length).toBeGreaterThanOrEqual(1);
  });
});
