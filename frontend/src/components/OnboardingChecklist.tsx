import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, ChevronUp, Circle, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  link: string;
  ctaLabel: string;
}

interface OnboardingResponse {
  completedCount: number;
  totalCount: number;
  allDone: boolean;
  steps: OnboardingStep[];
}

export function OnboardingChecklist() {
  const { session } = useAuth();
  const storageKey = `aviva_onboarding_collapsed_${session?.district.id ?? 'default'}`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const query = useQuery({
    queryKey: ['onboarding'],
    queryFn: () => apiRequest<OnboardingResponse>('/api/onboarding'),
    enabled: Boolean(session),
  });

  if (!query.data || query.data.allDone) return null;

  const { completedCount, totalCount, steps } = query.data;
  const visibleSteps = isAdmin ? steps : steps.filter((s) => s.id !== 'team');
  const pct = Math.round((completedCount / Math.max(1, totalCount)) * 100);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  if (collapsed) {
    return (
      <section
        className="card"
        aria-label="Primeiros passos guiados (recolhido)"
        style={{ padding: '12px 16px' }}
      >
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row-wrap" style={{ gap: 10 }}>
            <Compass size={19} color="var(--primary)" />
            <strong style={{ fontSize: '0.92rem' }}>Primeiros passos no distrito</strong>
            <span className="badge badge-primary">
              {completedCount}/{totalCount} concluídas ({pct}%)
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleCollapsed}
            aria-expanded="false"
          >
            <span>Mostrar guia</span>
            <ChevronDown size={15} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card stack-md" aria-label="Primeiros passos guiados">
      <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="row-wrap" style={{ gap: 10 }}>
          <Compass size={22} color="var(--primary)" />
          <div>
            <h2 className="card-title">Primeiros passos no distrito</h2>
            <p className="card-subtitle">
              {completedCount} de {totalCount} etapas concluídas ({pct}%) — siga este guia para
              colocar seu planejamento em movimento.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={toggleCollapsed}
          aria-expanded="true"
        >
          <span>Recolher</span>
          <ChevronUp size={16} />
        </button>
      </div>

      <div className="progress-track">
        <div
          className="progress-fill"
          style={{
            width: `${pct}%`,
            backgroundColor: 'var(--primary)',
          }}
        />
      </div>

      <div className="form-grid form-grid-2" style={{ gap: 10 }}>
        {visibleSteps.map((step) => (
          <div
            key={step.id}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 10,
              opacity: step.completed ? 0.72 : 1,
            }}
          >
            <div style={{ display: 'flex', gap: 10 }}>
              {step.completed ? (
                <CheckCircle2 size={18} color="var(--success)" style={{ flexShrink: 0, marginTop: 2 }} />
              ) : (
                <Circle size={18} color="var(--text-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
              )}
              <div>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: '0.9rem',
                    textDecoration: step.completed ? 'line-through' : 'none',
                  }}
                >
                  {step.title}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  {step.description}
                </div>
              </div>
            </div>
            {!step.completed && (
              <Link to={step.link} className="btn btn-secondary btn-sm" style={{ flexShrink: 0 }}>
                {step.ctaLabel}
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
