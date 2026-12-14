import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';

export interface ChurchItem {
  id: string;
  name: string;
  type: 'CHURCH' | 'GROUP';
  city: string;
  address: string | null;
  leaders: string | null;
  memberCount: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ChurchesResponse {
  churches: ChurchItem[];
  summary: {
    totalActive: number;
    totalChurches: number;
    totalGroups: number;
    totalMembers: number;
  };
}

interface ChurchFormState {
  name: string;
  type: 'CHURCH' | 'GROUP';
  city: string;
  address: string;
  leaders: string;
  memberCount: string;
}

const EMPTY_FORM: ChurchFormState = {
  name: '',
  type: 'CHURCH',
  city: '',
  address: '',
  leaders: '',
  memberCount: '0',
};

export function ChurchesPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CHURCH' | 'GROUP'>('ALL');
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChurch, setEditingChurch] = useState<ChurchItem | null>(null);
  const [form, setForm] = useState<ChurchFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deletingTarget, setDeletingTarget] = useState<ChurchItem | null>(null);

  const queryParams = new URLSearchParams();
  if (search.trim()) queryParams.set('search', search.trim());
  if (typeFilter !== 'ALL') queryParams.set('type', typeFilter);
  if (isAdmin && includeDeleted) queryParams.set('includeDeleted', 'true');

  const churchesQuery = useQuery({
    queryKey: ['churches', search.trim(), typeFilter, isAdmin && includeDeleted],
    queryFn: () => apiRequest<ChurchesResponse>(`/api/churches?${queryParams.toString()}`),
  });

  function openCreateModal() {
    setEditingChurch(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(church: ChurchItem) {
    setEditingChurch(church);
    setForm({
      name: church.name,
      type: church.type,
      city: church.city,
      address: church.address || '',
      leaders: church.leaders || '',
      memberCount: String(church.memberCount),
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setFeedback(null);
    setSaving(true);

    try {
      const payload = {
        name: form.name,
        type: form.type,
        city: form.city,
        address: form.address,
        leaders: form.leaders,
        memberCount: Number(form.memberCount || 0),
      };

      if (editingChurch) {
        await apiRequest(`/api/churches/${editingChurch.id}`, {
          method: 'PATCH',
          body: payload,
        });
        setFeedback({ type: 'success', text: `"${form.name}" atualizada com sucesso.` });
      } else {
        await apiRequest('/api/churches', {
          method: 'POST',
          body: payload,
        });
        setFeedback({ type: 'success', text: `"${form.name}" cadastrada no distrito.` });
      }

      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['churches'] });
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Erro ao salvar igreja ou grupo.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!deletingTarget) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/churches/${deletingTarget.id}`, {
        method: 'DELETE',
      });
      setDeletingTarget(null);
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['churches'] });
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
    } catch (err) {
      setDeletingTarget(null);
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar para a lixeira.',
      });
    }
  }

  async function handleRestore(church: ChurchItem) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/churches/${church.id}/restore`, {
        method: 'POST',
      });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['churches'] });
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao restaurar registro.',
      });
    }
  }

  const summary = churchesQuery.data?.summary;
  const churches = churchesQuery.data?.churches ?? [];

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Igrejas e Grupos</h1>
          <p className="page-subtitle">
            Congregações do distrito <strong>{session?.district.name}</strong>.
          </p>
        </div>

        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            <Plus size={18} aria-hidden="true" />
            <span>Nova igreja ou grupo</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          ) : (
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {summary && (
        <section className="stats-grid stats-grid-3" aria-label="Totais do distrito">
          <div className="stat-card">
            <span className="stat-label">Igrejas organizadas</span>
            <span className="stat-value">{summary.totalChurches}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Grupos organizados</span>
            <span className="stat-value">{summary.totalGroups}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Total de membros</span>
            <span className="stat-value">{summary.totalMembers.toLocaleString('pt-BR')}</span>
          </div>
        </section>
      )}

      <section className="card stack-md">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div className="row-wrap" style={{ flex: 1, minWidth: 240 }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
              <Search
                size={17}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                }}
              />
              <input
                type="search"
                className="input"
                style={{ paddingLeft: 38 }}
                placeholder="Buscar por nome, cidade ou líderes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Buscar igrejas ou grupos"
              />
            </div>

            <select
              className="select"
              style={{ width: 'auto', minWidth: 160 }}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'CHURCH' | 'GROUP')}
              aria-label="Filtrar por tipo"
            >
              <option value="ALL">Todos os tipos</option>
              <option value="CHURCH">Somente Igrejas</option>
              <option value="GROUP">Somente Grupos</option>
            </select>
          </div>

          {isAdmin && (
            <label className="checkbox-row" style={{ padding: 0 }}>
              <input
                type="checkbox"
                checked={includeDeleted}
                onChange={(e) => setIncludeDeleted(e.target.checked)}
              />
              <span>Mostrar lixeira (30 dias)</span>
            </label>
          )}
        </div>

        {churchesQuery.isLoading && (
          <div className="loading-screen" style={{ minHeight: 160 }}>
            <div className="spinner" aria-hidden="true" />
            <span>Carregando igrejas e grupos...</span>
          </div>
        )}

        {churchesQuery.isError && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} />
            <span>Não foi possível carregar as igrejas do distrito.</span>
          </div>
        )}

        {!churchesQuery.isLoading && !churchesQuery.isError && churches.length === 0 && (
          <div
            style={{
              textAlign: 'center',
              padding: '32px 16px',
              color: 'var(--text-secondary)',
            }}
            className="stack-md"
          >
            <Building2 size={36} style={{ margin: '0 auto', opacity: 0.6 }} aria-hidden="true" />
            <div>
              <strong style={{ color: 'var(--text)' }}>Nenhuma igreja ou grupo encontrado</strong>
              <p style={{ marginTop: 4, fontSize: '0.9rem' }}>
                {isAdmin
                  ? 'Cadastre as igrejas e grupos do seu distrito para vinculá-los às metas, ações e relatórios.'
                  : 'Ainda não há igrejas ou grupos cadastrados neste distrito.'}
              </p>
            </div>
            {isAdmin && !search && typeFilter === 'ALL' && (
              <div>
                <button type="button" className="btn btn-primary" onClick={openCreateModal}>
                  <Plus size={18} aria-hidden="true" />
                  <span>Cadastrar primeira igreja ou grupo</span>
                </button>
              </div>
            )}
          </div>
        )}

        {churches.length > 0 && (
          <div className="stack-md">
            {churches.map((church) => {
              const inTrash = Boolean(church.deletedAt);
              return (
                <article
                  key={church.id}
                  className="session-item"
                  style={inTrash ? { opacity: 0.72 } : undefined}
                >
                  <div className="stack-md" style={{ gap: 6, flex: 1, minWidth: 220 }}>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <strong style={{ fontSize: '1rem' }}>{church.name}</strong>
                      <span
                        className={`badge ${
                          church.type === 'CHURCH' ? 'badge-primary' : ''
                        }`}
                      >
                        {church.type === 'CHURCH' ? 'Igreja' : 'Grupo'}
                      </span>
                      {inTrash && (
                        <span className="badge" style={{ color: 'var(--danger)' }}>
                          Na lixeira desde {formatDateBR(church.deletedAt, session?.user.timezone)}
                        </span>
                      )}
                    </div>

                    <div
                      className="row-wrap"
                      style={{ gap: 16, fontSize: '0.86rem', color: 'var(--text-secondary)' }}
                    >
                      <span className="row-wrap" style={{ gap: 5 }}>
                        <MapPin size={15} aria-hidden="true" />
                        <span>
                          {church.city}
                          {church.address ? ` — ${church.address}` : ''}
                        </span>
                      </span>
                      <span className="row-wrap" style={{ gap: 5 }}>
                        <Users size={15} aria-hidden="true" />
                        <span>{church.memberCount.toLocaleString('pt-BR')} membros</span>
                      </span>
                    </div>

                    {church.leaders && (
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <strong>Líderes:</strong> {church.leaders}
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="row-wrap" style={{ gap: 8 }}>
                      {inTrash ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleRestore(church)}
                        >
                          <RotateCcw size={15} aria-hidden="true" />
                          <span>Restaurar</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditModal(church)}
                          >
                            <Edit3 size={15} aria-hidden="true" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setDeletingTarget(church)}
                            aria-label={`Enviar ${church.name} para a lixeira`}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                            <span>Excluir</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {modalOpen && isAdmin && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="church-modal-title"
        >
          <form className="modal-card form-stack" onSubmit={handleSave}>
            <h2 id="church-modal-title" className="card-title">
              {editingChurch ? 'Editar igreja ou grupo' : 'Nova igreja ou grupo'}
            </h2>

            {formError && (
              <div className="alert alert-danger" role="alert">
                <AlertCircle size={18} />
                <span>{formError}</span>
              </div>
            )}

            <div className="field">
              <label htmlFor="church-name">Nome</label>
              <input
                id="church-name"
                type="text"
                className="input"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex.: IASD Central"
                required
              />
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="church-type">Tipo</label>
                <select
                  id="church-type"
                  className="select"
                  value={form.type}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, type: e.target.value as 'CHURCH' | 'GROUP' }))
                  }
                >
                  <option value="CHURCH">Igreja</option>
                  <option value="GROUP">Grupo</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="church-members">Total de membros</label>
                <input
                  id="church-members"
                  type="number"
                  min={0}
                  max={50000}
                  className="input"
                  value={form.memberCount}
                  onChange={(e) => setForm((f) => ({ ...f, memberCount: e.target.value }))}
                  required
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="church-city">Cidade</label>
              <input
                id="church-city"
                type="text"
                className="input"
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                placeholder="Ex.: Campo Grande"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="church-address">Endereço (opcional)</label>
              <input
                id="church-address"
                type="text"
                className="input"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Rua, número e bairro"
              />
            </div>

            <div className="field">
              <label htmlFor="church-leaders">Líderes / Anciãos (opcional)</label>
              <input
                id="church-leaders"
                type="text"
                className="input"
                value={form.leaders}
                onChange={(e) => setForm((f) => ({ ...f, leaders: e.target.value }))}
                placeholder="Ex.: João (1º Ancião), Maria (Diretora)"
              />
            </div>

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Salvando...' : editingChurch ? 'Salvar alterações' : 'Cadastrar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingTarget && isAdmin && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="church-delete-title"
        >
          <div className="modal-card stack-md">
            <h2 id="church-delete-title" className="card-title">
              Enviar para a lixeira?
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              <strong>{deletingTarget.name}</strong> será movida para a lixeira e poderá ser
              restaurada em até 30 dias.
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeletingTarget(null)}
              >
                Cancelar
              </button>
              <button type="button" className="btn btn-danger" onClick={handleDeleteConfirmed}>
                Enviar para lixeira
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
