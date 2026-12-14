import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  ListChecks,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';
import {
  ACTION_STATUS_LABELS,
  type ItemYearResponse,
} from '../lib/indicators';
import { FarolBadge, ProgressRing } from './ProgressRing';

interface ProjectChecklistDrawerProps {
  pillarCode: string;
  indicatorId: string;
  yearIndex: number;
  accentColor?: string;
  onClose: () => void;
}

export function ProjectChecklistDrawer({
  pillarCode,
  indicatorId,
  yearIndex,
  accentColor = 'var(--primary)',
  onClose,
}: ProjectChecklistDrawerProps) {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const [newActionTitle, setNewActionTitle] = useState('');
  const [addingAction, setAddingAction] = useState(false);
  const [newStepByAction, setNewStepByAction] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const itemQuery = useQuery({
    queryKey: ['item-year', indicatorId, yearIndex, false],
    queryFn: () =>
      apiRequest<ItemYearResponse>(`/api/indicators/${indicatorId}/years/${yearIndex}`),
  });

  async function syncAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['item-year', indicatorId, yearIndex] }),
      queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] }),
      queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['kanban'] }),
      queryClient.invalidateQueries({ queryKey: ['onboarding'] }),
    ]);
  }

  async function handleAddQuickAction(e: React.FormEvent) {
    e.preventDefault();
    if (!newActionTitle.trim()) return;
    setAddingAction(true);
    try {
      const created = await apiRequest<{ action?: { id: string } }>('/api/actions', {
        method: 'POST',
        body: {
          indicatorId,
          yearIndex,
          title: newActionTitle.trim(),
          status: 'IDEA',
        },
      });
      if (created.action?.id) {
        setExpandedIds((prev) => ({ ...prev, [created.action!.id]: true }));
      }
      setNewActionTitle('');
      await syncAll();
    } finally {
      setAddingAction(false);
    }
  }

  async function handleToggleStep(actionId: string, stepId: string, completed: boolean) {
    setBusyId(stepId);
    try {
      await apiRequest(`/api/actions/${actionId}/steps/${stepId}`, {
        method: 'PATCH',
        body: { completed },
      });
      await syncAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddStep(actionId: string, e: React.FormEvent) {
    e.preventDefault();
    const title = (newStepByAction[actionId] || '').trim();
    if (!title) return;
    setBusyId(`add-${actionId}`);
    try {
      await apiRequest(`/api/actions/${actionId}/steps`, {
        method: 'POST',
        body: { title },
      });
      setNewStepByAction((prev) => ({ ...prev, [actionId]: '' }));
      await syncAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteStep(actionId: string, stepId: string) {
    setBusyId(stepId);
    try {
      await apiRequest(`/api/actions/${actionId}/steps/${stepId}`, {
        method: 'DELETE',
      });
      await syncAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActionDone(actionId: string, currentlyDone: boolean) {
    setBusyId(actionId);
    try {
      await apiRequest(`/api/actions/${actionId}`, {
        method: 'PATCH',
        body: {
          status: currentlyDone ? 'IN_PROGRESS' : 'DONE',
          ...(!currentlyDone ? { actualDate: new Date().toISOString().slice(0, 10) } : {}),
        },
      });
      await syncAll();
    } finally {
      setBusyId(null);
    }
  }

  const data = itemQuery.data;
  const activeActions = (data?.actions ?? []).filter(
    (a) => !a.deletedAt && a.status !== 'CANCELLED'
  );

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Checklist de projetos do item"
      onClick={onClose}
    >
      <aside className="drawer-panel stack-md" onClick={(e) => e.stopPropagation()}>
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {data ? `${data.indicator.pillar.name} • Ano ${yearIndex} (${data.indicatorYear.calendarYear})` : 'Carregando...'}
            </div>
            <h2 className="card-title" style={{ fontSize: '1.2rem', marginTop: 2 }}>
              <ListChecks size={19} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {data?.indicator.name ?? 'Checklist de Projetos'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar painel">
            <X size={18} />
          </button>
        </div>

        {itemQuery.isLoading || !data ? (
          <div className="loading-screen" style={{ minHeight: 200 }}>
            <div className="spinner" aria-hidden="true" />
            <span>Carregando checklist...</span>
          </div>
        ) : (
          <>
            {/* Live Progress Header */}
            <div
              className="session-item"
              style={{
                gap: 14,
                padding: 14,
                borderLeft: `4px solid ${accentColor}`,
              }}
            >
              <ProgressRing
                percent={data.progress.clampedProgressPercent}
                size={76}
                strokeWidth={8}
                color={accentColor}
                label={`Progresso de ${data.indicator.name}`}
              />
              <div className="stack-md" style={{ gap: 6, flex: 1 }}>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <FarolBadge
                    farol={data.progress.farol}
                    hasGoal={
                      data.progress.targetValue !== null ||
                      data.progress.calculable ||
                      activeActions.length > 0
                    }
                    calendarYear={data.indicatorYear.calendarYear}
                  />
                </div>
                <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  {data.indicator.measurementType === 'ACTIONS' ? (
                    <>
                      <strong>
                        {activeActions.filter((a) => a.status === 'DONE').length}
                      </strong>{' '}
                      de{' '}
                      <strong>
                        {data.progress.targetValue ?? activeActions.length}
                      </strong>{' '}
                      ações concluídas
                      {data.progress.targetValue === null ? ' (meta automática)' : ''}
                    </>
                  ) : data.indicator.measurementType === 'CONSTRUCTION' ? (
                    <>
                      Avanço:{' '}
                      <strong>
                        {data.progress.clampedProgressPercent !== null
                          ? `${Math.round(data.progress.clampedProgressPercent)}%`
                          : '0%'}
                      </strong>
                      {data.progress.targetValue !== null
                        ? ` • Meta: ${data.progress.targetValue} obra(s)`
                        : ''}
                    </>
                  ) : (
                    <>
                      Realizado: <strong>{data.progress.currentValue ?? 0}</strong>
                      {data.progress.targetValue !== null
                        ? ` • Meta: ${data.progress.targetValue}`
                        : ''}
                    </>
                  )}
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${data.progress.clampedProgressPercent ?? 0}%`,
                      backgroundColor: accentColor,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Quick Add Action */}
            {isAdmin && (
              <form className="row-wrap" onSubmit={handleAddQuickAction} style={{ gap: 8 }}>
                <input
                  type="text"
                  className="input"
                  style={{ flex: 1 }}
                  value={newActionTitle}
                  onChange={(e) => setNewActionTitle(e.target.value)}
                  placeholder="Adicionar nova ação/projeto (Enter)..."
                  aria-label="Nova ação rápida no checklist"
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={addingAction}>
                  <Plus size={15} />
                  <span>Adicionar</span>
                </button>
              </form>
            )}

            {/* Actions & Interactive Step Checklists (Accordion) */}
            {activeActions.length > 0 && (
              <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  Projetos / Ações ({activeActions.length})
                </span>
                {(() => {
                  const anyExpanded = activeActions.some((a) => expandedIds[a.id]);
                  return (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        if (anyExpanded) {
                          setExpandedIds({});
                        } else {
                          const next: Record<string, boolean> = {};
                          for (const a of activeActions) next[a.id] = true;
                          setExpandedIds(next);
                        }
                      }}
                    >
                      {anyExpanded ? 'Recolher todas' : 'Expandir todas'}
                    </button>
                  );
                })()}
              </div>
            )}

            <div className="stack-md" style={{ flex: 1, overflowY: 'auto', paddingRight: 2 }}>
              {activeActions.length === 0 ? (
                <div
                  style={{
                    padding: 20,
                    textAlign: 'center',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border-strong)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.88rem',
                  }}
                >
                  Nenhuma ação cadastrada neste ano ainda. Digite acima para criar a primeira!
                </div>
              ) : (
                activeActions.map((act) => {
                  const isExpanded = Boolean(expandedIds[act.id]);
                  const stepsDone = act.steps.filter((s) => s.completed).length;
                  const stepsTotal = act.steps.length;
                  const stepPct =
                    act.status === 'DONE'
                      ? 100
                      : stepsTotal > 0
                        ? Math.round((stepsDone / stepsTotal) * 100)
                        : 0;
                  const allStepsDone = stepsTotal > 0 && stepsDone === stepsTotal;
                  const toggleExpand = () =>
                    setExpandedIds((prev) => ({ ...prev, [act.id]: !prev[act.id] }));

                  return (
                    <div
                      key={act.id}
                      className="session-item stack-md"
                      style={{
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: isExpanded ? 10 : 0,
                        padding: isExpanded ? 12 : '10px 12px',
                      }}
                    >
                      <div
                        className="row-wrap"
                        style={{ justifyContent: 'space-between', gap: 8, cursor: 'pointer' }}
                        onClick={toggleExpand}
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleExpand();
                          }
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                          <span style={{ display: 'inline-flex', color: 'var(--text-secondary)', flexShrink: 0 }} aria-hidden="true">
                            {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{act.title}</div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {ACTION_STATUS_LABELS[act.status]}
                              {act.startDate ? ` • ${formatDateBR(act.startDate)}` : ''}
                              {stepsTotal > 0 ? ` • ${stepsDone}/${stepsTotal} etapas (${stepPct}%)` : ''}
                            </div>
                          </div>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              act.status === 'DONE' ? 'btn-secondary' : 'btn-primary'
                            }`}
                            disabled={busyId === act.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleActionDone(act.id, act.status === 'DONE');
                            }}
                          >
                            <CheckCircle2 size={14} />
                            <span>{act.status === 'DONE' ? 'Reabrir' : 'Concluir'}</span>
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="stack-md" style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                          {stepsTotal > 0 && (
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{
                                  width: `${stepPct}%`,
                                  backgroundColor: stepPct === 100 ? 'var(--success)' : accentColor,
                                }}
                              />
                            </div>
                          )}

                          {/* Interactive Step Checkboxes */}
                          {act.steps.length > 0 && (
                            <div className="stack-md" style={{ gap: 6 }}>
                              {act.steps.map((st) => (
                                <div
                                  key={st.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '6px 8px',
                                    borderRadius: 6,
                                    backgroundColor: 'var(--surface-subtle)',
                                  }}
                                >
                                  <label
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      cursor: isAdmin ? 'pointer' : 'default',
                                      flex: 1,
                                      fontSize: '0.86rem',
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={st.completed}
                                      disabled={!isAdmin || busyId === st.id}
                                      onChange={(e) =>
                                        st.id && handleToggleStep(act.id, st.id, e.target.checked)
                                      }
                                    />
                                    <span
                                      style={
                                        st.completed
                                          ? { textDecoration: 'line-through', opacity: 0.65 }
                                          : undefined
                                      }
                                    >
                                      {st.title}
                                    </span>
                                  </label>
                                  {isAdmin && st.id && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      style={{ padding: 4 }}
                                      disabled={busyId === st.id}
                                      onClick={() => handleDeleteStep(act.id, st.id!)}
                                      aria-label={`Remover etapa ${st.title}`}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {allStepsDone && act.status !== 'DONE' && isAdmin && (
                            <div className="alert alert-success" style={{ padding: '6px 10px', fontSize: '0.82rem' }}>
                              <span>Todas as etapas foram concluídas! Clique em <strong>Concluir</strong> acima.</span>
                            </div>
                          )}

                          {/* Inline add step */}
                          {isAdmin && (
                            <form
                              className="row-wrap"
                              style={{ gap: 6 }}
                              onSubmit={(e) => handleAddStep(act.id, e)}
                            >
                              <input
                                type="text"
                                className="input"
                                style={{ flex: 1, height: 34, fontSize: '0.82rem' }}
                                value={newStepByAction[act.id] || ''}
                                onChange={(e) =>
                                  setNewStepByAction((prev) => ({ ...prev, [act.id]: e.target.value }))
                                }
                                placeholder="+ Adicionar tarefa/etapa neste projeto..."
                                aria-label={`Adicionar etapa em ${act.title}`}
                              />
                              <button
                                type="submit"
                                className="btn btn-secondary btn-sm"
                                disabled={busyId === `add-${act.id}`}
                              >
                                <Plus size={14} />
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="row-wrap" style={{ justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Fechar
              </button>
              <Link
                to={`/indicadores/${pillarCode}/${indicatorId}/ano/${yearIndex}`}
                className="btn btn-primary btn-sm"
                onClick={onClose}
              >
                <span>Abrir planejamento completo</span>
                <ExternalLink size={14} />
              </Link>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
