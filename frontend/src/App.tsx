import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppLayout } from './components/AppLayout';
import { AuthProvider, useAuth } from './lib/auth';
import { PwaProvider } from './lib/pwa';
import { ThemeProvider } from './lib/theme';
import { AcceptInvitePage } from './pages/auth/AcceptInvitePage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { VerifyEmailPage } from './pages/auth/VerifyEmailPage';
import { AgendaPage } from './pages/AgendaPage';
import { AuditHistoryPage } from './pages/AuditHistoryPage';
import { ChurchesPage } from './pages/ChurchesPage';
import { HomePage } from './pages/HomePage';
import { IndicatorsOverviewPage } from './pages/IndicatorsOverviewPage';
import { ItemYearPage } from './pages/ItemYearPage';
import { KanbanPage } from './pages/KanbanPage';
import { MessagesPage } from './pages/MessagesPage';
import { PillarPage } from './pages/PillarPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReportsPage } from './pages/ReportsPage';
import { UsersPage } from './pages/UsersPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="loading-screen">
        <div className="spinner" aria-hidden="true" />
        <span>Carregando sistema...</span>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function GuestOnly({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="loading-screen">
        <div className="spinner" aria-hidden="true" />
        <span>Verificando acesso...</span>
      </div>
    );
  }
  if (session) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/entrar"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        path="/criar-conta"
        element={
          <GuestOnly>
            <RegisterPage />
          </GuestOnly>
        }
      />
      <Route path="/confirmar-email" element={<VerifyEmailPage />} />
      <Route
        path="/esqueci-senha"
        element={
          <GuestOnly>
            <ForgotPasswordPage />
          </GuestOnly>
        }
      />
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/aceitar-convite" element={<AcceptInvitePage />} />

      <Route
        path="/"
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route path="indicadores" element={<IndicatorsOverviewPage />} />
        <Route path="indicadores/:pillarCode" element={<PillarPage />} />
        <Route
          path="indicadores/:pillarCode/:indicatorId/ano/:yearIndex"
          element={<ItemYearPage />}
        />
        <Route path="kanban" element={<KanbanPage />} />
        <Route path="agenda" element={<AgendaPage />} />
        <Route path="mensagens" element={<MessagesPage />} />
        <Route path="relatorios" element={<ReportsPage />} />
        <Route path="historico" element={<AuditHistoryPage />} />
        <Route path="igrejas" element={<ChurchesPage />} />
        <Route
          path="usuarios"
          element={
            <RequireAdmin>
              <UsersPage />
            </RequireAdmin>
          }
        />
        <Route path="meus-dados" element={<ProfilePage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
