import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../../components/AuthLayout';
import { apiRequest, ApiError } from '../../lib/api';
import { formatRoleLabel } from '../../lib/format';

interface InviteInfo {
  email: string;
  name: string | null;
  role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER';
  isDistrictTransfer?: boolean;
  keepPreviousAsViewer?: boolean;
  districtName: string;
  association: string;
  invitedByName: string;
  expiresAt: string;
}

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';

  const [loading, setLoading] = useState(Boolean(token));
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState(
    token ? '' : 'Link de convite ausente. Peça ao administrador do distrito um convite válido.'
  );

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptPrivacyPolicy, setAcceptPrivacyPolicy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!token) return;
    apiRequest<InviteInfo>(`/api/auth/invitations/${encodeURIComponent(token)}`)
      .then((data) => {
        setInvite(data);
        if (data.name) setName(data.name);
      })
      .catch((err) => {
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Este convite não é válido ou já expirou.'
        );
      })
      .finally(() => setLoading(false));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    setSubmitting(true);

    try {
      const res = await apiRequest<{ message: string }>('/api/auth/accept-invite', {
        method: 'POST',
        body: {
          token,
          name,
          phone,
          password,
          passwordConfirmation,
          acceptPrivacyPolicy,
        },
      });
      navigate('/entrar', { replace: true, state: { message: res.message } });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível aceitar o convite. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Aceitar convite"
      subtitle="Conclua seu cadastro para acessar o planejamento do distrito."
    >
      {loading && (
        <div className="loading-screen" style={{ minHeight: 160 }}>
          <div className="spinner" aria-hidden="true" />
          <span>Verificando convite...</span>
        </div>
      )}

      {!loading && loadError && (
        <div className="stack-md">
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{loadError}</span>
          </div>
          <Link to="/entrar" className="btn btn-primary btn-block">
            Ir para Entrar
          </Link>
        </div>
      )}

      {!loading && invite && (
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="alert alert-info">
            <div>
              {invite.isDistrictTransfer ? (
                <>
                  <strong>Passagem de distrito:</strong> <strong>{invite.invitedByName}</strong>{' '}
                  convidou você para assumir como <strong>Pastor (Administrador principal)</strong>{' '}
                  o distrito <strong>{invite.districtName}</strong> ({invite.association}),
                  recebendo todo o histórico do planejamento.
                </>
              ) : (
                <>
                  <strong>{invite.invitedByName}</strong> convidou você para o distrito{' '}
                  <strong>{invite.districtName}</strong> ({invite.association}) com o perfil{' '}
                  <strong>{formatRoleLabel(invite.role)}</strong>.
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="invite-email">E-mail convidado</label>
            <input id="invite-email" type="email" className="input" value={invite.email} disabled />
          </div>

          <div className="field">
            <label htmlFor="invite-name">Seu nome completo</label>
            <input
              id="invite-name"
              type="text"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
          </div>

          <div className="field">
            <label htmlFor="invite-phone">Telefone / WhatsApp (opcional)</label>
            <input
              id="invite-phone"
              type="tel"
              className="input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(67) 99999-9999"
            />
          </div>

          <div className="field">
            <label htmlFor="invite-password">Senha exclusiva deste sistema</label>
            <div className="input-password-wrap">
              <input
                id="invite-password"
                type={showPassword ? 'text' : 'password'}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={10}
                required
              />
              <button
                type="button"
                className="input-icon-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <span className="field-hint">Mínimo de 10 caracteres ({password.length}/10).</span>
            {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
          </div>

          <div className="field">
            <label htmlFor="invite-password-confirm">Confirmar senha</label>
            <input
              id="invite-password-confirm"
              type={showPassword ? 'text' : 'password'}
              className="input"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              minLength={10}
              required
            />
            {fieldErrors.passwordConfirmation && (
              <span className="field-error">{fieldErrors.passwordConfirmation}</span>
            )}
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={acceptPrivacyPolicy}
              onChange={(e) => setAcceptPrivacyPolicy(e.target.checked)}
            />
            <span>Aceito a Política de Privacidade e Proteção de Dados (LGPD).</span>
          </label>
          {fieldErrors.acceptPrivacyPolicy && (
            <span className="field-error">{fieldErrors.acceptPrivacyPolicy}</span>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? 'Concluindo cadastro...' : 'Aceitar convite e criar acesso'}
          </button>
        </form>
      )}

      <div className="auth-footer">
        <Link to="/entrar" style={{ fontWeight: 600 }}>
          Voltar para Entrar
        </Link>
      </div>
    </AuthLayout>
  );
}
