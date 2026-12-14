import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ClipboardCheck, Layers, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineGoalCell } from '../components/InlineGoalCell';
import { ProjectChecklistDrawer } from '../components/ProjectChecklistDrawer';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  formatYearCellDisplay,
  MEASUREMENT_LABELS,
  type AnnualReviewItem,
  type CatalogResponse,
} from '../lib/indicators';
import { useTheme } from '../lib/theme';

export function IndicatorsOverviewPage() {
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const catalogQuery = useQuery({
    queryKey: ['indicators-catalog'],
    queryFn: () => apiRequest<CatalogResponse>('/api/indicators/catalog'),
  });

  const [editingReview, setEditingReview] = useState<AnnualReviewItem | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [cellFilter, setCellFilter] = useState<'all' | 'filled' | 'empty'>('all');
  const [fastEditMode, setFastEditMode] = useState(false);
  const [drawerTarget, setDrawerTarget] = useState<{
    pillarCode: string;
    indicatorId: string;
    yearIndex: number;
    accent: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  async function handleSaveReview(e: React.FormEvent) {
    e.preventDefault();
    if (!editingReview) return;
    setSavingReview(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/indicators/annual-reviews/${editingReview.yearIndex}`,
        {
          method: 'PUT',
          body: {
            reviewDate: editingReview.reviewDate || null,
            participants: editingReview.participants || null,
            assessment: editingReview.assessment || null,
            nextSteps: editingReview.nextSteps || null,
            completed: editingReview.completed,
          },
        }
      );
      setEditingReview(null);
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar acompanhamento anual.',
      });
    } finally {
      setSavingReview(false);
    }
  }

  if (catalogQuery.isLoading) {
    return (
      <div className="loading-screen">
        <div className="spinner" aria-hidden="true" />
        <span>Carregando ficha Igreja em Crescimento...</span>
      </div>
    );
  }

  if (catalogQuery.isError || !catalogQuery.data) {
    return (
      <div className="alert alert-danger" role="alert">
        <AlertCircle size={18} />
        <span>Não foi possível carregar os indicadores do distrito.</span>
      </div>
    );
  }

  const { pillars, years, annualReviews } = catalogQuery.data;

  const allItemsFlat = pillars.flatMap((p) => p.items);
  const totalCells = allItemsFlat.length * 4;
  const filledCells = allItemsFlat.reduce(
    (acc, item) =>
      acc +
      item.yearSummaries.filter((ys) => formatYearCellDisplay(item.measurementType, ys).filled)
        .length,
    0
  );
  const filledPct = totalCells > 0 ? Math.round((filledCells / totalCells) * 100) : 0;

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ficha Igreja em Crescimento</h1>
          <p className="page-subtitle">
            Associação {session?.district.association} • Distrito{' '}
            <strong>{session?.district.name}</strong> • Ciclo{' '}
            <strong>
              {years[0]?.calendarYear}–{years[3]?.calendarYear}
            </strong>
            . Clique em qualquer ano para definir metas e planejar ações.
          </p>
        </div>
        <div className="row-wrap">
          {isAdmin && (
            <button
              type="button"
              className={`btn ${fastEditMode ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFastEditMode((v) => !v)}
            >
              <Zap size={16} aria-hidden="true" />
              <span>{fastEditMode ? 'Concluir preenchimento rápido' : 'Preencher metas rápido'}</span>
            </button>
          )}
          <Link to="/relatorios" className="btn btn-secondary">
            Exportar Ficha (PDF / Excel)
          </Link>
        </div>
      </div>

      {fastEditMode && (
        <div className="alert alert-info" role="status">
          <span>
            <strong>Modo rápido ativo:</strong> digite as metas diretamente nos campos abaixo e
            pressione <strong>Tab</strong> ou <strong>Enter</strong> — tudo é salvo automaticamente!
            Clique no ícone <strong>↗</strong> em qualquer célula quando quiser cadastrar ações
            detalhadas.
          </span>
        </div>
      )}

      <section className="card stack-md" style={{ gap: 10 }}>
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <strong>Preenchimento da Ficha (4 anos):</strong>{' '}
            <span style={{ color: 'var(--text-secondary)' }}>
              <strong>{filledCells}</strong> de {totalCells} metas/anos preenchidos ({filledPct}%)
            </span>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${cellFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCellFilter('all')}
            >
              Todos ({allItemsFlat.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${cellFilter === 'filled' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCellFilter('filled')}
            >
              Já preenchidos
            </button>
            <button
              type="button"
              className={`btn btn-sm ${cellFilter === 'empty' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCellFilter('empty')}
            >
              Faltam preencher
            </button>
          </div>
        </div>
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ width: `${filledPct}%`, backgroundColor: 'var(--primary)' }}
          />
        </div>
      </section>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {pillars.map((pillar) => {
        const accent = resolvedTheme === 'dark' ? pillar.colorDark : pillar.colorLight;
        const visibleItems = pillar.items.filter((item) => {
          const hasAnyFilled = item.yearSummaries.some(
            (ys) => formatYearCellDisplay(item.measurementType, ys).filled
          );
          if (cellFilter === 'filled') return hasAnyFilled;
          if (cellFilter === 'empty') return !hasAnyFilled;
          return true;
        });
        if (visibleItems.length === 0) return null;

        const pillarFilledCount = pillar.items.filter((item) =>
          item.yearSummaries.some((ys) => formatYearCellDisplay(item.measurementType, ys).filled)
        ).length;

        return (
          <section key={pillar.id} className="stack-md">
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <div className="row-wrap" style={{ gap: 10 }}>
                <span
                  className="pillar-dot"
                  style={{ backgroundColor: accent, width: 14, height: 14 }}
                  aria-hidden="true"
                />
                <h2 className="card-title" style={{ fontSize: '1.15rem' }}>
                  {pillar.name}
                </h2>
                <span className="badge badge-primary">
                  {pillarFilledCount}/{pillar.items.length} iniciados
                </span>
              </div>
              <Link to={`/indicadores/${pillar.code}`} className="btn btn-secondary btn-sm">
                <Layers size={15} aria-hidden="true" />
                <span>Gerenciar indicador</span>
              </Link>
            </div>

            <div className="ficha-table-wrap">
              <table className="ficha-table">
                <thead>
                  <tr>
                    <th style={{ width: '34%' }}>Item</th>
                    {years.map((y) => (
                      <th key={y.yearIndex} style={{ textAlign: 'center' }}>
                        Ano {y.yearIndex} ({y.calendarYear})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.name}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {MEASUREMENT_LABELS[item.measurementType]}
                          {item.numberMode
                            ? ` • ${item.numberMode === 'ACCUMULATED' ? 'Acumulado' : 'Total'}`
                            : ''}
                        </div>
                      </td>
                      {item.yearSummaries.map((ys) => (
                        <td key={ys.yearIndex}>
                          <InlineGoalCell
                            pillarCode={pillar.code}
                            indicatorId={item.id}
                            indicatorName={item.name}
                            measurementType={item.measurementType}
                            ys={ys}
                            accent={accent}
                            fastEditMode={isAdmin && fastEditMode}
                            onOpenChecklist={() =>
                              setDrawerTarget({
                                pillarCode: pillar.code,
                                indicatorId: item.id,
                                yearIndex: ys.yearIndex,
                                accent,
                              })
                            }
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Acompanhamento anual do pastor e do campo</h2>
            <p className="card-subtitle">
              Registre a data, participantes, parecer, próximos passos e marque como realizado para
              cada um dos 4 anos.
            </p>
          </div>
          <ClipboardCheck size={20} color="var(--primary)" aria-hidden="true" />
        </div>

        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
          {annualReviews.map((rev) => (
            <div key={rev.yearIndex} className="session-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <strong>
                  Ano {rev.yearIndex} ({rev.calendarYear})
                </strong>
                <span className={`badge ${rev.completed ? 'badge-success' : ''}`}>
                  {rev.completed ? 'Realizado' : 'Pendente'}
                </span>
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {rev.assessment
                  ? rev.assessment.slice(0, 90) + (rev.assessment.length > 90 ? '...' : '')
                  : 'Nenhum parecer registrado.'}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditingReview({ ...rev })}
              >
                {isAdmin ? 'Registrar / Editar' : 'Ver detalhes'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {editingReview && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="annual-review-title"
        >
          <form className="modal-card form-stack" onSubmit={handleSaveReview}>
            <h2 id="annual-review-title" className="card-title">
              Acompanhamento anual — Ano {editingReview.yearIndex} ({editingReview.calendarYear})
            </h2>

            <div className="field">
              <label htmlFor="rev-date">Data do acompanhamento</label>
              <input
                id="rev-date"
                type="date"
                className="input"
                value={editingReview.reviewDate || ''}
                onChange={(e) =>
                  setEditingReview((r) => (r ? { ...r, reviewDate: e.target.value } : r))
                }
                disabled={!isAdmin}
              />
            </div>

            <div className="field">
              <label htmlFor="rev-participants">Participantes</label>
              <input
                id="rev-participants"
                type="text"
                className="input"
                value={editingReview.participants}
                onChange={(e) =>
                  setEditingReview((r) => (r ? { ...r, participants: e.target.value } : r))
                }
                placeholder="Pastor distrital, Ministerial, Presidente/Secretário..."
                disabled={!isAdmin}
              />
            </div>

            <div className="field">
              <label htmlFor="rev-assessment">Parecer</label>
              <textarea
                id="rev-assessment"
                rows={3}
                className="textarea"
                value={editingReview.assessment}
                onChange={(e) =>
                  setEditingReview((r) => (r ? { ...r, assessment: e.target.value } : r))
                }
                disabled={!isAdmin}
              />
            </div>

            <div className="field">
              <label htmlFor="rev-next">Próximos passos</label>
              <textarea
                id="rev-next"
                rows={3}
                className="textarea"
                value={editingReview.nextSteps}
                onChange={(e) =>
                  setEditingReview((r) => (r ? { ...r, nextSteps: e.target.value } : r))
                }
                disabled={!isAdmin}
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={editingReview.completed}
                onChange={(e) =>
                  setEditingReview((r) => (r ? { ...r, completed: e.target.checked } : r))
                }
                disabled={!isAdmin}
              />
              <span>Acompanhamento anual realizado</span>
            </label>

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditingReview(null)}
              >
                Fechar
              </button>
              {isAdmin && (
                <button type="submit" className="btn btn-primary" disabled={savingReview}>
                  {savingReview ? 'Salvando...' : 'Salvar acompanhamento'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
      {drawerTarget && (
        <ProjectChecklistDrawer
          pillarCode={drawerTarget.pillarCode}
          indicatorId={drawerTarget.indicatorId}
          yearIndex={drawerTarget.yearIndex}
          accentColor={drawerTarget.accent}
          onClose={() => setDrawerTarget(null)}
        />
      )}
    </div>
  );
}
