import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string;
  actorEmail: string | null;
  beforeData: unknown;
  afterData: unknown;
  createdAt: string;
}

const ENTITY_OPTIONS = [
  { value: '', label: 'Todas as entidades' },
  { value: 'Action', label: 'Ações' },
  { value: 'Goal', label: 'Metas' },
  { value: 'GoalEntry', label: 'Lançamentos' },
  { value: 'Church', label: 'Igrejas' },
  { value: 'ConstructionProject', label: 'Obras' },
  { value: 'Membership', label: 'Usuários e Perfis' },
  { value: 'District', label: 'Distrito' },
  { value: 'CalendarConnection', label: 'Google Agenda' },
  { value: 'Conversation', label: 'Conversas' },
];

export function AuditHistoryPage() {
  const [entityType, setEntityType] = useState('');

  const logsQuery = useQuery({
    queryKey: ['audit-logs', entityType],
    queryFn: () =>
      apiRequest<{ logs: AuditLogEntry[] }>(
        `/api/audit-logs${entityType ? `?entityType=${encodeURIComponent(entityType)}` : ''}`
      ),
  });

  const logs = logsQuery.data?.logs ?? [];

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Histórico de Alterações</h1>
          <p className="page-subtitle">
            Registro auditável de quem alterou, quando e quais dados foram modificados neste
            distrito.
          </p>
        </div>

        <select
          className="select"
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          aria-label="Filtrar histórico por tipo"
          style={{ width: 'auto', minWidth: 210 }}
        >
          {ENTITY_OPTIONS.map((opt) => (
            <option key={opt.value || 'all'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <section className="card">
        {logsQuery.isLoading ? (
          <div className="loading-screen">
            <div className="spinner" aria-hidden="true" />
            <span>Carregando histórico...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="stack-md" style={{ alignItems: 'center', padding: 28, textAlign: 'center' }}>
            <History size={28} color="var(--text-secondary)" />
            <p style={{ color: 'var(--text-secondary)' }}>
              Nenhum registro de alteração encontrado para este filtro.
            </p>
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data / Hora</th>
                  <th>Usuário</th>
                  <th>Evento</th>
                  <th>Entidade</th>
                  <th>Detalhes (Antes / Depois)</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                      {new Date(log.createdAt).toLocaleString('pt-BR')}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{log.actorName}</div>
                      {log.actorEmail && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                          {log.actorEmail}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-neutral">{log.action}</span>
                    </td>
                    <td style={{ fontSize: '0.86rem' }}>{log.entityType}</td>
                    <td style={{ fontSize: '0.78rem', maxWidth: 340 }}>
                      {log.beforeData || log.afterData ? (
                        <details>
                          <summary style={{ cursor: 'pointer', color: 'var(--brand-primary)' }}>
                            Ver dados registrados
                          </summary>
                          <pre
                            style={{
                              marginTop: 6,
                              padding: 8,
                              borderRadius: 6,
                              background: 'var(--bg-subtle)',
                              overflowX: 'auto',
                              fontSize: '0.72rem',
                            }}
                          >
                            {JSON.stringify(
                              {
                                ...(log.beforeData ? { antes: log.beforeData } : {}),
                                ...(log.afterData ? { depois: log.afterData } : {}),
                              },
                              null,
                              2
                            )}
                          </pre>
                        </details>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
