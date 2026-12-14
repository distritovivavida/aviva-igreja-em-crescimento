import React, { useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../../components/AuthLayout';
import { apiRequest, ApiError } from '../../lib/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sentMessage, setSentMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setSentMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível processar a solicitação. Tente novamente.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Esqueci minha senha"
      subtitle="Informe seu e-mail para receber um link de uso único válido por 30 minutos."
    >
      {sentMessage ? (
        <div className="stack-md">
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{sentMessage}</span>
          </div>
          <Link to="/entrar" className="btn btn-primary btn-block">
            Voltar para Entrar
          </Link>
        </div>
      ) : (
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          {error && (
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="forgot-email">E-mail de acesso</label>
            <input
              id="forgot-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              autoComplete="email"
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? 'Enviando...' : 'Enviar link de redefinição'}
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
