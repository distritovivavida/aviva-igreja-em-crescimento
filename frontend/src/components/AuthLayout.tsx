import React from 'react';
import { useAuth } from '../lib/auth';
import { BrandLogo } from './BrandLogo';
import { ThemeSwitcher } from './ThemeSwitcher';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  wide?: boolean;
  children: React.ReactNode;
}

export function AuthLayout({ title, subtitle, wide = false, children }: AuthLayoutProps) {
  const { config } = useAuth();

  return (
    <div className="auth-shell">
      <header className="auth-topbar">
        <BrandLogo systemName={config.appName} subtitle="Planejamento Pastoral Distrital" />
        <ThemeSwitcher compact />
      </header>

      <main className="auth-main">
        <section className={`auth-card ${wide ? 'auth-card-wide' : ''}`}>
          <div className="auth-header">
            <h1 className="auth-title">{title}</h1>
            {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          </div>
          {children}
        </section>
      </main>
    </div>
  );
}
