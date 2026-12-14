import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../../components/AuthLayout';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth, type SessionData } from '../../lib/auth';

export function LoginPage() {
  const { setSessionData } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from || '/';
  const infoMessage = (location.state as { message?: string } | null)?.message || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendStatus, setResendStatus] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setResendStatus('');
    setNeedsVerification(false);
    setSubmitting(true);

    try {
      const data = await apiRequest<SessionData>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setSessionData(data);
      navigate(fromPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.code === 'EMAIL_NOT_VERIFIED') {
          setNeedsVerification(true);
        }
      } else {
        setError('Não foi possível conectar ao servidor. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (!email.trim()) return;
    setResendStatus('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/resend-verification', {
        method: 'POST',
        body: { email },
      });
      setResendStatus(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao reenviar confirmação.');
    }
  }

  return (
    <AuthLayout
      title="Entrar no sistema"
      subtitle="Acesse o planejamento do seu distrito com sua senha exclusiva deste sistema."
    >
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {infoMessage && (
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{infoMessage}</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="stack-md" style={{ gap: 8 }}>
              <span>{error}</span>
              {needsVerification && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={handleResendVerification}
                >
                  Reenviar e-mail de confirmação
                </button>
              )}
            </div>
          </div>
        )}

        {resendStatus && (
          <div className="alert alert-info" role="status">
            <span>{resendStatus}</span>
          </div>
        )}

        <div className="field">
          <label htmlFor="login-email">E-mail</label>
          <input
            id="login-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="nome@adventistas.org"
            required
          />
        </div>

        <div className="field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label htmlFor="login-password">Senha do sistema</label>
            <Link to="/esqueci-senha" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              Esqueci minha senha
            </Link>
          </div>
          <div className="input-password-wrap">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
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
          <span className="field-hint">
            Use a senha criada exclusivamente para este sistema (nunca a senha do seu e-mail corporativo).
          </span>
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Entrando...' : 'Entrar'}
        </button>
      </form>

      <div className="auth-footer">
        <span>É pastor distrital e ainda não cadastrou seu distrito?</span>
        <Link to="/criar-conta" style={{ fontWeight: 600 }}>
          Criar conta do distrito
        </Link>
      </div>
    </AuthLayout>
  );
}
