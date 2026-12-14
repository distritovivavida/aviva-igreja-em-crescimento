import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Check, Clock, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTimeBR } from '../lib/format';

interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  linkUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const notifQuery = useQuery({
    queryKey: ['user-notifications'],
    queryFn: () =>
      apiRequest<{ unreadCount: number; notifications: NotificationItem[] }>(
        '/api/reminders/notifications'
      ),
    enabled: Boolean(session),
    refetchInterval: 60_000,
  });

  const unread = notifQuery.data?.unreadCount ?? 0;
  const list = notifQuery.data?.notifications ?? [];

  async function markAllRead() {
    await apiRequest('/api/reminders/notifications/read-all', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['user-notifications'] });
  }

  async function updateOne(id: string, body: { read?: boolean; snoozeMinutes?: number; muted?: boolean }) {
    await apiRequest(`/api/reminders/notifications/${id}`, { method: 'PATCH', body });
    await queryClient.invalidateQueries({ queryKey: ['user-notifications'] });
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        style={{ position: 'relative' }}
        onClick={() => setOpen(true)}
        aria-label={`Notificações (${unread} não lidas)`}
      >
        <Bell size={18} />
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: 4,
              right: 4,
              minWidth: 18,
              height: 18,
              padding: '0 4px',
              borderRadius: 999,
              backgroundColor: 'var(--danger)',
              color: '#FFFFFF',
              fontSize: '0.7rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Central de avisos"
          onClick={() => setOpen(false)}
        >
          <div className="modal-card stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <h2 className="card-title">Avisos e Lembretes ({unread} não lidos)</h2>
              <div className="row-wrap" style={{ gap: 6 }}>
                {unread > 0 && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={markAllRead}>
                    <Check size={14} /> Marcar lidos
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar avisos"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {list.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                Nenhum aviso pendente no momento.
              </p>
            ) : (
              <div className="stack-md" style={{ maxHeight: 420, overflowY: 'auto' }}>
                {list.map((n) => (
                  <div
                    key={n.id}
                    className="session-item"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      borderLeft: n.readAt ? undefined : '3px solid var(--primary)',
                    }}
                  >
                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '0.9rem' }}>{n.title}</strong>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {formatDateTimeBR(n.createdAt, session?.user.timezone)}
                      </span>
                    </div>
                    <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{n.body}</p>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      {n.linkUrl && (
                        <Link
                          to={n.linkUrl}
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            void updateOne(n.id, { read: true });
                            setOpen(false);
                          }}
                        >
                          Abrir
                        </Link>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void updateOne(n.id, { snoozeMinutes: 60 })}
                        title="Adiar por 1 hora"
                      >
                        <Clock size={14} /> Adiar 1h
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void updateOne(n.id, { muted: true })}
                        title="Silenciar este aviso"
                      >
                        <BellOff size={14} /> Silenciar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
