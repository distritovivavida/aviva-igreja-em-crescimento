import { Monitor, Moon, Sun } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme, type ThemePreference } from '../lib/theme';

interface ThemeSwitcherProps {
  compact?: boolean;
}

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

export function ThemeSwitcher({ compact = false }: ThemeSwitcherProps) {
  const { preference, setThemePreference } = useTheme();
  const { session, setSessionData } = useAuth();

  async function handleSelect(next: ThemePreference) {
    setThemePreference(next);
    if (session) {
      try {
        const updated = await apiRequest<typeof session>('/api/profile', {
          method: 'PATCH',
          body: { themePreference: next },
        });
        setSessionData(updated);
      } catch {
        // local preference remains applied
      }
    }
  }

  return (
    <div className="theme-switcher" role="group" aria-label="Selecionar tema de aparência">
      {OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = preference === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            className={`theme-btn ${active ? 'active' : ''}`}
            onClick={() => handleSelect(opt.value)}
            aria-pressed={active}
            title={`Tema: ${opt.label}`}
          >
            <Icon size={16} aria-hidden="true" />
            {!compact && <span>{opt.label}</span>}
            {compact && <span className="sr-only">{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
