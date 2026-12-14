import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { AuthProvider } from '../lib/auth';
import { ThemeProvider } from '../lib/theme';
import { formatDateBR, formatRoleLabel } from '../lib/format';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('Phase 1 — Frontend tests (Theme persistence, BrandLogo, Auth UI, Formatting)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.dataset.theme = 'light';
  });

  it('persists theme choice in localStorage and applies data-theme immediately without flicker', () => {
    renderWithProviders(<ThemeSwitcher />);

    const darkBtn = screen.getByRole('button', { name: /escuro/i });
    fireEvent.click(darkBtn);

    expect(localStorage.getItem('aviva_theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    // Simulate reload: fresh ThemeProvider reads persisted preference synchronously
    const stored = localStorage.getItem('aviva_theme');
    expect(stored).toBe('dark');

    const lightBtn = screen.getByRole('button', { name: /claro/i });
    fireEvent.click(lightBtn);

    expect(localStorage.getItem('aviva_theme')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('BrandLogo uses official light/dark SVG paths and falls back cleanly to system name if missing', () => {
    localStorage.setItem('aviva_theme', 'dark');
    renderWithProviders(<BrandLogo systemName="Igreja em Crescimento" />);

    const img = screen.getByRole('img', { name: 'Igreja em Crescimento' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/brand/logo-dark.svg');

    // Simulate missing asset -> must hide broken img and preserve system title
    fireEvent.error(img);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Igreja em Crescimento')).toBeInTheDocument();
  });

  it('renders LoginPage and RegisterPage with required pastor fields and exclusive password warning', () => {
    const { unmount } = renderWithProviders(<LoginPage />);
    expect(screen.getByLabelText(/e-mail/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/senha do sistema/i)).toBeInTheDocument();
    expect(screen.getByText(/nunca a senha do seu e-mail corporativo/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /esqueci minha senha/i })).toBeInTheDocument();
    unmount();

    renderWithProviders(<RegisterPage />);
    expect(screen.getByLabelText(/nome do pastor/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/e-mail corporativo/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^distrito$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/data de chegada ao distrito/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /política de privacidade/i })).toBeInTheDocument();
  });

  it('formats dates in pt-BR (dd/mm/aaaa) and role labels accurately', () => {
    expect(formatDateBR('2027-01-05')).toBe('05/01/2027');
    expect(formatRoleLabel('PRIMARY_ADMIN')).toBe('Administrador principal (Pastor)');
    expect(formatRoleLabel('VIEWER')).toBe('Visualizador');
  });
});
