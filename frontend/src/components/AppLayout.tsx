import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  Calendar,
  Download,
  FileBarChart2,
  History,
  Home,
  Kanban,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePwa } from '../lib/pwa';
import { getInitials } from '../lib/format';
import { BrandLogo } from './BrandLogo';
import { GlobalSearchBar } from './GlobalSearchBar';
import { NotificationBell } from './NotificationBell';
import { ThemeSwitcher } from './ThemeSwitcher';

const SIDEBAR_PILLARS = [
  { code: '01-lideranca', name: '01 Liderança', cssVar: '--ind-lideranca' },
  { code: '02-construcao', name: '02 Construção', cssVar: '--ind-construcao' },
  { code: '03-financas', name: '03 Finanças', cssVar: '--ind-financas' },
  { code: '04-relacionamento', name: '04 Relacionamento', cssVar: '--ind-relacionamento' },
  { code: '05-novas-geracoes', name: '05 Novas Gerações', cssVar: '--ind-novas-geracoes' },
  { code: '06-missionarios', name: '06 Missionários', cssVar: '--ind-missionarios' },
];

export function AppLayout() {
  const { session, config, logout } = useAuth();
  const { canInstall, promptInstall } = usePwa();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);

  const inboxCountQuery = useQuery({
    queryKey: ['messages-inbox'],
    queryFn: () => apiRequest<{ totalUnread: number }>('/api/messages/conversations'),
    enabled: Boolean(session),
    refetchInterval: 30_000,
  });
  const unreadMessages = inboxCountQuery.data?.totalUnread ?? 0;

  if (!session) return null;

  const systemName = session.district.systemName || config.appName;
  const isAdmin =
    session.membership.role === 'PRIMARY_ADMIN' || session.membership.role === 'ADMIN';

  async function handleLogout() {
    setMoreOpen(false);
    await logout();
    navigate('/entrar', { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar" aria-label="Navegação principal">
        <div className="sidebar-brand">
          <BrandLogo systemName={systemName} subtitle={`Distrito ${session.district.name}`} />
        </div>

        <nav className="sidebar-nav">
          <NavLink
            to="/"
            end
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <Home size={19} aria-hidden="true" />
            <span>Início</span>
          </NavLink>

          <NavLink
            to="/indicadores"
            end
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <LayoutGrid size={19} aria-hidden="true" />
            <span>Ficha Geral (4 anos)</span>
          </NavLink>

          <div className="sidebar-section-label">Indicadores</div>
          {SIDEBAR_PILLARS.map((p) => (
            <NavLink
              key={p.code}
              to={`/indicadores/${p.code}`}
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <span
                className="pillar-dot"
                style={{ backgroundColor: `var(${p.cssVar})` }}
                aria-hidden="true"
              />
              <span>{p.name}</span>
            </NavLink>
          ))}

          <div className="sidebar-section-label">Execução</div>
          <NavLink
            to="/kanban"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <Kanban size={19} aria-hidden="true" />
            <span>Kanban</span>
          </NavLink>

          <NavLink
            to="/agenda"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <Calendar size={19} aria-hidden="true" />
            <span>Agenda</span>
          </NavLink>

          <NavLink
            to="/mensagens"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <MessageSquare size={19} aria-hidden="true" />
            <span style={{ flex: 1 }}>Mensagens</span>
            {unreadMessages > 0 && <span className="badge badge-primary">{unreadMessages}</span>}
          </NavLink>

          <NavLink
            to="/relatorios"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <FileBarChart2 size={19} aria-hidden="true" />
            <span>Relatórios</span>
          </NavLink>

          <NavLink
            to="/historico"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <History size={19} aria-hidden="true" />
            <span>Histórico</span>
          </NavLink>

          <div className="sidebar-section-label">Distrito</div>
          <NavLink
            to="/igrejas"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <Building2 size={19} aria-hidden="true" />
            <span>Igrejas</span>
          </NavLink>

          {isAdmin && (
            <NavLink
              to="/usuarios"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <Users size={19} aria-hidden="true" />
              <span>Usuários</span>
            </NavLink>
          )}

          <NavLink
            to="/meus-dados"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <UserCircle size={19} aria-hidden="true" />
            <span>Meus Dados</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          {canInstall && (
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-block"
              onClick={promptInstall}
            >
              <Download size={16} aria-hidden="true" />
              <span>Instalar aplicativo</span>
            </button>
          )}

          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            <div className="row-wrap" style={{ gap: 10, minWidth: 0, flex: 1 }}>
              <div className="avatar" aria-hidden="true">
                {session.user.avatarUrl ? (
                  <img src={session.user.avatarUrl} alt="" />
                ) : (
                  getInitials(session.user.name)
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: '0.875rem',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {session.user.name}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {session.district.association}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleLogout}
              title="Sair da conta"
              aria-label="Sair da conta"
            >
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      <div className="app-main-wrap">
        <header className="app-header">
          <div className="app-header-mobile-brand">
            <BrandLogo systemName={systemName} subtitle={session.district.name} />
          </div>

          <GlobalSearchBar />

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
            {canInstall && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={promptInstall}>
                <Download size={15} aria-hidden="true" />
                <span>Instalar</span>
              </button>
            )}
            <NotificationBell />
            <ThemeSwitcher compact />
          </div>
        </header>

        <main className="app-content">
          <Outlet />
        </main>
      </div>

      <nav className="app-bottom-nav" aria-label="Navegação inferior">
        <NavLink
          to="/"
          end
          className={({ isActive }) => `bottom-nav-link ${isActive ? 'active' : ''}`}
        >
          <Home size={20} aria-hidden="true" />
          <span>Início</span>
        </NavLink>
        <NavLink
          to="/indicadores"
          className={({ isActive }) => `bottom-nav-link ${isActive ? 'active' : ''}`}
        >
          <LayoutGrid size={20} aria-hidden="true" />
          <span>Indicadores</span>
        </NavLink>
        <NavLink
          to="/kanban"
          className={({ isActive }) => `bottom-nav-link ${isActive ? 'active' : ''}`}
        >
          <Kanban size={20} aria-hidden="true" />
          <span>Kanban</span>
        </NavLink>
        <NavLink
          to="/agenda"
          className={({ isActive }) => `bottom-nav-link ${isActive ? 'active' : ''}`}
        >
          <Calendar size={20} aria-hidden="true" />
          <span>Agenda</span>
        </NavLink>
        <button
          type="button"
          className="bottom-nav-link"
          style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
        >
          <Menu size={20} aria-hidden="true" />
          <span>Mais</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="mobile-more-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Menu completo"
          onClick={() => setMoreOpen(false)}
        >
          <div className="mobile-more-panel stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <strong>Menu do Distrito</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar menu"
              >
                <X size={18} />
              </button>
            </div>

            <div className="stack-md" style={{ gap: 6 }}>
              {SIDEBAR_PILLARS.map((p) => (
                <NavLink
                  key={p.code}
                  to={`/indicadores/${p.code}`}
                  className="sidebar-link"
                  onClick={() => setMoreOpen(false)}
                >
                  <span
                    className="pillar-dot"
                    style={{ backgroundColor: `var(${p.cssVar})` }}
                    aria-hidden="true"
                  />
                  <span>{p.name}</span>
                </NavLink>
              ))}
              <hr className="divider" />
              <NavLink
                to="/mensagens"
                className="sidebar-link"
                onClick={() => setMoreOpen(false)}
              >
                <MessageSquare size={18} />
                <span style={{ flex: 1 }}>Mensagens</span>
                {unreadMessages > 0 && <span className="badge badge-primary">{unreadMessages}</span>}
              </NavLink>
              <NavLink
                to="/relatorios"
                className="sidebar-link"
                onClick={() => setMoreOpen(false)}
              >
                <FileBarChart2 size={18} />
                <span>Relatórios</span>
              </NavLink>
              <NavLink
                to="/historico"
                className="sidebar-link"
                onClick={() => setMoreOpen(false)}
              >
                <History size={18} />
                <span>Histórico</span>
              </NavLink>
              <NavLink
                to="/igrejas"
                className="sidebar-link"
                onClick={() => setMoreOpen(false)}
              >
                <Building2 size={18} />
                <span>Igrejas</span>
              </NavLink>
              {isAdmin && (
                <NavLink
                  to="/usuarios"
                  className="sidebar-link"
                  onClick={() => setMoreOpen(false)}
                >
                  <Users size={18} />
                  <span>Usuários</span>
                </NavLink>
              )}
              <NavLink
                to="/meus-dados"
                className="sidebar-link"
                onClick={() => setMoreOpen(false)}
              >
                <UserCircle size={18} />
                <span>Meus Dados</span>
              </NavLink>
              <button type="button" className="btn btn-secondary btn-block" onClick={handleLogout}>
                <LogOut size={16} />
                <span>Sair da conta</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
