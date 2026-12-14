import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  Camera,
  CheckCircle2,
  Download,
  KeyRound,
  LogOut,
  Mail,
  MonitorSmartphone,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleCalendarSection } from '../components/GoogleCalendarSection';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth, type NotificationPrefs, type SessionData } from '../lib/auth';
import { formatDateBR, formatDateTimeBR, formatRoleLabel, getInitials } from '../lib/format';
import { usePwa } from '../lib/pwa';
import { useTheme, type ThemePreference } from '../lib/theme';

type ProfileTab = 'dados' | 'seguranca' | 'preferencias' | 'sessoes' | 'privacidade';

interface ActiveSessionItem {
  id: string;
  isCurrent: boolean;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

const BRAZIL_TIMEZONES = [
  { value: 'America/Campo_Grande', label: 'America/Campo_Grande (MS — padrão)' },
  { value: 'America/Cuiaba', label: 'America/Cuiaba (MT)' },
  { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo (Brasília / SP / PR / RS / RJ)' },
  { value: 'America/Manaus', label: 'America/Manaus (AM)' },
  { value: 'America/Porto_Velho', label: 'America/Porto_Velho (RO)' },
  { value: 'America/Rio_Branco', label: 'America/Rio_Branco (AC)' },
  { value: 'America/Fortaleza', label: 'America/Fortaleza (NE)' },
  { value: 'America/Belem', label: 'America/Belem (PA)' },
  { value: 'UTC', label: 'UTC' },
];

export function ProfilePage() {
  const { session, setSessionData, logout } = useAuth();
  const { setThemePreference } = useTheme();
  const { pushSupported, pushSubscribed, enableWebPush, disableWebPush } = usePwa();
  const [pushBusy, setPushBusy] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<ProfileTab>(() =>
    searchParams.get('aba') === 'google' ? 'preferencias' : 'dados'
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    () => {
      if (searchParams.get('status') === 'conectado') {
        return { type: 'success', text: 'Google Agenda conectado e sincronizado com sucesso.' };
      }
      const err = searchParams.get('erro');
      if (err) return { type: 'danger', text: err };
      return null;
    }
  );

  // Personal data state
  const [name, setName] = useState(session?.user.name || '');
  const [phone, setPhone] = useState(session?.user.phone || '');
  const [arrivalDate, setArrivalDate] = useState(session?.membership.arrivalDate || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Avatar state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarBust, setAvatarBust] = useState(0);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Preferences state
  const [themePref, setThemePref] = useState<ThemePreference>(
    session?.user.themePreference || 'system'
  );
  const [timezone, setTimezone] = useState(session?.user.timezone || 'America/Campo_Grande');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    system: true,
    email: true,
    push: true,
    whatsapp: false,
    auto7DaysBefore: true,
    auto1DayBefore: true,
    autoOverdue: true,
    autoRedGoal: true,
    autoStaleGoal30Days: true,
    autoWeeklySummary: true,
    ...(session?.user.notificationPrefs || {}),
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Modals
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!session) return;
    setName(session.user.name);
    setPhone(session.user.phone || '');
    setArrivalDate(session.membership.arrivalDate || '');
    setThemePref(session.user.themePreference);
    setTimezone(session.user.timezone);
    setNotifPrefs((prev) => ({ ...prev, ...(session.user.notificationPrefs || {}) }));
  }, [session]);

  const isPrimaryAdmin = session?.membership.role === 'PRIMARY_ADMIN';

  const hasUnsavedPersonal = useMemo(() => {
    if (!session) return false;
    return (
      name !== session.user.name ||
      phone !== (session.user.phone || '') ||
      (isPrimaryAdmin && arrivalDate !== (session.membership.arrivalDate || ''))
    );
  }, [session, name, phone, arrivalDate, isPrimaryAdmin]);

  const hasUnsavedPrefs = useMemo(() => {
    if (!session) return false;
    if (themePref !== session.user.themePreference || timezone !== session.user.timezone) {
      return true;
    }
    const saved = session.user.notificationPrefs || {};
    return (Object.keys(notifPrefs) as Array<keyof NotificationPrefs>).some(
      (k) => Boolean(notifPrefs[k]) !== Boolean(saved[k])
    );
  }, [session, themePref, timezone, notifPrefs]);

  const hasAnyUnsaved = hasUnsavedPersonal || hasUnsavedPrefs;

  useEffect(() => {
    if (!hasAnyUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasAnyUnsaved]);

  const sessionsQuery = useQuery({
    queryKey: ['profile-sessions'],
    queryFn: () => apiRequest<{ sessions: ActiveSessionItem[] }>('/api/profile/sessions'),
    enabled: activeTab === 'sessoes',
  });

  if (!session) return null;

  const avatarSrc = session.user.avatarUrl
    ? `${session.user.avatarUrl}${session.user.avatarUrl.includes('?') ? '&' : '?'}b=${avatarBust}`
    : null;

  async function handleSavePersonal(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSavingProfile(true);
    try {
      const body: Record<string, unknown> = {
        name,
        phone: phone.trim() || null,
      };
      if (isPrimaryAdmin && arrivalDate) {
        body.arrivalDate = arrivalDate;
      }
      const updated = await apiRequest<SessionData>('/api/profile', {
        method: 'PATCH',
        body,
      });
      setSessionData(updated);
      setFeedback({ type: 'success', text: 'Dados pessoais atualizados com sucesso.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar dados pessoais.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);

    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'danger', text: 'A imagem excede o limite de 10 MB.' });
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await apiRequest<{ message: string; avatarUrl: string }>('/api/profile/avatar', {
        method: 'POST',
        body: formData,
        isFormData: true,
      });
      setAvatarBust((v) => v + 1);
      setSessionData({
        ...session!,
        user: { ...session!.user, hasAvatar: true, avatarUrl: res.avatarUrl },
      });
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar foto.',
      });
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleRemoveAvatar() {
    setFeedback(null);
    setUploadingAvatar(true);
    try {
      await apiRequest('/api/profile/avatar', { method: 'DELETE' });
      setSessionData({
        ...session!,
        user: { ...session!.user, hasAvatar: false, avatarUrl: null },
      });
      setFeedback({ type: 'success', text: 'Foto de perfil removida.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao remover foto.',
      });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleEmailChange(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setChangingEmail(true);
    try {
      const res = await apiRequest<{ message: string; pendingEmail: string }>(
        '/api/profile/email-change',
        {
          method: 'POST',
          body: { newEmail, currentPassword: emailPassword },
        }
      );
      setSessionData({
        ...session!,
        user: { ...session!.user, pendingEmail: res.pendingEmail },
      });
      setNewEmail('');
      setEmailPassword('');
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao solicitar alteração de e-mail.',
      });
    } finally {
      setChangingEmail(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setChangingPassword(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/profile/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, newPasswordConfirmation },
      });
      setSessionData(null);
      queryClient.clear();
      navigate('/entrar', { replace: true, state: { message: res.message } });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao alterar senha.',
      });
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSavingPrefs(true);
    try {
      setThemePreference(themePref);
      const updated = await apiRequest<SessionData>('/api/profile', {
        method: 'PATCH',
        body: {
          themePreference: themePref,
          timezone,
          notificationPrefs: notifPrefs,
        },
      });
      setSessionData(updated);
      setFeedback({ type: 'success', text: 'Preferências salvas na sua conta.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar preferências.',
      });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string; revokedCurrent: boolean }>(
        `/api/profile/sessions/${sessionId}`,
        { method: 'DELETE' }
      );
      if (res.revokedCurrent) {
        setSessionData(null);
        navigate('/entrar', { replace: true, state: { message: 'Sessão encerrada.' } });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['profile-sessions'] });
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao encerrar sessão.',
      });
    }
  }

  async function handleRevokeAllSessions() {
    setConfirmRevokeAll(false);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/profile/sessions/revoke-all', {
        method: 'POST',
      });
      setSessionData(null);
      queryClient.clear();
      navigate('/entrar', { replace: true, state: { message: res.message } });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao encerrar sessões.',
      });
    }
  }

  async function handleLgpdDelete(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setDeletingAccount(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/profile/lgpd-delete', {
        method: 'POST',
        body: { currentPassword: deletePassword, confirmText: deleteConfirmText },
      });
      setShowDeleteModal(false);
      setSessionData(null);
      queryClient.clear();
      navigate('/entrar', { replace: true, state: { message: res.message } });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao excluir dados pessoais.',
      });
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Meus Dados</h1>
          <p className="page-subtitle">
            Gerencie suas informações, tema, fuso horário, segurança e privacidade.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            await logout();
            navigate('/entrar', { replace: true });
          }}
        >
          <LogOut size={17} aria-hidden="true" />
          <span>Sair</span>
        </button>
      </div>

      {hasAnyUnsaved && (
        <div className="alert alert-warning" role="status">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Você possui alterações não salvas nesta página.</span>
        </div>
      )}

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

      <div className="tabs-bar" role="tablist" aria-label="Seções de Meus Dados">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'dados'}
          className={`tab-btn ${activeTab === 'dados' ? 'active' : ''}`}
          onClick={() => setActiveTab('dados')}
        >
          <User size={17} aria-hidden="true" />
          <span>Perfil e Distrito</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'seguranca'}
          className={`tab-btn ${activeTab === 'seguranca' ? 'active' : ''}`}
          onClick={() => setActiveTab('seguranca')}
        >
          <KeyRound size={17} aria-hidden="true" />
          <span>E-mail e Senha</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'preferencias'}
          className={`tab-btn ${activeTab === 'preferencias' ? 'active' : ''}`}
          onClick={() => setActiveTab('preferencias')}
        >
          <Bell size={17} aria-hidden="true" />
          <span>Tema, Fuso e Avisos</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sessoes'}
          className={`tab-btn ${activeTab === 'sessoes' ? 'active' : ''}`}
          onClick={() => setActiveTab('sessoes')}
        >
          <MonitorSmartphone size={17} aria-hidden="true" />
          <span>Sessões Ativas</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'privacidade'}
          className={`tab-btn ${activeTab === 'privacidade' ? 'active' : ''}`}
          onClick={() => setActiveTab('privacidade')}
        >
          <Shield size={17} aria-hidden="true" />
          <span>Privacidade (LGPD)</span>
        </button>
      </div>

      {activeTab === 'dados' && (
        <div className="stack-lg">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Foto de perfil</h2>
                <p className="card-subtitle">PNG, JPG ou WebP até 10 MB (armazenamento privado).</p>
              </div>
            </div>
            <div className="row-wrap" style={{ gap: 18 }}>
              <div className="avatar avatar-lg">
                {avatarSrc ? <img src={avatarSrc} alt={session.user.name} /> : getInitials(session.user.name)}
              </div>
              <div className="row-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={handleAvatarSelect}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={17} aria-hidden="true" />
                  <span>{uploadingAvatar ? 'Enviando...' : 'Alterar foto'}</span>
                </button>
                {session.user.hasAvatar && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={uploadingAvatar}
                    onClick={handleRemoveAvatar}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                    <span>Remover</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Informações pessoais e distrito</h2>
                <p className="card-subtitle">
                  O tempo no distrito é calculado automaticamente a partir da data de chegada.
                </p>
              </div>
              {session.membership.timeInDistrict && (
                <span className="badge badge-primary">
                  Tempo no distrito: {session.membership.timeInDistrict.label}
                </span>
              )}
            </div>

            <form className="form-stack" onSubmit={handleSavePersonal}>
              <div className="form-grid form-grid-2">
                <div className="field">
                  <label htmlFor="prof-name">Nome completo</label>
                  <input
                    id="prof-name"
                    type="text"
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="prof-phone">Telefone / WhatsApp</label>
                  <input
                    id="prof-phone"
                    type="tel"
                    className="input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(67) 99999-9999"
                  />
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label htmlFor="prof-district">Distrito</label>
                  <input
                    id="prof-district"
                    type="text"
                    className="input"
                    value={`${session.district.name} — ${session.district.association}`}
                    disabled
                  />
                </div>

                <div className="field">
                  <label htmlFor="prof-role">Perfil de acesso</label>
                  <input
                    id="prof-role"
                    type="text"
                    className="input"
                    value={formatRoleLabel(session.membership.role)}
                    disabled
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="prof-arrival">Data de chegada ao distrito</label>
                <input
                  id="prof-arrival"
                  type="date"
                  className="input"
                  value={arrivalDate}
                  onChange={(e) => setArrivalDate(e.target.value)}
                  disabled={!isPrimaryAdmin}
                />
                <span className="field-hint">
                  {isPrimaryAdmin
                    ? 'Editável apenas pelo pastor (administrador principal).'
                    : 'Somente o pastor do distrito pode alterar esta data.'}
                </span>
              </div>

              <div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingProfile || !hasUnsavedPersonal}
                >
                  {savingProfile ? 'Salvando...' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {activeTab === 'seguranca' && (
        <div className="stack-lg">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">E-mail de acesso</h2>
                <p className="card-subtitle">
                  A troca de e-mail só entra em vigor após confirmação no novo endereço.
                </p>
              </div>
            </div>

            <div className="stack-md">
              <div className="row-wrap">
                <Mail size={18} color="var(--primary)" aria-hidden="true" />
                <span>
                  E-mail atual: <strong>{session.user.email}</strong>
                </span>
              </div>

              {session.user.pendingEmail && (
                <div className="alert alert-info">
                  <span>
                    Alteração pendente para <strong>{session.user.pendingEmail}</strong>. Verifique
                    a caixa de entrada do novo endereço para confirmar.
                  </span>
                </div>
              )}

              <form className="form-stack" onSubmit={handleEmailChange}>
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label htmlFor="email-new">Novo e-mail</label>
                    <input
                      id="email-new"
                      type="email"
                      className="input"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="email-pass">Senha atual do sistema</label>
                    <input
                      id="email-pass"
                      type="password"
                      className="input"
                      value={emailPassword}
                      onChange={(e) => setEmailPassword(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary" disabled={changingEmail}>
                    {changingEmail ? 'Enviando confirmação...' : 'Solicitar alteração de e-mail'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Alterar senha</h2>
                <p className="card-subtitle">
                  Mínimo de 10 caracteres. Ao trocar a senha, todas as sessões ativas serão
                  encerradas por segurança.
                </p>
              </div>
            </div>

            <form className="form-stack" onSubmit={handleChangePassword}>
              <div className="field">
                <label htmlFor="pass-current">Senha atual</label>
                <input
                  id="pass-current"
                  type="password"
                  className="input"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label htmlFor="pass-new">Nova senha</label>
                  <input
                    id="pass-new"
                    type="password"
                    className="input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={10}
                    required
                  />
                  <span className="field-hint">Mínimo 10 caracteres ({newPassword.length}/10).</span>
                </div>

                <div className="field">
                  <label htmlFor="pass-confirm">Confirmar nova senha</label>
                  <input
                    id="pass-confirm"
                    type="password"
                    className="input"
                    value={newPasswordConfirmation}
                    onChange={(e) => setNewPasswordConfirmation(e.target.value)}
                    autoComplete="new-password"
                    minLength={10}
                    required
                  />
                </div>
              </div>

              <div>
                <button type="submit" className="btn btn-primary" disabled={changingPassword}>
                  {changingPassword ? 'Alterando senha...' : 'Alterar senha e encerrar sessões'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {activeTab === 'preferencias' && (
        <form className="card form-stack" onSubmit={handleSavePreferences}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Aparência, fuso horário e notificações</h2>
              <p className="card-subtitle">
                Suas preferências ficam salvas na conta e aplicadas automaticamente nos seus
                dispositivos.
              </p>
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="pref-theme">Tema de cores</label>
              <select
                id="pref-theme"
                className="select"
                value={themePref}
                onChange={(e) => setThemePref(e.target.value as ThemePreference)}
              >
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
                <option value="system">Seguir o sistema</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="pref-tz">Fuso horário</label>
              <select
                id="pref-tz"
                className="select"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {BRAZIL_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <hr className="divider" />

          <div>
            <h3 className="card-title" style={{ fontSize: '1rem', marginBottom: 8 }}>
              Canais de avisos e lembretes
            </h3>
            <div className="form-grid form-grid-2">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.system)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, system: e.target.checked }))}
                />
                <span>Avisos no sistema</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.email)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, email: e.target.checked }))}
                />
                <span>E-mail</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.push)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, push: e.target.checked }))}
                />
                <span>Notificações Push (celular/navegador)</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.whatsapp)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, whatsapp: e.target.checked }))}
                />
                <span>WhatsApp (envio automático via WAHA ou link rápido)</span>
              </label>
            </div>

            {pushSupported && (
              <div
                className="row-wrap"
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ fontSize: '0.86rem' }}>
                  <strong>Notificações Push neste dispositivo:</strong>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {pushSubscribed ? 'Ativadas' : 'Desativadas'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={pushBusy}
                  onClick={async () => {
                    setPushBusy(true);
                    const result = pushSubscribed
                      ? await disableWebPush()
                      : await enableWebPush();
                    setFeedback({ type: result.ok ? 'success' : 'danger', text: result.message });
                    setPushBusy(false);
                  }}
                >
                  {pushBusy
                    ? 'Processando...'
                    : pushSubscribed
                      ? 'Desativar Push neste dispositivo'
                      : 'Ativar Push neste dispositivo'}
                </button>
              </div>
            )}
          </div>

          <div>
            <h3 className="card-title" style={{ fontSize: '1rem', marginBottom: 8 }}>
              Lembretes automáticos
            </h3>
            <div className="form-grid form-grid-2">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.auto7DaysBefore)}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, auto7DaysBefore: e.target.checked }))
                  }
                />
                <span>7 dias antes da ação</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.auto1DayBefore)}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, auto1DayBefore: e.target.checked }))
                  }
                />
                <span>1 dia antes da ação</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.autoOverdue)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, autoOverdue: e.target.checked }))}
                />
                <span>Aviso de ação em atraso</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.autoRedGoal)}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, autoRedGoal: e.target.checked }))}
                />
                <span>Meta no farol vermelho</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.autoStaleGoal30Days)}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, autoStaleGoal30Days: e.target.checked }))
                  }
                />
                <span>Meta sem atualização há 30 dias</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(notifPrefs.autoWeeklySummary)}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, autoWeeklySummary: e.target.checked }))
                  }
                />
                <span>Resumo semanal (segunda-feira às 7h)</span>
              </label>
            </div>
          </div>

          <div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={savingPrefs || !hasUnsavedPrefs}
            >
              {savingPrefs ? 'Salvando...' : 'Salvar preferências'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'preferencias' && <GoogleCalendarSection />}

      {activeTab === 'sessoes' && (
        <section className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Sessões ativas</h2>
              <p className="card-subtitle">
                Veja os dispositivos conectados à sua conta e encerre acessos quando precisar.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmRevokeAll(true)}
            >
              Sair de todos os dispositivos
            </button>
          </div>

          {sessionsQuery.isLoading && (
            <div className="loading-screen" style={{ minHeight: 120 }}>
              <div className="spinner" aria-hidden="true" />
              <span>Carregando sessões ativas...</span>
            </div>
          )}

          {sessionsQuery.data && (
            <div className="stack-md">
              {sessionsQuery.data.sessions.map((item) => (
                <div key={item.id} className="session-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <strong style={{ fontSize: '0.92rem', wordBreak: 'break-word' }}>
                        {item.userAgent}
                      </strong>
                      {item.isCurrent && <span className="badge badge-success">Este dispositivo</span>}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                      IP: {item.ipAddress} • Último acesso:{' '}
                      {formatDateTimeBR(item.lastUsedAt, session.user.timezone)} • Iniciada em:{' '}
                      {formatDateTimeBR(item.createdAt, session.user.timezone)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRevokeSession(item.id)}
                  >
                    Encerrar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'privacidade' && (
        <section className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Privacidade e direitos LGPD</h2>
              <p className="card-subtitle">
                Lei nº 13.709/2018 — transparência, portabilidade e exclusão de dados pessoais.
              </p>
            </div>
          </div>

          <div className="alert alert-info">
            <span>
              Consentimento registrado em{' '}
              <strong>{formatDateTimeBR(session.user.lgpdConsentAt, session.user.timezone)}</strong>{' '}
              (versão {session.user.lgpdConsentVersion}). Conta criada em{' '}
              <strong>{formatDateBR(session.user.createdAt, session.user.timezone)}</strong>.
            </span>
          </div>

          <div className="row-wrap">
            <a href="/api/profile/lgpd-export" className="btn btn-secondary" download>
              <Download size={17} aria-hidden="true" />
              <span>Exportar meus dados (JSON)</span>
            </a>

            {!isPrimaryAdmin && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setShowDeleteModal(true)}
              >
                <Trash2 size={17} aria-hidden="true" />
                <span>Excluir meus dados pessoais</span>
              </button>
            )}
          </div>

          {isPrimaryAdmin && (
            <p className="field-hint">
              Como administrador principal (pastor) do distrito, sua conta só pode ser excluída após
              a transferência do distrito para outro pastor (disponível na Fase 2).
            </p>
          )}
        </section>
      )}

      {confirmRevokeAll && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="revoke-all-title">
          <div className="modal-card stack-md">
            <h2 id="revoke-all-title" className="card-title">
              Sair de todos os dispositivos?
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              Todas as sessões ativas, incluindo este navegador, serão encerradas imediatamente e
              será necessário fazer login novamente.
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmRevokeAll(false)}
              >
                Cancelar
              </button>
              <button type="button" className="btn btn-danger" onClick={handleRevokeAllSessions}>
                Confirmar saída geral
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-lgpd-title">
          <form className="modal-card form-stack" onSubmit={handleLgpdDelete}>
            <h2 id="delete-lgpd-title" className="card-title">
              Excluir dados pessoais (LGPD)
            </h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Esta ação encerra seu acesso imediatamente, exclui seus dados pessoais e anonimiza sua
              autoria no histórico do distrito. Ela não pode ser desfeita.
            </p>

            <div className="field">
              <label htmlFor="lgpd-del-pass">Sua senha atual</label>
              <input
                id="lgpd-del-pass"
                type="password"
                className="input"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="lgpd-del-confirm">Digite EXCLUIR para confirmar</label>
              <input
                id="lgpd-del-confirm"
                type="text"
                className="input"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="EXCLUIR"
                required
              />
            </div>

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowDeleteModal(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-danger" disabled={deletingAccount}>
                {deletingAccount ? 'Excluindo...' : 'Excluir definitivamente'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
