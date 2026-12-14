import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../../components/AuthLayout';
import { apiRequest, ApiError } from '../../lib/api';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const tipo = searchParams.get('tipo') || 'cadastro';

  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>(
    token ? 'loading' : 'idle'
  );
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [resendMessage, setResendMessage] = useState('');
  const [resending, setResending] = useState(false);
  const calledRef = useRef(false);

  useEffect(() => {
    if (!token || calledRef.current) return;
    calledRef.current = true;

    const endpoint =
      tipo === 'alteracao' ? '/api/profile/confirm-email-change' : '/api/auth/verify-email';

    apiRequest<{ message: string }>(endpoint, {
      method: 'POST',
      body: { token },
    })
      .then((res) => {
        setStatus('success');
        setMessage(res.message);
      })
      .catch((err) => {
        setStatus('error');
        setMessage(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível validar o link de confirmação.'
        );
      });
  }, [token, tipo]);

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setResendMessage('');
    setResending(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/resend-verification', {
        method: 'POST',
        body: { email: resendEmail },
      });
      setResendMessage(res.message);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Erro ao reenviar confirmação.');
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthLayout
      title={tipo === 'alteracao' ? 'Confirmação de novo e-mail' : 'Confirmar e-mail'}
      subtitle="Validação do seu endereço de acesso ao sistema."
    >
      <div className="stack-md">
        {status === 'loading' && (
          <div className="loading-screen" style={{ minHeight: 140 }}>
            <div className="spinner" aria-hidden="true" />
            <span>Validando seu link de confirmação...</span>
          </div>
        )}

        {status === 'success' && (
          <>
            <div className="alert alert-success" role="status">
              <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{message}</span>
            </div>
            <Link to="/entrar" className="btn btn-primary btn-block">
              Ir para Entrar
            </Link>
          </>
        )}

        {status === 'error' && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{message}</span>
          </div>
        )}

        {(status === 'idle' || (status === 'error' && tipo !== 'alteracao')) && (
          <form className="form-stack" onSubmit={handleResend}>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Precisa de um novo link de confirmação? Informe seu e-mail cadastrado abaixo.
            </p>
            <div className="field">
              <label htmlFor="verify-email-input">E-mail cadastrado</label>
              <input
                id="verify-email-input"
                type="email"
                className="input"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                required
              />
            </div>
            {resendMessage && (
              <div className="alert alert-info" role="status">
                <span>{resendMessage}</span>
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={resending}>
              {resending ? 'Enviando...' : 'Reenviar link de confirmação'}
            </button>
          </form>
        )}
      </div>

      <div className="auth-footer">
        <Link to="/entrar" style={{ fontWeight: 600 }}>
          Voltar para Entrar
        </Link>
      </div>
    </AuthLayout>
  );
}
