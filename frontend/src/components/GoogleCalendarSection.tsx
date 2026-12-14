import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Link2,
  RefreshCw,
  RotateCcw,
  Unlink,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR, formatDateTimeBR } from '../lib/format';

interface GoogleStatusResponse {
  oauthConfigured: boolean;
  connection: {
    id: string;
    googleEmail: string;
    secondaryCalendarName: string;
    scopeMode: 'ASSIGNED_ONLY' | 'ALL_DISTRICT';
    freebusyEnabled: boolean;
    status: 'CONNECTED' | 'RECONNECT_REQUIRED' | 'ERROR';
    lastSyncedAt: string | null;
    lastError: string | null;
  } | null;
  removedEvents: Array<{
    actionId: string;
    title: string;
    startDate: string | null;
  }>;
}

export function GoogleCalendarSection() {
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  const statusQuery = useQuery({
    queryKey: ['google-calendar-status'],
    queryFn: () => apiRequest<GoogleStatusResponse>('/api/google-calendar/status'),
  });

  async function startConnect(includeFreebusy: boolean) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ url: string }>(
        `/api/google-calendar/connect-url?freebusy=${includeFreebusy ? 'true' : 'false'}`
      );
      window.location.href = res.url;
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao iniciar conexão com o Google.',
      });
      setBusy(false);
    }
  }

  async function handleScopeChange(scopeMode: 'ASSIGNED_ONLY' | 'ALL_DISTRICT') {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/google-calendar/settings', {
        method: 'PATCH',
        body: { scopeMode },
      });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['google-calendar-status'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar preferência.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        message: string;
        summary: { created: number; updated: number; deleted: number; pulled: number; status: string };
      }>('/api/google-calendar/sync-now', { method: 'POST' });
      setFeedback({
        type: res.summary.status === 'CONNECTED' ? 'success' : 'danger',
        text: `${res.message} (Criados: ${res.summary.created}, Atualizados: ${res.summary.updated}, Retornados: ${res.summary.pulled})`,
      });
      await queryClient.invalidateQueries({ queryKey: ['google-calendar-status'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao sincronizar agora.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecreate(actionId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/google-calendar/events/${actionId}/recreate`,
        { method: 'POST' }
      );
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['google-calendar-status'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao recriar evento.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/google-calendar/disconnect', {
        method: 'DELETE',
      });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['google-calendar-status'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao desconectar Google Agenda.',
      });
    } finally {
      setBusy(false);
    }
  }

  const data = statusQuery.data;
  const conn = data?.connection;

  return (
    <section className="card stack-md">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="card-title">
            <Calendar size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Google Agenda
          </h2>
          <p className="card-subtitle">
            Sincronização com agenda secundária dedicada <strong>"Planejamento Distrital"</strong>{' '}
            (escopo restrito <code>calendar.app.created</code>). Você pode conectar qualquer conta
            Google, mesmo diferente do seu e-mail de login.
          </p>
        </div>
        {conn && (
          <span
            className={`badge ${
              conn.status === 'CONNECTED' ? 'badge-success' : ''
            }`}
            style={
              conn.status !== 'CONNECTED'
                ? { color: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }
                : undefined
            }
          >
            {conn.status === 'CONNECTED'
              ? 'Conectado'
              : conn.status === 'RECONNECT_REQUIRED'
                ? 'Reconexão necessária'
                : 'Erro na sincronização'}
          </span>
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

      {data && !data.oauthConfigured && (
        <div className="alert alert-info">
          <span>
            Configure <code>GOOGLE_CLIENT_ID</code> e <code>GOOGLE_CLIENT_SECRET</code> no arquivo{' '}
            <code>.env</code> do servidor (conforme o README) para habilitar o OAuth com o Google.
          </span>
        </div>
      )}

      {!conn ? (
        <div className="stack-md">
          <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            Ao conectar, o sistema cria a agenda secundária <strong>"Planejamento Distrital"</strong>{' '}
            e gerencia apenas os eventos dela — sem ler os detalhes dos seus compromissos pessoais.
          </p>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => startConnect(false)}
            >
              <Link2 size={16} />
              <span>Conectar Google Agenda</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="stack-md">
          <div className="session-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div>
              <strong>Conta conectada:</strong> {conn.googleEmail}
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Agenda secundária: <strong>{conn.secondaryCalendarName}</strong> • Última
              sincronização:{' '}
              {conn.lastSyncedAt
                ? formatDateTimeBR(conn.lastSyncedAt, session?.user.timezone)
                : 'Ainda não sincronizada'}
            </div>
            {conn.lastError && (
              <div style={{ fontSize: '0.84rem', color: 'var(--danger)', fontWeight: 600 }}>
                {conn.lastError}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="gcal-scope">Quais eventos enviar para sua agenda?</label>
            <select
              id="gcal-scope"
              className="select"
              value={conn.scopeMode}
              disabled={busy}
              onChange={(e) =>
                void handleScopeChange(e.target.value as 'ASSIGNED_ONLY' | 'ALL_DISTRICT')
              }
            >
              <option value="ASSIGNED_ONLY">Apenas eventos em que participo ou sou responsável</option>
              <option value="ALL_DISTRICT">Todos os eventos do distrito</option>
            </select>
          </div>

          <div className="row-wrap">
            {conn.status === 'RECONNECT_REQUIRED' ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => startConnect(conn.freebusyEnabled)}
              >
                <Link2 size={16} />
                <span>Reconectar Google Agenda</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={handleSyncNow}
              >
                <RefreshCw size={16} />
                <span>{busy ? 'Sincronizando...' : 'Sincronizar agora'}</span>
              </button>
            )}

            {!conn.freebusyEnabled && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => startConnect(true)}
              >
                Autorizar horários ocupados (freebusy)
              </button>
            )}

            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={handleDisconnect}
            >
              <Unlink size={16} />
              <span>Desconectar</span>
            </button>
          </div>

          {data.removedEvents.length > 0 && (
            <div className="stack-md">
              <strong style={{ fontSize: '0.9rem' }}>
                Eventos removidos no Google Agenda ({data.removedEvents.length})
              </strong>
              <p className="field-hint">
                Excluir no Google não apaga a ação no sistema. Você pode recriar o evento na agenda
                a qualquer momento:
              </p>
              {data.removedEvents.map((ev) => (
                <div key={ev.actionId} className="session-item" style={{ padding: '8px 12px' }}>
                  <div>
                    <strong>{ev.title}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Marcada como "removida da agenda" • Data: {formatDateBR(ev.startDate)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void handleRecreate(ev.actionId)}
                  >
                    <RotateCcw size={14} />
                    <span>Recriar na agenda</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
