import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, MessageSquare } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ConversationBox } from '../components/ConversationBox';
import { apiRequest } from '../lib/api';

interface InboxConversation {
  id: string;
  targetType: 'ACTION' | 'INDICATOR_YEAR';
  title: string;
  subtitle: string;
  linkUrl: string;
  unreadCount: number;
  participants: Array<{ userId: string; name: string }>;
  lastMessage: {
    body: string;
    senderName: string;
    isSystemNotice: boolean;
    createdAt: string;
  } | null;
}

export function MessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('conversa') || '';
  const [selectedId, setSelectedId] = useState(initialId);

  const inboxQuery = useQuery({
    queryKey: ['messages-inbox'],
    queryFn: () =>
      apiRequest<{ totalUnread: number; conversations: InboxConversation[] }>(
        '/api/messages/conversations'
      ),
    refetchInterval: 30_000,
  });

  const conversations = inboxQuery.data?.conversations ?? [];

  useEffect(() => {
    if (!selectedId && conversations.length > 0) {
      setSelectedId(conversations[0].id);
    }
  }, [conversations, selectedId]);

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Mensagens Internas</h1>
          <p className="page-subtitle">
            Conversas privadas vinculadas aos itens e ações em que você participa. E-mails e push
            nunca exibem o conteúdo privado.
          </p>
        </div>
      </div>

      {inboxQuery.isLoading ? (
        <div className="loading-screen">
          <div className="spinner" aria-hidden="true" />
          <span>Carregando suas conversas...</span>
        </div>
      ) : conversations.length === 0 ? (
        <section className="card stack-md" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <MessageSquare size={36} style={{ margin: '0 auto', opacity: 0.6 }} />
          <div>
            <strong>Nenhuma conversa ativa</strong>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: 4 }}>
              Abra qualquer item ou ação em que você esteja marcado para iniciar uma conversa
              privada com a equipe.
            </p>
          </div>
        </section>
      ) : (
        <div className="charts-grid" style={{ alignItems: 'start' }}>
          <section className="card stack-md">
            <h2 className="card-title">Suas conversas ({conversations.length})</h2>
            <div className="stack-md" style={{ gap: 8 }}>
              {conversations.map((c) => {
                const active = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="session-item"
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      cursor: 'pointer',
                      borderColor: active ? 'var(--primary)' : undefined,
                      backgroundColor: active ? 'var(--info-bg)' : undefined,
                    }}
                    onClick={() => {
                      setSelectedId(c.id);
                      setSearchParams({ conversa: c.id });
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: '0.92rem' }}>{c.title}</strong>
                        {c.unreadCount > 0 && (
                          <span className="badge badge-primary">{c.unreadCount} nova(s)</span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {c.subtitle}
                      </div>
                      {c.lastMessage && (
                        <div
                          style={{
                            fontSize: '0.82rem',
                            color: 'var(--text-secondary)',
                            marginTop: 4,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {c.lastMessage.senderName}: {c.lastMessage.body}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <div>
            {selectedId ? (
              <ConversationBox conversationId={selectedId} />
            ) : (
              <section className="card">
                <div className="row-wrap" style={{ gap: 8, color: 'var(--text-secondary)' }}>
                  <Lock size={16} />
                  <span>Selecione uma conversa ao lado para ler e responder.</span>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
