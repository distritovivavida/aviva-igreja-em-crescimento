import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../../components/AuthLayout';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function RegisterPage() {
  const { config } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [association, setAssociation] = useState(config.defaultAssociation);
  const [arrivalDate, setArrivalDate] = useState('');
  const [acceptPrivacyPolicy, setAcceptPrivacyPolicy] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    setAssociation((prev) => prev || config.defaultAssociation);
  }, [config.defaultAssociation]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    setSubmitting(true);

    try {
      const res = await apiRequest<{ message: string; email: string }>('/api/auth/register', {
        method: 'POST',
        body: {
          name,
          email,
          password,
          passwordConfirmation,
          districtName,
          association,
          arrivalDate,
          acceptPrivacyPolicy,
        },
      });
      setSuccessMessage(res.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível criar a conta. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (successMessage) {
    return (
      <AuthLayout
        title="Confirme seu e-mail"
        subtitle="Falta apenas um passo para liberar o primeiro acesso ao seu distrito."
      >
        <div className="stack-md">
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{successMessage}</span>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Verifique sua caixa de entrada (e a pasta de spam) no endereço{' '}
            <strong>{email}</strong> e clique no link enviado.
          </p>
          <div className="row-wrap">
            <Link to="/entrar" className="btn btn-primary">
              Ir para Entrar
            </Link>
            <Link to="/confirmar-email" className="btn btn-secondary">
              Reenviar confirmação
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      wide
      title="Criar conta do pastor e distrito"
      subtitle="Cadastre seu distrito para iniciar o planejamento do ciclo de 4 anos."
    >
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="alert alert-info">
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Para criar um novo distrito, use seu e-mail corporativo (
            <strong>{config.allowedEmailDomains.join(', ')}</strong>). Crie uma{' '}
            <strong>senha exclusiva para este sistema</strong> (nunca informe a senha do seu
            e-mail corporativo).
          </span>
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-grid form-grid-2">
          <div className="field">
            <label htmlFor="reg-name">Nome do pastor</label>
            <input
              id="reg-name"
              type="text"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Pr. João Silva"
              autoComplete="name"
              required
            />
            {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
          </div>

          <div className="field">
            <label htmlFor="reg-email">E-mail corporativo</label>
            <input
              id="reg-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={`nome@${config.allowedEmailDomains[0] || 'adventistas.org'}`}
              autoComplete="email"
              required
            />
            {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
          </div>
        </div>

        <div className="form-grid form-grid-2">
          <div className="field">
            <label htmlFor="reg-district">Distrito</label>
            <input
              id="reg-district"
              type="text"
              className="input"
              value={districtName}
              onChange={(e) => setDistrictName(e.target.value)}
              placeholder="Ex.: Central de Campo Grande"
              required
            />
            {fieldErrors.districtName && (
              <span className="field-error">{fieldErrors.districtName}</span>
            )}
          </div>

          <div className="field">
            <label htmlFor="reg-association">Associação / Missão</label>
            <input
              id="reg-association"
              type="text"
              className="input"
              value={association}
              onChange={(e) => setAssociation(e.target.value)}
              required
            />
            {fieldErrors.association && (
              <span className="field-error">{fieldErrors.association}</span>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="reg-arrival">Data de chegada ao distrito</label>
          <input
            id="reg-arrival"
            type="date"
            className="input"
            value={arrivalDate}
            onChange={(e) => setArrivalDate(e.target.value)}
            required
          />
          <span className="field-hint">
            Usada para calcular automaticamente seu tempo no distrito.
          </span>
          {fieldErrors.arrivalDate && (
            <span className="field-error">{fieldErrors.arrivalDate}</span>
          )}
        </div>

        <div className="form-grid form-grid-2">
          <div className="field">
            <label htmlFor="reg-password">Senha exclusiva deste sistema</label>
            <div className="input-password-wrap">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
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
            <label htmlFor="reg-password-confirm">Confirmar senha</label>
            <input
              id="reg-password-confirm"
              type={showPassword ? 'text' : 'password'}
              className="input"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              autoComplete="new-password"
              minLength={10}
              required
            />
            {fieldErrors.passwordConfirmation && (
              <span className="field-error">{fieldErrors.passwordConfirmation}</span>
            )}
          </div>
        </div>

        <div className="field">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={acceptPrivacyPolicy}
              onChange={(e) => setAcceptPrivacyPolicy(e.target.checked)}
            />
            <span>
              Li e aceito a{' '}
              <button
                type="button"
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'var(--primary)',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
                onClick={() => setShowPrivacyModal(true)}
              >
                Política de Privacidade e LGPD
              </button>{' '}
              (consentimento registrado com data e hora).
            </span>
          </label>
          {fieldErrors.acceptPrivacyPolicy && (
            <span className="field-error">{fieldErrors.acceptPrivacyPolicy}</span>
          )}
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Criando conta...' : 'Criar conta e distrito'}
        </button>
      </form>

      <div className="auth-footer">
        <span>Já possui conta ou recebeu um convite?</span>
        <Link to="/entrar" style={{ fontWeight: 600 }}>
          Voltar para Entrar
        </Link>
      </div>

      {showPrivacyModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
        >
          <div className="modal-card stack-md">
            <h2 id="privacy-modal-title" className="card-title">
              Política de Privacidade e Proteção de Dados (LGPD)
            </h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Em conformidade com a Lei nº 13.709/2018 (LGPD), dados relacionados à filiação
              religiosa são tratados como dados pessoais sensíveis. Este sistema coleta apenas o
              mínimo necessário para o planejamento pastoral distrital.
            </p>
            <ul
              style={{
                margin: 0,
                paddingLeft: 20,
                fontSize: '0.88rem',
                color: 'var(--text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <li>
                Os dados ficam isolados por distrito e protegidos por controle de acesso em todas as
                rotas.
              </li>
              <li>
                O sistema nunca armazena contribuições financeiras individuais nem dados pessoais de
                crianças — apenas quantidades agregadas.
              </li>
              <li>
                Você pode exportar ou solicitar a exclusão/anonimização dos seus dados pessoais a
                qualquer momento em <strong>Meus Dados</strong>.
              </li>
            </ul>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowPrivacyModal(false)}
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
