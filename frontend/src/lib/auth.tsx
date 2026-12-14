import React, { createContext, useCallback, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiError } from './api';
import { useTheme, type ThemePreference } from './theme';

export interface AppConfig {
  appName: string;
  defaultAssociation: string;
  defaultTimezone: string;
  defaultInitialYear: number;
  allowedEmailDomains: string[];
}

export interface NotificationPrefs {
  system?: boolean;
  email?: boolean;
  push?: boolean;
  whatsapp?: boolean;
  auto7DaysBefore?: boolean;
  auto1DayBefore?: boolean;
  autoOverdue?: boolean;
  autoRedGoal?: boolean;
  autoStaleGoal30Days?: boolean;
  autoWeeklySummary?: boolean;
}

export interface TimeInDistrict {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  isFuture: boolean;
  label: string;
}

export interface SessionData {
  user: {
    id: string;
    name: string;
    email: string;
    pendingEmail: string | null;
    phone: string | null;
    hasAvatar: boolean;
    avatarUrl: string | null;
    themePreference: ThemePreference;
    timezone: string;
    notificationPrefs: NotificationPrefs;
    lgpdConsentAt: string;
    lgpdConsentVersion: string;
    createdAt: string;
  };
  membership: {
    id: string;
    role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER';
    arrivalDate: string | null;
    timeInDistrict: TimeInDistrict | null;
  };
  district: {
    id: string;
    name: string;
    association: string;
    systemName: string;
    initialYear: number;
  };
  sessionId?: string;
}

interface AuthContextValue {
  session: SessionData | null;
  config: AppConfig;
  isLoading: boolean;
  setSessionData: (data: SessionData | null) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const DEFAULT_CONFIG: AppConfig = {
  appName: 'Igreja em Crescimento',
  defaultAssociation: 'Sul-Mato-Grossense',
  defaultTimezone: 'America/Campo_Grande',
  defaultInitialYear: 2027,
  allowedEmailDomains: ['adventistas.org'],
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { setThemePreference } = useTheme();

  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => apiRequest<AppConfig>('/api/config'),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: async () => {
      try {
        return await apiRequest<SessionData>('/api/auth/me');
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          return null;
        }
        throw err;
      }
    },
    staleTime: 60 * 1000,
    retry: false,
  });

  const config = configQuery.data ?? DEFAULT_CONFIG;
  const session = meQuery.data ?? null;

  useEffect(() => {
    document.title = session?.district?.systemName || config.appName;
  }, [config.appName, session?.district?.systemName]);

  useEffect(() => {
    if (session?.user?.themePreference) {
      setThemePreference(session.user.themePreference);
    }
  }, [session?.user?.themePreference, setThemePreference]);

  const setSessionData = useCallback(
    (data: SessionData | null) => {
      queryClient.setQueryData(['auth-me'], data);
    },
    [queryClient]
  );

  const refreshSession = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth-me'] });
  }, [queryClient]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    queryClient.setQueryData(['auth-me'], null);
    queryClient.clear();
  }, [queryClient]);

  return (
    <AuthContext.Provider
      value={{
        session,
        config,
        isLoading: meQuery.isLoading,
        setSessionData,
        refreshSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
