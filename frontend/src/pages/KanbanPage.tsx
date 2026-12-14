import React, { useState } from 'react';
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  GripVertical,
  MapPin,
  MessageSquare,
  User,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';
import type { ActionStatus, CatalogResponse, ReadinessSummary } from '../lib/indicators';
import { useTheme } from '../lib/theme';
import type { ChurchItem } from './ChurchesPage';

type KanbanColumnId = 'IDEA' | 'PLANNED' | 'IN_PROGRESS' | 'WAITING' | 'DONE';

interface KanbanCardItem {
  id: string;
  kind: 'ACTION' | 'OCCURRENCE';
  title: string;
  status: ActionStatus;
  pillarCode: string;
  pillarName: string;
  colorLight: string;
  colorDark: string;
  indicatorId: string;
  indicatorName: string;
  yearIndex: number;
  calendarYear: number;
  ministryAreaName: string | null;
  churchName: string | null;
  location: string | null;
  startDate: string | null;
  actualDate: string | null;
  startTime: string | null;
  responsibleName: string | null;
  assignees: string[];
  readiness: ReadinessSummary;
  isOverdue: boolean;
  unreadMessagesCount: number;
  cancelReason: string | null;
  actualParticipants: number | null;
  actualResult: string | null;
  learnings: string | null;
}

const COLUMNS: Array<{ id: KanbanColumnId; title: string }> = [
  { id: 'IDEA', title: 'Ideias' },
  { id: 'PLANNED', title: 'Planejado' },
  { id: 'IN_PROGRESS', title: 'Em andamento' },
  { id: 'WAITING', title: 'Aguardando' },
  { id: 'DONE', title: 'Realizado' },
];

function KanbanColumnBox({
  id,
  title,
  count,
  children,
}: {
  id: KanbanColumnId;
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      className={`kanban-column ${isOver ? 'over' : ''}`}
      aria-label={`Coluna ${title}`}
    >
      <div className="kanban-column-header">
        <strong style={{ fontSize: '0.92rem' }}>{title}</strong>
        <span className="badge">{count}</span>
      </div>
      {children}
    </section>
  );
}

function KanbanCardView({
  card,
  accent,
  isAdmin,
  onMoveRequest,
}: {
  card: KanbanCardItem;
  accent: string;
  isAdmin: boolean;
  onMoveRequest: (card: KanbanCardItem, targetCol: KanbanColumnId) => void;
}) {
  const dragId = `${card.kind}:${card.id}`;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: dragId,
    data: { card },
    disabled: !isAdmin || card.status === 'CANCELLED',
  });

  const style: React.CSSProperties = {
    borderLeft: `4px solid ${accent}`,
    transform: CSS.Translate.toString(transform),
  };

  const validTargets: KanbanColumnId[] =
    card.kind === 'OCCURRENCE'
      ? ['PLANNED', 'DONE']
      : ['IDEA', 'PLANNED', 'IN_PROGRESS', 'WAITING', 'DONE'];

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`kanban-card ${isDragging ? 'dragging' : ''}`}
    >
      <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
        <Link
          to={`/indicadores/${card.pillarCode}/${card.indicatorId}/ano/${card.yearIndex}`}
          style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text)', flex: 1 }}
        >
          {card.title}
        </Link>
        {isAdmin && card.status !== 'CANCELLED' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 28, padding: '2px 4px', cursor: 'grab' }}
            aria-label={`Arrastar ${card.title}`}
            {...listeners}
            {...attributes}
          >
            <GripVertical size={15} />
          </button>
        )}
      </div>

      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
        <span style={{ color: accent, fontWeight: 600 }}>{card.indicatorName}</span> • Ano{' '}
        {card.yearIndex} ({card.calendarYear})
      </div>

      <div className="row-wrap" style={{ gap: 6 }}>
        {card.isOverdue && (
          <span className="badge" style={{ color: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }}>
            <Clock size={12} /> Atrasada
          </span>
        )}
        {card.kind === 'OCCURRENCE' && <span className="badge">Encontro</span>}
        {card.readiness.total > 0 && (
          <span className="badge">
            Prontidão: {card.readiness.resolved}/{card.readiness.total}
          </span>
        )}
        {card.unreadMessagesCount > 0 && (
          <span className="badge badge-primary">
            <MessageSquare size={12} /> {card.unreadMessagesCount}
          </span>
        )}
      </div>

      <div className="stack-md" style={{ gap: 4, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
        {(card.actualDate || card.startDate) && (
          <span className="row-wrap" style={{ gap: 5 }}>
            <Calendar size={13} />
            <span>
              {card.status === 'DONE' && card.actualDate
                ? `Realizada em ${formatDateBR(card.actualDate)}`
                : formatDateBR(card.startDate)}
              {card.startTime ? ` às ${card.startTime}` : ''}
            </span>
          </span>
        )}
        {card.location && (
          <span className="row-wrap" style={{ gap: 5 }}>
            <MapPin size={13} />
            <span>{card.location}</span>
          </span>
        )}
        {card.responsibleName && (
          <span className="row-wrap" style={{ gap: 5 }}>
            <User size={13} />
            <span>{card.responsibleName}</span>
          </span>
        )}
      </div>

      {/* Accessible "Mover para" control for mobile & keyboard */}
      {isAdmin && card.status !== 'CANCELLED' && (
        <div style={{ marginTop: 4 }}>
          <select
            className="select"
            style={{ minHeight: 36, padding: '4px 10px', fontSize: '0.82rem' }}
            value={card.status}
            aria-label={`Mover ${card.title} para`}
            onChange={(e) => {
              const next = e.target.value as KanbanColumnId;
              if (next !== card.status) onMoveRequest(card, next);
            }}
          >
            {validTargets.map((col) => (
              <option key={col} value={col}>
                Mover para: {COLUMNS.find((c) => c.id === col)?.title}
              </option>
            ))}
          </select>
        </div>
      )}
    </article>
  );
}

export function KanbanPage() {
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  // Filters
  const [pillarCode, setPillarCode] = useState('');
  const [indicatorId, setIndicatorId] = useState('');
  const [yearIndex, setYearIndex] = useState('');
  const [churchId, setChurchId] = useState('');
  const [ministryAreaId, setMinistryAreaId] = useState('');
  const [responsibleUserId, setResponsibleUserId] = useState('');
  const [dueFilter, setDueFilter] = useState('');
  const [includeCancelled, setIncludeCancelled] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  // Quick completion modal when moving to DONE
  const [completingCard, setCompletingCard] = useState<KanbanCardItem | null>(null);
  const [actualDate, setActualDate] = useState(new Date().toISOString().slice(0, 10));
  const [actualParticipants, setActualParticipants] = useState('');
  const [actualResult, setActualResult] = useState('');
  const [learnings, setLearnings] = useState('');
  const [completionPhoto, setCompletionPhoto] = useState<File | null>(null);
  const [savingDone, setSavingDone] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const catalogQuery = useQuery({
    queryKey: ['indicators-catalog'],
    queryFn: () => apiRequest<CatalogResponse>('/api/indicators/catalog'),
  });

  const churchesQuery = useQuery({
    queryKey: ['churches-simple'],
    queryFn: () => apiRequest<{ churches: ChurchItem[] }>('/api/churches'),
  });

  const params = new URLSearchParams();
  if (pillarCode) params.set('pillarCode', pillarCode);
  if (indicatorId) params.set('indicatorId', indicatorId);
  if (yearIndex) params.set('yearIndex', yearIndex);
  if (churchId) params.set('churchId', churchId);
  if (ministryAreaId) params.set('ministryAreaId', ministryAreaId);
  if (responsibleUserId) params.set('responsibleUserId', responsibleUserId);
  if (dueFilter) params.set('dueFilter', dueFilter);
  if (includeCancelled) params.set('includeCancelled', 'true');

  const kanbanQuery = useQuery({
    queryKey: [
      'kanban',
      pillarCode,
      indicatorId,
      yearIndex,
      churchId,
      ministryAreaId,
      responsibleUserId,
      dueFilter,
      includeCancelled,
    ],
    queryFn: () => apiRequest<{ cards: KanbanCardItem[] }>(`/api/kanban?${params.toString()}`),
  });

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['kanban'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['calendar-events'] }),
      queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
      queryClient.invalidateQueries({ queryKey: ['item-year'] }),
    ]);
  }

  async function executeMove(card: KanbanCardItem, targetCol: KanbanColumnId) {
    setFeedback(null);
    if (targetCol === 'DONE') {
      setCompletingCard(card);
      setActualDate(card.actualDate || new Date().toISOString().slice(0, 10));
      setActualParticipants(
        card.actualParticipants !== null ? String(card.actualParticipants) : ''
      );
      setActualResult(card.actualResult || '');
      setLearnings(card.learnings || '');
      setCompletionPhoto(null);
      return;
    }

    try {
      const endpoint =
        card.kind === 'OCCURRENCE'
          ? `/api/kanban/occurrences/${card.id}/move`
          : `/api/kanban/actions/${card.id}/move`;
      const targetStatus = card.kind === 'OCCURRENCE' ? 'PLANNED' : targetCol;

      const res = await apiRequest<{ message: string }>(endpoint, {
        method: 'POST',
        body: { status: targetStatus },
      });
      setFeedback({ type: 'success', text: res.message });
      await invalidateAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Não foi possível mover o cartão.',
      });
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const card = active.data.current?.card as KanbanCardItem | undefined;
    const targetCol = over.id as KanbanColumnId;
    if (!card || card.status === targetCol) return;
    if (card.kind === 'OCCURRENCE' && targetCol !== 'PLANNED' && targetCol !== 'DONE') {
      return;
    }
    void executeMove(card, targetCol);
  }

  async function handleConfirmComplete(e: React.FormEvent) {
    e.preventDefault();
    if (!completingCard) return;
    setSavingDone(true);
    setFeedback(null);
    try {
      const endpoint =
        completingCard.kind === 'OCCURRENCE'
          ? `/api/kanban/occurrences/${completingCard.id}/move`
          : `/api/kanban/actions/${completingCard.id}/move`;

      const body =
        completingCard.kind === 'OCCURRENCE'
          ? {
              status: 'DONE',
              actualDate,
              participantsCount: actualParticipants ? Number(actualParticipants) : null,
              notes: learnings || null,
            }
          : {
              status: 'DONE',
              actualDate,
              actualParticipants: actualParticipants ? Number(actualParticipants) : null,
              actualResult: actualResult || null,
              learnings: learnings || null,
            };

      const res = await apiRequest<{ message: string }>(endpoint, { method: 'POST', body });

      if (completionPhoto && completingCard.kind === 'ACTION') {
        const fd = new FormData();
        fd.append('file', completionPhoto);
        await apiRequest(`/api/actions/${completingCard.id}/attachments`, {
          method: 'POST',
          body: fd,
          isFormData: true,
        });
      }

      setCompletingCard(null);
      setFeedback({ type: 'success', text: res.message });
      await invalidateAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao concluir ação.',
      });
    } finally {
      setSavingDone(false);
    }
  }

  const catalog = catalogQuery.data;
  const churches = churchesQuery.data?.churches ?? [];
  const cards = kanbanQuery.data?.cards ?? [];
  const allIndicators =
    catalog?.pillars
      .filter((p) => !pillarCode || p.code === pillarCode)
      .flatMap((p) => p.items) ?? [];

  const cancelledCards = cards.filter((c) => c.status === 'CANCELLED');

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Kanban de Execução</h1>
          <p className="page-subtitle">
            {isAdmin
              ? 'Arraste os cartões no computador ou use "Mover para" no celular. Concluir uma ação atualiza o painel e a agenda na hora.'
              : 'Visualização do andamento das ações do distrito (modo somente leitura).'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filters */}
      <section className="card stack-md" aria-label="Filtros do Kanban">
        <div className="kanban-filters">
          <select
            className="select"
            value={pillarCode}
            onChange={(e) => {
              setPillarCode(e.target.value);
              setIndicatorId('');
            }}
            aria-label="Filtrar por indicador"
          >
            <option value="">Todos os indicadores</option>
            {catalog?.pillars.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={indicatorId}
            onChange={(e) => setIndicatorId(e.target.value)}
            aria-label="Filtrar por item"
          >
            <option value="">Todos os itens</option>
            {allIndicators.map((ind) => (
              <option key={ind.id} value={ind.id}>
                {ind.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={yearIndex}
            onChange={(e) => setYearIndex(e.target.value)}
            aria-label="Filtrar por ano"
          >
            <option value="">Todos os 4 anos</option>
            {catalog?.years.map((y) => (
              <option key={y.yearIndex} value={y.yearIndex}>
                Ano {y.yearIndex} ({y.calendarYear})
              </option>
            ))}
          </select>

          <select
            className="select"
            value={churchId}
            onChange={(e) => setChurchId(e.target.value)}
            aria-label="Filtrar por igreja"
          >
            <option value="">Todas as igrejas</option>
            {churches.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={ministryAreaId}
            onChange={(e) => setMinistryAreaId(e.target.value)}
            aria-label="Filtrar por área"
          >
            <option value="">Todas as áreas</option>
            {catalog?.ministryAreas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={responsibleUserId}
            onChange={(e) => setResponsibleUserId(e.target.value)}
            aria-label="Filtrar por responsável"
          >
            <option value="">Todos os responsáveis</option>
            {catalog?.districtMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={dueFilter}
            onChange={(e) => setDueFilter(e.target.value)}
            aria-label="Filtrar por prazo"
          >
            <option value="">Qualquer prazo</option>
            <option value="overdue">Em atraso</option>
            <option value="next7">Próximos 7 dias</option>
            <option value="thisMonth">Este mês</option>
            <option value="noDate">Sem data</option>
          </select>
        </div>

        <label className="checkbox-row" style={{ padding: 0 }}>
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
          />
          <span>Exibir ações canceladas</span>
        </label>
      </section>

      {kanbanQuery.isLoading ? (
        <div className="loading-screen">
          <div className="spinner" aria-hidden="true" />
          <span>Carregando quadro Kanban...</span>
        </div>
      ) : (
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="kanban-board">
            {COLUMNS.map((col) => {
              const colCards = cards.filter((c) => c.status === col.id);
              return (
                <KanbanColumnBox key={col.id} id={col.id} title={col.title} count={colCards.length}>
                  {colCards.length === 0 ? (
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', padding: '8px 2px' }}>
                      Nenhum cartão aqui.
                    </p>
                  ) : (
                    colCards.map((card) => (
                      <KanbanCardView
                        key={`${card.kind}-${card.id}`}
                        card={card}
                        accent={resolvedTheme === 'dark' ? card.colorDark : card.colorLight}
                        isAdmin={isAdmin}
                        onMoveRequest={(c, next) => void executeMove(c, next)}
                      />
                    ))
                  )}
                </KanbanColumnBox>
              );
            })}
          </div>
        </DndContext>
      )}

      {includeCancelled && cancelledCards.length > 0 && (
        <section className="card stack-md">
          <h2 className="card-title">Canceladas ({cancelledCards.length})</h2>
          <div className="stack-md">
            {cancelledCards.map((c) => (
              <div key={c.id} className="session-item" style={{ opacity: 0.78 }}>
                <div>
                  <strong>{c.title}</strong>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {c.indicatorName} • Motivo: {c.cancelReason || 'Não informado'}
                  </div>
                </div>
                <span className="badge">Cancelada</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quick Done Modal */}
      {completingCard && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="complete-action-title"
        >
          <form className="modal-card form-stack" onSubmit={handleConfirmComplete}>
            <h2 id="complete-action-title" className="card-title">
              Registrar conclusão — Realizado
            </h2>
            <p className="card-subtitle">{completingCard.title}</p>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="done-date">Data real de realização *</label>
                <input
                  id="done-date"
                  type="date"
                  className="input"
                  value={actualDate}
                  onChange={(e) => setActualDate(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="done-participants">Participantes presentes</label>
                <input
                  id="done-participants"
                  type="number"
                  min={0}
                  className="input"
                  value={actualParticipants}
                  onChange={(e) => setActualParticipants(e.target.value)}
                  placeholder="Ex.: 48"
                />
              </div>
            </div>

            {completingCard.kind === 'ACTION' && (
              <div className="field">
                <label htmlFor="done-result">Resultado alcançado</label>
                <textarea
                  id="done-result"
                  rows={2}
                  className="textarea"
                  value={actualResult}
                  onChange={(e) => setActualResult(e.target.value)}
                  placeholder="Descreva os frutos e resultados práticos..."
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="done-learnings">Aprendizados / observações</label>
              <textarea
                id="done-learnings"
                rows={2}
                className="textarea"
                value={learnings}
                onChange={(e) => setLearnings(e.target.value)}
                placeholder="O que deu certo e o que pode melhorar na próxima edição?"
              />
            </div>

            {completingCard.kind === 'ACTION' && (
              <div className="field">
                <label htmlFor="done-photo">Foto ou comprovante (opcional, até 10 MB)</label>
                <input
                  id="done-photo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  className="input"
                  onChange={(e) => setCompletionPhoto(e.target.files?.[0] ?? null)}
                />
              </div>
            )}

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCompletingCard(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingDone}>
                {savingDone ? 'Salvando...' : 'Confirmar como Realizado'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
