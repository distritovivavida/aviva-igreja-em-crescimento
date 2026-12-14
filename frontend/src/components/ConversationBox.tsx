import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Edit3,
  Lock,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTimeBR } from '../lib/format';

export interface MessageItem {
  id: string;
  body: string;
  senderId: string | null;
  senderName: string;
  isSystemNotice: boolean;
  mentionedIds: string[];
  editedAt: string | null;
  createdAt: string;
  attachments: Array<{
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    downloadUrl: string;
  }>;
}

interface ConversationResponse {
  conversation: {
    id: string;
    title: string;
    subtitle: string;
    linkUrl: string;
    participants: Array<{
      userId: string;
      name: string;
      joinedByAdmin: boolean;
    }>;
  };
  messages: MessageItem[];
}

interface ConversationBoxProps {
  conversationId?: string;
  targetType?: 'ACTION' | 'INDICATOR_YEAR';
  targetId?: string;
  titleOverride?: string;
}

export function ConversationBox({
  conversationId,
  targetType,
  targetId,
  titleOverride,
}: ConversationBoxProps) {
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const [body, setBody] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [joining, setJoining] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const endpoint = conversationId
    ? `/api/messages/conversations/${conversationId}/messages`
    : `/api/messages/target/${targetType}/${targetId}`;

  const convQuery = useQuery({
    queryKey: ['conversation-view', endpoint],
    queryFn: () => apiRequest<ConversationResponse>(endpoint),
    enabled: Boolean(conversationId || (targetType && targetId)),
    retry: false,
  });

  const activeConvId = convQuery.data?.conversation.id;

  // Real-time SSE subscription while participant is viewing the conversation
  useEffect(() => {
    if (!activeConvId || typeof EventSource === 'undefined') return;

    const es = new EventSource(`/api/messages/conversations/${activeConvId}/stream`, {
      withCredentials: true,
    });

    const onUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: ['conversation-view', endpoint] });
      void queryClient.invalidateQueries({ queryKey: ['messages-inbox'] });
    };

    es.addEventListener('message', onUpdate);
    es.addEventListener('message_edited', onUpdate);
    es.addEventListener('message_deleted', onUpdate);
    es.addEventListener('revoked', () => {
      es.close();
      onUpdate();
    });

    return () => {
      es.close();
    };
  }, [activeConvId, endpoint, queryClient]);

  async function handleAdminJoin() {
    if (!targetType || !targetId) return;
    setJoining(true);
    setError('');
    try {
      await apiRequest(`/api/messages/target/${targetType}/${targetId}/join`, {
        method: 'POST',
      });
      await queryClient.invalidateQueries({ queryKey: ['conversation-view', endpoint] });
      await queryClient.invalidateQueries({ queryKey: ['messages-inbox'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao entrar na conversa.');
    } finally {
      setJoining(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConvId || !body.trim()) return;
    setSending(true);
    setError('');
    try {
      if (selectedFile) {
        const fd = new FormData();
        fd.append('body', body.trim());
        fd.append('mentionedIds', JSON.stringify(mentionedIds));
        fd.append('file', selectedFile);
        await apiRequest(`/api/messages/conversations/${activeConvId}/messages`, {
          method: 'POST',
          body: fd,
          isFormData: true,
        });
      } else {
        await apiRequest(`/api/messages/conversations/${activeConvId}/messages`, {
          method: 'POST',
          body: { body: body.trim(), mentionedIds },
        });
      }
      setBody('');
      setSelectedFile(null);
      setMentionedIds([]);
      if (fileRef.current) fileRef.current.value = '';
      await queryClient.invalidateQueries({ queryKey: ['conversation-view', endpoint] });
      await queryClient.invalidateQueries({ queryKey: ['messages-inbox'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  }

  async function handleSaveEdit(msgId: string) {
    if (!editingText.trim()) return;
    try {
      await apiRequest(`/api/messages/${msgId}`, {
        method: 'PATCH',
        body: { body: editingText.trim() },
      });
      setEditingMsgId(null);
      await queryClient.invalidateQueries({ queryKey: ['conversation-view', endpoint] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao editar mensagem.');
    }
  }

  async function handleDeleteMsg(msgId: string) {
    try {
      await apiRequest(`/api/messages/${msgId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['conversation-view', endpoint] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir mensagem.');
    }
  }

  if (convQuery.isLoading) {
    return (
      <div className="card">
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Carregando conversa...
        </span>
      </div>
    );
  }

  // Non-participant handling (strict privacy!)
  if (convQuery.isError) {
    const apiErr = convQuery.error instanceof ApiError ? convQuery.error : null;
    const isAdmin =
      session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

    if (apiErr?.status === 403 && apiErr.code === 'NOT_A_PARTICIPANT') {
      return (
        <section className="card stack-md">
          <div className="row-wrap" style={{ gap: 10 }}>
            <Lock size={18} color="var(--text-secondary)" aria-hidden="true" />
            <div>
              <h3 className="card-title" style={{ fontSize: '1rem' }}>
                {titleOverride || 'Conversa privada'}
              </h3>
              <p className="card-subtitle">
                Apenas quem criou este registro e os usuários marcados podem ler e enviar
                mensagens.
              </p>
            </div>
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {isAdmin && targetType && targetId && (
            <div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={joining}
                onClick={handleAdminJoin}
              >
                <UserPlus size={15} />
                <span>
                  {joining
                    ? 'Entrando...'
                    : 'Entrar nesta conversa (registra aviso visível aos participantes)'}
                </span>
              </button>
            </div>
          )}
        </section>
      );
    }

    return (
      <div className="alert alert-danger" role="alert">
        <AlertCircle size={16} />
        <span>{apiErr?.message || 'Não foi possível carregar a conversa.'}</span>
      </div>
    );
  }

  const data = convQuery.data;
  if (!data) return null;

  const otherParticipants = data.conversation.participants.filter(
    (p) => p.userId !== session?.user.id
  );

  return (
    <section className="card stack-md">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <h3 className="card-title" style={{ fontSize: '1rem' }}>
            <MessageSquare size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {titleOverride || data.conversation.title}
          </h3>
          <p className="card-subtitle">
            Participantes: {data.conversation.participants.map((p) => p.name).join(', ')}
          </p>
        </div>
        <span className="badge">
          <Lock size={12} /> Privada aos participantes
        </span>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      <div
        className="stack-md"
        style={{ maxHeight: 360, overflowY: 'auto', padding: '4px 2px', gap: 10 }}
      >
        {data.messages.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            Nenhuma mensagem ainda. Inicie a conversa com os participantes marcados.
          </p>
        ) : (
          data.messages.map((m) => {
            const isMine = m.senderId === session?.user.id;
            if (m.isSystemNotice) {
              return (
                <div
                  key={m.id}
                  className="alert alert-info"
                  style={{ padding: '8px 12px', fontSize: '0.83rem' }}
                >
                  <span>
                    {m.body} • {formatDateTimeBR(m.createdAt, session?.user.timezone)}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={m.id}
                className="session-item"
                style={{
                  flexDirection: 'column',
                  alignItems: 'stretch',
                  borderLeft: isMine ? '3px solid var(--primary)' : '3px solid var(--border-strong)',
                }}
              >
                <div className="row-wrap" style={{ justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <strong>{m.senderName}</strong>
                  <div className="row-wrap" style={{ gap: 6, color: 'var(--text-secondary)' }}>
                    <span>
                      {formatDateTimeBR(m.createdAt, session?.user.timezone)}
                      {m.editedAt ? ' (editada)' : ''}
                    </span>
                    {isMine && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: 28, padding: '2px 6px' }}
                          onClick={() => {
                            setEditingMsgId(m.id);
                            setEditingText(m.body);
                          }}
                          aria-label="Editar mensagem"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: 28, padding: '2px 6px' }}
                          onClick={() => handleDeleteMsg(m.id)}
                          aria-label="Excluir mensagem"
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {editingMsgId === m.id ? (
                  <div className="row-wrap">
                    <input
                      type="text"
                      className="input"
                      style={{ flex: 1 }}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSaveEdit(m.id)}
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingMsgId(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <p style={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>{m.body}</p>
                )}

                {m.attachments.length > 0 && (
                  <div className="row-wrap" style={{ gap: 8 }}>
                    {m.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="badge"
                      >
                        <Paperclip size={12} />
                        <span>{att.originalName}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <form className="form-stack" style={{ gap: 10 }} onSubmit={handleSend}>
        {otherParticipants.length > 0 && (
          <div className="row-wrap" style={{ gap: 6, fontSize: '0.8rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Mencionar participante:</span>
            {otherParticipants.map((p) => {
              const selected = mentionedIds.includes(p.userId);
              return (
                <button
                  key={p.userId}
                  type="button"
                  className={`chip-toggle ${selected ? 'selected' : ''}`}
                  style={{ minHeight: 30, padding: '2px 10px', fontSize: '0.78rem' }}
                  onClick={() =>
                    setMentionedIds((prev) =>
                      prev.includes(p.userId)
                        ? prev.filter((id) => id !== p.userId)
                        : [...prev, p.userId]
                    )
                  }
                >
                  @{p.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="row-wrap">
          <input
            type="text"
            className="input"
            style={{ flex: 1 }}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Escreva sua mensagem para os participantes..."
            aria-label="Mensagem"
            required
          />
          <input
            ref={fileRef}
            type="file"
            className="sr-only"
            onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fileRef.current?.click()}
            title="Anexar arquivo (até 10 MB)"
          >
            <Paperclip size={16} />
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={sending}>
            <Send size={15} />
            <span>{sending ? '...' : 'Enviar'}</span>
          </button>
        </div>
        {selectedFile && (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Anexo selecionado: <strong>{selectedFile.name}</strong>
          </div>
        )}
      </form>
    </section>
  );
}
