import { useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import type { EventClickArg, EventDropArg } from '@fullcalendar/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';
import type { CatalogResponse } from '../lib/indicators';
import { useTheme } from '../lib/theme';
import type { ChurchItem } from './ChurchesPage';

interface CalendarEventItem {
  id: string;
  entityId: string;
  eventType: 'ACTION' | 'OCCURRENCE' | 'MILESTONE' | 'CHECKLIST' | 'CHURCH_EVENT';
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  status: string;
  pillarCode: string;
  pillarName: string;
  indicatorId: string;
  indicatorName: string;
  yearIndex: number;
  colorLight: string;
  colorDark: string;
  location: string | null;
  responsibleName: string | null;
  editable: boolean;
}

interface CalendarConflict {
  type: 'PERSON' | 'LOCATION' | 'TIME';
  date: string;
  time: string | null;
  eventIds: [string, string];
  titles: [string, string];
  message: string;
}

const TYPE_PREFIX: Record<CalendarEventItem['eventType'], string> = {
  ACTION: '📌',
  OCCURRENCE: '🔁',
  MILESTONE: '🎯',
  CHECKLIST: '⏳',
  CHURCH_EVENT: '⛪',
};

export function AgendaPage() {
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const [pillarCode, setPillarCode] = useState('');
  const [indicatorId, setIndicatorId] = useState('');
  const [yearIndex, setYearIndex] = useState('');
  const [churchId, setChurchId] = useState('');
  const [ministryAreaId, setMinistryAreaId] = useState('');
  const [responsibleUserId, setResponsibleUserId] = useState('');

  const [visibleRange, setVisibleRange] = useState<{ start: string; end: string } | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventItem | null>(null);
  const [pendingReschedule, setPendingReschedule] = useState<{
    event: CalendarEventItem;
    newDate: string;
    newTime: string | null;
    revert: () => void;
  } | null>(null);
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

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

  const calendarQuery = useQuery({
    queryKey: [
      'calendar-events',
      pillarCode,
      indicatorId,
      yearIndex,
      churchId,
      ministryAreaId,
      responsibleUserId,
    ],
    queryFn: () =>
      apiRequest<{ events: CalendarEventItem[]; conflicts: CalendarConflict[] }>(
        `/api/calendar/events?${params.toString()}`
      ),
  });

  const freebusyQuery = useQuery({
    queryKey: ['google-freebusy', visibleRange?.start, visibleRange?.end],
    enabled: Boolean(visibleRange),
    retry: false,
    queryFn: () =>
      apiRequest<{ enabled: boolean; busy: Array<{ start: string; end: string }> }>(
        `/api/google-calendar/freebusy?timeMin=${encodeURIComponent(visibleRange!.start)}&timeMax=${encodeURIComponent(visibleRange!.end)}`
      ),
  });

  const catalog = catalogQuery.data;
  const churches = churchesQuery.data?.churches ?? [];
  const allIndicators =
    catalog?.pillars
      .filter((p) => !pillarCode || p.code === pillarCode)
      .flatMap((p) => p.items) ?? [];

  const events = calendarQuery.data?.events ?? [];
  const conflicts = calendarQuery.data?.conflicts ?? [];

  const busyEvents =
    freebusyQuery.data?.enabled && freebusyQuery.data.busy.length > 0
      ? freebusyQuery.data.busy.map((slot, idx) => ({
          id: `gbusy-${idx}-${slot.start}`,
          title: '🔒 Ocupado (Google)',
          start: slot.start,
          end: slot.end,
          allDay: false,
          backgroundColor: resolvedTheme === 'dark' ? '#334155' : '#CBD5E1',
          borderColor: resolvedTheme === 'dark' ? '#475569' : '#94A3B8',
          textColor: resolvedTheme === 'dark' ? '#E2E8F0' : '#334155',
          editable: false,
          extendedProps: { isGoogleBusy: true },
        }))
      : [];

  const fcEvents = [
    ...events.map((ev) => {
      const color = resolvedTheme === 'dark' ? ev.colorDark : ev.colorLight;
      return {
        id: ev.id,
        title: `${TYPE_PREFIX[ev.eventType]} ${ev.title}`,
        start: ev.start,
        end: ev.end,
        allDay: ev.allDay,
        backgroundColor: color,
        borderColor: color,
        textColor: resolvedTheme === 'dark' ? '#0F1720' : '#FFFFFF',
        editable: isAdmin && ev.editable,
        extendedProps: { raw: ev },
      };
    }),
    ...busyEvents,
  ];

  function handleEventClick(arg: EventClickArg) {
    const raw = arg.event.extendedProps.raw as CalendarEventItem | undefined;
    if (raw) setSelectedEvent(raw);
  }

  function handleEventDrop(arg: EventDropArg) {
    const raw = arg.event.extendedProps.raw as CalendarEventItem | undefined;
    if (!raw || !isAdmin || (raw.eventType !== 'ACTION' && raw.eventType !== 'OCCURRENCE')) {
      arg.revert();
      return;
    }

    const start = arg.event.start;
    if (!start) {
      arg.revert();
      return;
    }

    const yyyy = start.getFullYear();
    const mm = String(start.getMonth() + 1).padStart(2, '0');
    const dd = String(start.getDate()).padStart(2, '0');
    const newDate = `${yyyy}-${mm}-${dd}`;
    const newTime = arg.event.allDay
      ? null
      : `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;

    setPendingReschedule({
      event: raw,
      newDate,
      newTime,
      revert: arg.revert,
    });
  }

  async function confirmReschedule() {
    if (!pendingReschedule) return;
    setSavingReschedule(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/calendar/reschedule', {
        method: 'PATCH',
        body: {
          eventType: pendingReschedule.event.eventType,
          id: pendingReschedule.event.entityId,
          newDate: pendingReschedule.newDate,
          ...(pendingReschedule.newTime !== null ? { newTime: pendingReschedule.newTime } : {}),
        },
      });
      setPendingReschedule(null);
      setFeedback({ type: 'success', text: res.message });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['calendar-events'] }),
        queryClient.invalidateQueries({ queryKey: ['kanban'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    } catch (err) {
      pendingReschedule.revert();
      setPendingReschedule(null);
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Não foi possível reagendar o evento.',
      });
    } finally {
      setSavingReschedule(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Agenda Distrital</h1>
          <p className="page-subtitle">
            Ações, encontros recorrentes, marcos de metas e prazos de pendências com detecção de
            conflitos.
            {isAdmin ? ' Arraste um evento para reagendar.' : ''}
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

      {/* Conflict Warnings */}
      {conflicts.length > 0 && (
        <section className="alert alert-warning" role="alert">
          <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="stack-md" style={{ gap: 6 }}>
            <strong>{conflicts.length} conflito(s) detectado(s) na agenda:</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem' }}>
              {conflicts.slice(0, 6).map((c, idx) => (
                <li key={idx}>
                  <strong>{formatDateBR(c.date)}</strong>
                  {c.time ? ` (${c.time})` : ''}: {c.message}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Filters (same as Kanban) */}
      <section className="card" aria-label="Filtros da Agenda">
        <div className="kanban-filters">
          <select
            className="select"
            value={pillarCode}
            onChange={(e) => {
              setPillarCode(e.target.value);
              setIndicatorId('');
            }}
            aria-label="Filtrar agenda por indicador"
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
            aria-label="Filtrar agenda por item"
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
            aria-label="Filtrar agenda por ano"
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
            aria-label="Filtrar agenda por igreja"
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
            aria-label="Filtrar agenda por área"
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
            aria-label="Filtrar agenda por responsável"
          >
            <option value="">Todos os responsáveis</option>
            {catalog?.districtMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          locale={ptBrLocale}
          initialView="dayGridMonth"
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay,listMonth',
          }}
          buttonText={{
            today: 'Hoje',
            month: 'Mês',
            week: 'Semana',
            day: 'Dia',
            list: 'Lista',
          }}
          height="auto"
          editable={isAdmin}
          events={fcEvents}
          datesSet={(arg) =>
            setVisibleRange({
              start: arg.start.toISOString(),
              end: arg.end.toISOString(),
            })
          }
          eventClick={handleEventClick}
          eventDrop={handleEventDrop}
        />
      </section>

      {/* Event Details Modal */}
      {selectedEvent && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card stack-md">
            <h2 className="card-title">{selectedEvent.title}</h2>
            <p className="card-subtitle">
              {selectedEvent.pillarName} • {selectedEvent.indicatorName} (Ano{' '}
              {selectedEvent.yearIndex})
            </p>
            <div className="stack-md" style={{ gap: 6, fontSize: '0.9rem' }}>
              <div>
                <strong>Data:</strong> {formatDateBR(selectedEvent.start.slice(0, 10))}
                {!selectedEvent.allDay ? ` às ${selectedEvent.start.slice(11, 16)}` : ''}
              </div>
              {selectedEvent.location && (
                <div>
                  <strong>Local:</strong> {selectedEvent.location}
                </div>
              )}
              {selectedEvent.responsibleName && (
                <div>
                  <strong>Responsável:</strong> {selectedEvent.responsibleName}
                </div>
              )}
            </div>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedEvent(null)}
              >
                Fechar
              </button>
              {selectedEvent.eventType === 'CHURCH_EVENT' ? (
                <a
                  href="https://viva-vida-one.vercel.app/agenda"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary"
                  onClick={() => setSelectedEvent(null)}
                >
                  <ExternalLink size={15} />
                  <span>Abrir no Viva Vida</span>
                </a>
              ) : (
                <Link
                  to={`/indicadores/${selectedEvent.pillarCode}/${selectedEvent.indicatorId}/ano/${selectedEvent.yearIndex}`}
                  className="btn btn-primary"
                  onClick={() => setSelectedEvent(null)}
                >
                  <ExternalLink size={15} />
                  <span>Abrir planejamento</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drag Reschedule Confirmation Modal */}
      {pendingReschedule && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card stack-md">
            <h2 className="card-title">Confirmar reagendamento</h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              Deseja mover <strong>{pendingReschedule.event.title}</strong> para{' '}
              <strong>{formatDateBR(pendingReschedule.newDate)}</strong>
              {pendingReschedule.newTime ? ` às ${pendingReschedule.newTime}` : ''}?
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  pendingReschedule.revert();
                  setPendingReschedule(null);
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingReschedule}
                onClick={() => void confirmReschedule()}
              >
                {savingReschedule ? 'Reagendando...' : 'Confirmar nova data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
