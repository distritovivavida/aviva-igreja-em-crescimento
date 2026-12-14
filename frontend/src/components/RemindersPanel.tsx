import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateBR } from '../lib/format';
import type { ActionDetail, DistrictMemberBrief } from '../lib/indicators';

type ReminderFrequency = 'ONCE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM' | 'DAYS_BEFORE';
type DeliveryChannel = 'SYSTEM' | 'EMAIL' | 'PUSH' | 'WHATSAPP' | 'GOOGLE_CALENDAR';

interface ReminderItem {
  id: string;
  targetType: 'INDICATOR_YEAR' | 'ACTION' | 'CHECKLIST_ITEM' | 'GOAL';
  actionId: string | null;
  title: string;
  message: string;
  frequency: ReminderFrequency;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  monthlyRule: string | null;
  customIntervalDays: number | null;
  daysBefore: number | null;
  timeOfDay: string;
  startDate: string;
  endDate: string | null;
  recipientUserIds: string[];
  channels: DeliveryChannel[];
  active: boolean;
  recentDeliveries: Array<{
    id: string;
    channel: DeliveryChannel;
    status: string;
    scheduledForKey: string;
    lastError: string | null;
  }>;
}

const FREQ_LABELS: Record<ReminderFrequency, string> = {
  ONCE: 'Única vez',
  DAILY: 'Diária',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensal',
  CUSTOM: 'Personalizada (a cada X dias)',
  DAYS_BEFORE: 'X dias antes da data',
};

const CHANNEL_LABELS: Record<DeliveryChannel, string> = {
  SYSTEM: 'Sistema',
  EMAIL: 'E-mail',
  PUSH: 'Push',
  WHATSAPP: 'WhatsApp',
  GOOGLE_CALENDAR: 'Google Agenda',
};

const DOW_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface RemindersPanelProps {
  indicatorYearId: string;
  indicatorName: string;
  actions: ActionDetail[];
  members: DistrictMemberBrief[];
  isAdmin: boolean;
}

export function RemindersPanel({
  indicatorYearId,
  indicatorName,
  actions,
  members,
  isAdmin,
}: RemindersPanelProps) {
  const queryClient = useQueryClient();

  const [formOpen, setFormOpen] = useState(false);
  const [targetActionId, setTargetActionId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [frequency, setFrequency] = useState<ReminderFrequency>('WEEKLY');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1]);
  const [monthlyMode, setMonthlyMode] = useState<'DAY' | 'LAST_FRIDAY'>('DAY');
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [customIntervalDays, setCustomIntervalDays] = useState(10);
  const [daysBefore, setDaysBefore] = useState(3);
  const [timeOfDay, setTimeOfDay] = useState('08:00');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [recipientUserIds, setRecipientUserIds] = useState<string[]>(() =>
    members.length > 0 ? [members[0].userId] : []
  );
  const [channels, setChannels] = useState<DeliveryChannel[]>(['SYSTEM', 'EMAIL', 'WHATSAPP']);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  const statusQuery = useQuery({
    queryKey: ['reminders-status'],
    queryFn: () =>
      apiRequest<{ webPushConfigured: boolean; wahaConfigured: boolean }>('/api/reminders/status'),
  });

  const remindersQuery = useQuery({
    queryKey: ['reminders', indicatorYearId],
    queryFn: () =>
      apiRequest<{ reminders: ReminderItem[] }>(
        `/api/reminders?indicatorYearId=${encodeURIComponent(indicatorYearId)}`
      ),
  });

  const actionIds = actions.map((a) => a.id);
  const actionRemindersQuery = useQuery({
    queryKey: ['reminders-all-district'],
    queryFn: () => apiRequest<{ reminders: ReminderItem[] }>('/api/reminders'),
  });

  const combinedReminders = (() => {
    const map = new Map<string, ReminderItem>();
    for (const r of remindersQuery.data?.reminders ?? []) map.set(r.id, r);
    for (const r of actionRemindersQuery.data?.reminders ?? []) {
      if (r.actionId && actionIds.includes(r.actionId)) {
        map.set(r.id, r);
      }
    }
    return Array.from(map.values());
  })();

  function toggleChannel(ch: DeliveryChannel) {
    setChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]));
  }

  function toggleDow(d: number) {
    setDaysOfWeek((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  function toggleRecipient(uid: string) {
    setRecipientUserIds((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/reminders', {
        method: 'POST',
        body: {
          targetType: targetActionId ? 'ACTION' : 'INDICATOR_YEAR',
          indicatorYearId: targetActionId ? null : indicatorYearId,
          actionId: targetActionId || null,
          title,
          message,
          frequency,
          daysOfWeek: frequency === 'WEEKLY' ? daysOfWeek : [],
          dayOfMonth: frequency === 'MONTHLY' && monthlyMode === 'DAY' ? dayOfMonth : null,
          monthlyRule:
            frequency === 'MONTHLY' && monthlyMode === 'LAST_FRIDAY' ? 'LAST_DOW_5' : null,
          customIntervalDays: frequency === 'CUSTOM' ? customIntervalDays : null,
          daysBefore: frequency === 'DAYS_BEFORE' ? daysBefore : null,
          timeOfDay,
          startDate,
          endDate: endDate || null,
          recipientUserIds:
            recipientUserIds.length > 0
              ? recipientUserIds
              : members.slice(0, 1).map((m) => m.userId),
          channels,
        },
      });
      setFormOpen(false);
      setTitle('');
      setMessage('');
      setFeedback({ type: 'success', text: 'Lembrete agendado no servidor com sucesso.' });
      await queryClient.invalidateQueries({ queryKey: ['reminders'] });
      await queryClient.invalidateQueries({ queryKey: ['reminders-all-district'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao criar lembrete.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(r: ReminderItem) {
    try {
      await apiRequest(`/api/reminders/${r.id}`, {
        method: 'PATCH',
        body: { active: !r.active },
      });
      await queryClient.invalidateQueries({ queryKey: ['reminders'] });
      await queryClient.invalidateQueries({ queryKey: ['reminders-all-district'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao atualizar lembrete.',
      });
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiRequest(`/api/reminders/${id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['reminders'] });
      await queryClient.invalidateQueries({ queryKey: ['reminders-all-district'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao remover lembrete.',
      });
    }
  }

  return (
    <section className="card stack-md">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 className="card-title">
            <Bell size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Lembretes e WhatsApp ({combinedReminders.length})
          </h2>
          <p className="card-subtitle">
            Disparos automáticos no servidor (mesmo com o app fechado) por Sistema, E-mail, Push e
            WhatsApp.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setFormOpen((v) => !v)}
          >
            <Plus size={15} />
            <span>{formOpen ? 'Fechar' : 'Novo lembrete'}</span>
          </button>
        )}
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

      {formOpen && isAdmin && (
        <form className="form-stack" onSubmit={handleCreate}>
          <hr className="divider" />

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="rem-target">Vincular a</label>
              <select
                id="rem-target"
                className="select"
                value={targetActionId}
                onChange={(e) => setTargetActionId(e.target.value)}
              >
                <option value="">Item do ano ({indicatorName})</option>
                {actions
                  .filter((a) => !a.deletedAt)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      Ação: {a.title}
                    </option>
                  ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="rem-title">Título do lembrete *</label>
              <input
                id="rem-title"
                type="text"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Confirmar palestrante e som"
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="rem-msg">Mensagem *</label>
            <textarea
              id="rem-msg"
              rows={2}
              className="textarea"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Texto enviado no aviso, e-mail e WhatsApp..."
              required
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="rem-freq">Frequência</label>
              <select
                id="rem-freq"
                className="select"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as ReminderFrequency)}
              >
                {(Object.keys(FREQ_LABELS) as ReminderFrequency[]).map((f) => (
                  <option key={f} value={f}>
                    {FREQ_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="rem-time">Horário (no fuso do destinatário)</label>
              <input
                id="rem-time"
                type="time"
                className="input"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
                required
              />
            </div>
          </div>

          {frequency === 'WEEKLY' && (
            <div className="field">
              <label>Dias da semana</label>
              <div className="chip-grid">
                {DOW_LABELS.map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    className={`chip-toggle ${daysOfWeek.includes(idx) ? 'selected' : ''}`}
                    onClick={() => toggleDow(idx)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {frequency === 'MONTHLY' && (
            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="rem-monthly-mode">Regra mensal</label>
                <select
                  id="rem-monthly-mode"
                  className="select"
                  value={monthlyMode}
                  onChange={(e) => setMonthlyMode(e.target.value as 'DAY' | 'LAST_FRIDAY')}
                >
                  <option value="DAY">Dia fixo do mês (dia 31 vira último dia)</option>
                  <option value="LAST_FRIDAY">Última sexta-feira do mês</option>
                </select>
              </div>
              {monthlyMode === 'DAY' && (
                <div className="field">
                  <label htmlFor="rem-dom">Dia do mês (1 a 31)</label>
                  <input
                    id="rem-dom"
                    type="number"
                    min={1}
                    max={31}
                    className="input"
                    value={dayOfMonth}
                    onChange={(e) => setDayOfMonth(Number(e.target.value))}
                  />
                </div>
              )}
            </div>
          )}

          {frequency === 'CUSTOM' && (
            <div className="field">
              <label htmlFor="rem-custom">Repetir a cada quantos dias?</label>
              <input
                id="rem-custom"
                type="number"
                min={1}
                max={365}
                className="input"
                value={customIntervalDays}
                onChange={(e) => setCustomIntervalDays(Number(e.target.value))}
              />
            </div>
          )}

          {frequency === 'DAYS_BEFORE' && (
            <div className="field">
              <label htmlFor="rem-days-before">Quantos dias antes da data da ação?</label>
              <input
                id="rem-days-before"
                type="number"
                min={0}
                max={365}
                className="input"
                value={daysBefore}
                onChange={(e) => setDaysBefore(Number(e.target.value))}
              />
            </div>
          )}

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="rem-start">Data de início</label>
              <input
                id="rem-start"
                type="date"
                className="input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="rem-end">Data de término (opcional)</label>
              <input
                id="rem-end"
                type="date"
                className="input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Destinatários</label>
            <div className="chip-grid">
              {members.map((m) => (
                <button
                  key={m.userId}
                  type="button"
                  className={`chip-toggle ${recipientUserIds.includes(m.userId) ? 'selected' : ''}`}
                  onClick={() => toggleRecipient(m.userId)}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Canais de envio</label>
            <div className="chip-grid">
              {(['SYSTEM', 'EMAIL', 'PUSH', 'WHATSAPP'] as DeliveryChannel[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className={`chip-toggle ${channels.includes(ch) ? 'selected' : ''}`}
                  onClick={() => toggleChannel(ch)}
                >
                  {CHANNEL_LABELS[ch]}
                </button>
              ))}
            </div>
            {channels.includes('WHATSAPP') && statusQuery.data && !statusQuery.data.wahaConfigured && (
              <span className="field-hint">
                WhatsApp automático (WAHA) ainda não configurado no `.env` — você poderá enviar
                manualmente em 1 clique pelo botão WhatsApp ou subir o container WAHA na porta 3095.
              </span>
            )}
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Agendando...' : 'Salvar lembrete'}
            </button>
          </div>
        </form>
      )}

      {combinedReminders.length > 0 && (
        <div className="stack-md" style={{ gap: 8 }}>
          {combinedReminders.map((r) => (
            <div key={r.id} className="session-item" style={!r.active ? { opacity: 0.65 } : undefined}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <strong>{r.title}</strong>
                  <span className="badge">{FREQ_LABELS[r.frequency]}</span>
                  <span className="badge">{r.timeOfDay}</span>
                  {r.channels.map((ch) => (
                    <span key={ch} className="badge badge-primary">
                      {CHANNEL_LABELS[ch]}
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                  {r.message} • Início: {formatDateBR(r.startDate)}
                  {r.endDate ? ` até ${formatDateBR(r.endDate)}` : ''}
                </div>
              </div>

              <div className="row-wrap" style={{ gap: 6 }}>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `*Lembrete — ${r.title}*\n${r.message}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                  title="Enviar este lembrete agora pelo WhatsApp"
                >
                  <MessageCircle size={14} />
                  <span>WhatsApp</span>
                </a>
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleToggleActive(r)}
                      title={r.active ? 'Pausar lembrete' : 'Reativar lembrete'}
                    >
                      {r.active ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDelete(r.id)}
                      title="Excluir lembrete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
