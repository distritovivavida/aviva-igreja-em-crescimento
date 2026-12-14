import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Mail,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR, formatRoleLabel, getInitials } from '../lib/format';

type UsersTab = 'equipe' | 'configuracoes' | 'passagem';

interface DistrictMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER';
  active: boolean;
  anonymized: boolean;
  arrivalDate: string | null;
  deactivatedAt: string | null;
  createdAt: string;
}

interface PendingInvitation {
  id: string;
  email: string;
  name: string | null;
  role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER';
  isDistrictTransfer: boolean;
  keepPreviousAsViewer: boolean;
  invitedByName: string;
  expired: boolean;
  expiresAt: string;
  createdAt: string;
}

interface DistrictUsersResponse {
  members: DistrictMember[];
  invitations: PendingInvitation[];
}

export function UsersPage() {
  const { session, config, setSessionData, refreshSession } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const isPrimaryAdmin = session?.membership.role === 'PRIMARY_ADMIN';

  const [activeTab, setActiveTab] = useState<UsersTab>('equipe');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );
  const [latestInviteLink, setLatestInviteLink] = useState<{
    email: string;
    url: string;
  } | null>(null);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'VIEWER' | 'ADMIN'>('VIEWER');
  const [sendingInvite, setSendingInvite] = useState(false);

  // Deactivate confirmation
  const [deactivateTarget, setDeactivateTarget] = useState<DistrictMember | null>(null);

  // District settings state
  const [systemName, setSystemName] = useState(session?.district.systemName || config.appName);
  const [initialYear, setInitialYear] = useState(String(session?.district.initialYear || 2027));
  const [savingSettings, setSavingSettings] = useState(false);

  // Transfer state (PRIMARY_ADMIN only)
  const [transferMode, setTransferMode] = useState<'invite_email' | 'existing_member'>(
    'invite_email'
  );
  const [targetMembershipId, setTargetMembershipId] = useState('');
  const [newPastorEmail, setNewPastorEmail] = useState('');
  const [newPastorName, setNewPastorName] = useState('');
  const [transferArrivalDate, setTransferArrivalDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [keepPreviousAsViewer, setKeepPreviousAsViewer] = useState(false);
  const [transferPassword, setTransferPassword] = useState('');
  const [transferring, setTransferring] = useState(false);

  useEffect(() => {
    if (!session) return;
    setSystemName(session.district.systemName);
    setInitialYear(String(session.district.initialYear));
  }, [session]);

  const usersQuery = useQuery({
    queryKey: ['district-users'],
    queryFn: () => apiRequest<DistrictUsersResponse>('/api/district/users'),
  });

  if (!session) return null;

  const members = usersQuery.data?.members ?? [];
  const invitations = usersQuery.data?.invitations ?? [];
  const activeMembers = members.filter((m) => m.active);
  const inactiveMembers = members.filter((m) => !m.active);
  const eligibleTransferMembers = activeMembers.filter((m) => m.role !== 'PRIMARY_ADMIN');

  async function handleSendInvite(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setLatestInviteLink(null);
    setSendingInvite(true);
    try {
      const res = await apiRequest<{
        message: string;
        invitation: { email: string; inviteUrl: string };
      }>('/api/district/invitations', {
        method: 'POST',
        body: {
          email: inviteEmail,
          name: inviteName,
          role: isPrimaryAdmin ? inviteRole : 'VIEWER',
        },
      });
      setInviteEmail('');
      setInviteName('');
      setInviteRole('VIEWER');
      setLatestInviteLink({ email: res.invitation.email, url: res.invitation.inviteUrl });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar convite.',
      });
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleResendInvite(inv: PendingInvitation) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string; inviteUrl: string }>(
        `/api/district/invitations/${inv.id}/resend`,
        { method: 'POST' }
      );
      setLatestInviteLink({ email: inv.email, url: res.inviteUrl });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao reenviar convite.',
      });
    }
  }

  async function handleRevokeInvite(inv: PendingInvitation) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/district/invitations/${inv.id}`, {
        method: 'DELETE',
      });
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao cancelar convite.',
      });
    }
  }

  async function handleRoleChange(member: DistrictMember, nextRole: 'ADMIN' | 'VIEWER') {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/district/users/${member.membershipId}/role`,
        { method: 'PATCH', body: { role: nextRole } }
      );
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao alterar perfil.',
      });
    }
  }

  async function handleConfirmDeactivate() {
    if (!deactivateTarget) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/district/users/${deactivateTarget.membershipId}/deactivate`,
        { method: 'POST' }
      );
      setDeactivateTarget(null);
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
    } catch (err) {
      setDeactivateTarget(null);
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao desativar usuário.',
      });
    }
  }

  async function handleReactivate(member: DistrictMember) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/district/users/${member.membershipId}/reactivate`,
        { method: 'POST' }
      );
      setFeedback({ type: 'success', text: res.message });
      await queryClient.invalidateQueries({ queryKey: ['district-users'] });
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao reativar usuário.',
      });
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/district', {
        method: 'PATCH',
        body: {
          systemName,
          initialYear: Number(initialYear),
        },
      });
      await refreshSession();
      await queryClient.invalidateQueries({ queryKey: ['district-overview'] });
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setLatestInviteLink(null);
    setTransferring(true);
    try {
      const body =
        transferMode === 'existing_member'
          ? {
              mode: 'existing_member',
              targetMembershipId,
              arrivalDate: transferArrivalDate || undefined,
              keepPreviousAsViewer,
              currentPassword: transferPassword,
            }
          : {
              mode: 'invite_email',
              newPastorEmail,
              newPastorName,
              arrivalDate: transferArrivalDate || undefined,
              keepPreviousAsViewer,
              currentPassword: transferPassword,
            };

      const res = await apiRequest<{
        mode: string;
        accessRevoked: boolean;
        message: string;
        invitation?: { email: string; inviteUrl: string };
      }>('/api/district/transfer', { method: 'POST', body });

      setTransferPassword('');

      if (res.accessRevoked) {
        setSessionData(null);
        queryClient.clear();
        navigate('/entrar', { replace: true, state: { message: res.message } });
        return;
      }

      if (res.invitation) {
        setLatestInviteLink({ email: res.invitation.email, url: res.invitation.inviteUrl });
        setNewPastorEmail('');
        setNewPastorName('');
        await queryClient.invalidateQueries({ queryKey: ['district-users'] });
      } else {
        await refreshSession();
        navigate('/', { replace: true });
      }

      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao realizar passagem de distrito.',
      });
    } finally {
      setTransferring(false);
    }
  }

  async function copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ type: 'success', text: 'Link copiado para a área de transferência.' });
    } catch {
      setFeedback({ type: 'danger', text: 'Não foi possível copiar automaticamente. Copie manualmente o link.' });
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Usuários e Distrito</h1>
          <p className="page-subtitle">
            Convites, permissões, configurações e gestão do distrito{' '}
            <strong>{session.district.name}</strong>.
          </p>
        </div>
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

      {latestInviteLink && (
        <div className="alert alert-info">
          <div className="stack-md" style={{ gap: 8, width: '100%' }}>
            <strong>Link de convite gerado para {latestInviteLink.email} (válido por 7 dias):</strong>
            <code
              style={{
                display: 'block',
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                wordBreak: 'break-all',
                fontSize: '0.82rem',
              }}
            >
              {latestInviteLink.url}
            </code>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyToClipboard(latestInviteLink.url)}
              >
                <Copy size={15} aria-hidden="true" />
                <span>Copiar link</span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Olá! Segue seu convite para acessar o sistema ${session.district.systemName} do distrito ${session.district.name}: ${latestInviteLink.url}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                Compartilhar no WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      <div className="tabs-bar" role="tablist" aria-label="Gestão de usuários e distrito">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'equipe'}
          className={`tab-btn ${activeTab === 'equipe' ? 'active' : ''}`}
          onClick={() => setActiveTab('equipe')}
        >
          <Users size={17} aria-hidden="true" />
          <span>Equipe e Convites</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'configuracoes'}
          className={`tab-btn ${activeTab === 'configuracoes' ? 'active' : ''}`}
          onClick={() => setActiveTab('configuracoes')}
        >
          <Settings size={17} aria-hidden="true" />
          <span>Configurações do Distrito</span>
        </button>

        {isPrimaryAdmin && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'passagem'}
            className={`tab-btn ${activeTab === 'passagem' ? 'active' : ''}`}
            onClick={() => setActiveTab('passagem')}
          >
            <ArrowRightLeft size={17} aria-hidden="true" />
            <span>Passagem de Distrito</span>
          </button>
        )}
      </div>

      {activeTab === 'equipe' && (
        <div className="stack-lg">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Convidar novo usuário</h2>
                <p className="card-subtitle">
                  Convidados podem usar qualquer e-mail. O convite expira em 7 dias.
                </p>
              </div>
            </div>

            <form className="form-stack" onSubmit={handleSendInvite}>
              <div className="form-grid form-grid-2">
                <div className="field">
                  <label htmlFor="inv-email">E-mail do convidado</label>
                  <input
                    id="inv-email"
                    type="email"
                    className="input"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="lider@email.com"
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="inv-name">Nome (opcional)</label>
                  <input
                    id="inv-name"
                    type="text"
                    className="input"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Nome do líder ou auxiliar"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="inv-role">Perfil no distrito</label>
                <select
                  id="inv-role"
                  className="select"
                  value={isPrimaryAdmin ? inviteRole : 'VIEWER'}
                  onChange={(e) => setInviteRole(e.target.value as 'VIEWER' | 'ADMIN')}
                  disabled={!isPrimaryAdmin}
                >
                  <option value="VIEWER">Visualizador (somente leitura + mensagens onde participa)</option>
                  {isPrimaryAdmin && (
                    <option value="ADMIN">Administrador (planejar, editar e convidar visualizadores)</option>
                  )}
                </select>
                {!isPrimaryAdmin && (
                  <span className="field-hint">
                    Somente o pastor (administrador principal) pode definir administradores.
                  </span>
                )}
              </div>

              <div>
                <button type="submit" className="btn btn-primary" disabled={sendingInvite}>
                  <UserPlus size={17} aria-hidden="true" />
                  <span>{sendingInvite ? 'Enviando convite...' : 'Enviar convite'}</span>
                </button>
              </div>
            </form>
          </section>

          <section className="card stack-md">
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="card-title">Usuários ativos ({activeMembers.length})</h2>
                <p className="card-subtitle">
                  Desativar um usuário corta o acesso imediatamente e preserva todo o histórico.
                </p>
              </div>
            </div>

            {usersQuery.isLoading ? (
              <div className="loading-screen" style={{ minHeight: 120 }}>
                <div className="spinner" aria-hidden="true" />
                <span>Carregando usuários...</span>
              </div>
            ) : (
              <div className="stack-md">
                {activeMembers.map((m) => {
                  const canDeactivate =
                    m.role !== 'PRIMARY_ADMIN' &&
                    (isPrimaryAdmin || m.role === 'VIEWER');

                  return (
                    <div key={m.membershipId} className="session-item">
                      <div className="row-wrap" style={{ gap: 12, flex: 1, minWidth: 220 }}>
                        <div className="avatar" aria-hidden="true">
                          {m.avatarUrl ? <img src={m.avatarUrl} alt="" /> : getInitials(m.name)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="row-wrap" style={{ gap: 8 }}>
                            <strong>{m.name}</strong>
                            <span
                              className={`badge ${
                                m.role === 'PRIMARY_ADMIN' ? 'badge-primary' : ''
                              }`}
                            >
                              {formatRoleLabel(m.role)}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                            {m.email}
                            {m.phone ? ` • ${m.phone}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="row-wrap" style={{ gap: 8 }}>
                        {isPrimaryAdmin && m.role !== 'PRIMARY_ADMIN' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              handleRoleChange(m, m.role === 'ADMIN' ? 'VIEWER' : 'ADMIN')
                            }
                          >
                            <ShieldCheck size={15} aria-hidden="true" />
                            <span>
                              {m.role === 'ADMIN' ? 'Tornar Visualizador' : 'Tornar Administrador'}
                            </span>
                          </button>
                        )}

                        {canDeactivate && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setDeactivateTarget(m)}
                          >
                            <UserX size={15} aria-hidden="true" />
                            <span>Desativar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {invitations.length > 0 && (
            <section className="card stack-md">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Convites pendentes ({invitations.length})</h2>
              </div>

              <div className="stack-md">
                {invitations.map((inv) => {
                  const canManage = isPrimaryAdmin || (inv.role === 'VIEWER' && !inv.isDistrictTransfer);
                  return (
                    <div key={inv.id} className="session-item">
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <Mail size={16} color="var(--primary)" aria-hidden="true" />
                          <strong>{inv.email}</strong>
                          <span className="badge">{formatRoleLabel(inv.role)}</span>
                          {inv.isDistrictTransfer && (
                            <span className="badge badge-primary">Passagem de distrito</span>
                          )}
                          {inv.expired && (
                            <span className="badge" style={{ color: 'var(--danger)' }}>
                              Expirado
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: '0.82rem',
                            color: 'var(--text-secondary)',
                            marginTop: 4,
                          }}
                        >
                          Convidado por {inv.invitedByName} • Expira em{' '}
                          {formatDateBR(inv.expiresAt, session.user.timezone)}
                        </div>
                      </div>

                      {canManage && (
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleResendInvite(inv)}
                          >
                            <RefreshCw size={14} aria-hidden="true" />
                            <span>Reenviar</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleRevokeInvite(inv)}
                          >
                            <XCircle size={14} aria-hidden="true" />
                            <span>Cancelar</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {inactiveMembers.length > 0 && (
            <section className="card stack-md">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Usuários desativados ({inactiveMembers.length})</h2>
              </div>
              <div className="stack-md">
                {inactiveMembers.map((m) => (
                  <div key={m.membershipId} className="session-item" style={{ opacity: 0.78 }}>
                    <div>
                      <strong>{m.name}</strong>
                      <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                        {m.anonymized ? 'Conta anonimizada (LGPD)' : m.email} • Desativado em{' '}
                        {formatDateBR(m.deactivatedAt, session.user.timezone)}
                      </div>
                    </div>
                    {!m.anonymized && (isPrimaryAdmin || m.role === 'VIEWER') && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleReactivate(m)}
                      >
                        <UserCheck size={15} aria-hidden="true" />
                        <span>Reativar</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === 'configuracoes' && (
        <form className="card form-stack" onSubmit={handleSaveSettings}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Configurações do distrito</h2>
              <p className="card-subtitle">
                Personalize o nome exibido do sistema e o ano inicial do ciclo de 4 anos.
              </p>
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="cfg-sysname">Nome do sistema</label>
              <input
                id="cfg-sysname"
                type="text"
                className="input"
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="cfg-year">Ano inicial do ciclo (Ano 1)</label>
              <input
                id="cfg-year"
                type="number"
                min={2020}
                max={2100}
                className="input"
                value={initialYear}
                onChange={(e) => setInitialYear(e.target.value)}
                required
              />
              <span className="field-hint">
                Ciclo configurado: {Number(initialYear) || 2027} a{' '}
                {(Number(initialYear) || 2027) + 3} (4 anos).
              </span>
            </div>
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={savingSettings}>
              {savingSettings ? 'Salvando...' : 'Salvar configurações'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'passagem' && isPrimaryAdmin && (
        <form className="card form-stack" onSubmit={handleTransfer}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Passagem de distrito</h2>
              <p className="card-subtitle">
                Transfira o papel de pastor (Administrador principal) para o novo pastor. Todo o
                histórico do distrito é preservado e entregue ao sucessor.
              </p>
            </div>
          </div>

          <div className="alert alert-warning">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Ao concluir a passagem, o novo pastor assume como Administrador principal. Você
              perderá o acesso ao distrito, salvo se marcar a opção de permanecer como Visualizador.
            </span>
          </div>

          <div className="field">
            <label htmlFor="transfer-mode">Forma de transferência</label>
            <select
              id="transfer-mode"
              className="select"
              value={transferMode}
              onChange={(e) =>
                setTransferMode(e.target.value as 'invite_email' | 'existing_member')
              }
            >
              <option value="invite_email">
                Enviar convite de passagem para e-mail corporativo do novo pastor
              </option>
              <option value="existing_member">
                Transferir imediatamente para um usuário já cadastrado no distrito
              </option>
            </select>
          </div>

          {transferMode === 'invite_email' ? (
            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="transfer-name">Nome do novo pastor</label>
                <input
                  id="transfer-name"
                  type="text"
                  className="input"
                  value={newPastorName}
                  onChange={(e) => setNewPastorName(e.target.value)}
                  placeholder="Pr. Nome Completo"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="transfer-email">E-mail corporativo do novo pastor</label>
                <input
                  id="transfer-email"
                  type="email"
                  className="input"
                  value={newPastorEmail}
                  onChange={(e) => setNewPastorEmail(e.target.value)}
                  placeholder={`pastor@${config.allowedEmailDomains[0] || 'adventistas.org'}`}
                  required
                />
              </div>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="transfer-member">Selecionar usuário do distrito</label>
              <select
                id="transfer-member"
                className="select"
                value={targetMembershipId}
                onChange={(e) => setTargetMembershipId(e.target.value)}
                required
              >
                <option value="">Selecione um usuário ativo...</option>
                {eligibleTransferMembers.map((m) => (
                  <option key={m.membershipId} value={m.membershipId}>
                    {m.name} ({m.email}) — {formatRoleLabel(m.role)}
                  </option>
                ))}
              </select>
              {eligibleTransferMembers.length === 0 && (
                <span className="field-hint">
                  Não há outros usuários ativos neste distrito. Use a opção de convite por e-mail
                  corporativo acima.
                </span>
              )}
            </div>
          )}

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="transfer-arrival">Data de chegada do novo pastor</label>
              <input
                id="transfer-arrival"
                type="date"
                className="input"
                value={transferArrivalDate}
                onChange={(e) => setTransferArrivalDate(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="transfer-password">Confirme com sua senha atual</label>
              <input
                id="transfer-password"
                type="password"
                className="input"
                value={transferPassword}
                onChange={(e) => setTransferPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={keepPreviousAsViewer}
              onChange={(e) => setKeepPreviousAsViewer(e.target.checked)}
            />
            <span>Manter meu acesso como Visualizador após a passagem do distrito</span>
          </label>

          <div>
            <button type="submit" className="btn btn-danger" disabled={transferring}>
              <ArrowRightLeft size={17} aria-hidden="true" />
              <span>
                {transferring
                  ? 'Processando passagem...'
                  : transferMode === 'invite_email'
                    ? 'Enviar convite de passagem de distrito'
                    : 'Confirmar passagem de distrito'}
              </span>
            </button>
          </div>
        </form>
      )}

      {deactivateTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-user-title"
        >
          <div className="modal-card stack-md">
            <h2 id="deactivate-user-title" className="card-title">
              Desativar usuário?
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              O acesso de <strong>{deactivateTarget.name}</strong> será encerrado imediatamente em
              todos os dispositivos. Todo o histórico de registros será mantido.
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeactivateTarget(null)}
              >
                Cancelar
              </button>
              <button type="button" className="btn btn-danger" onClick={handleConfirmDeactivate}>
                Confirmar desativação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
