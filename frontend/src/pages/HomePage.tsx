import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckSquare,
  Download,
  FileBarChart2,
  Kanban,
  LayoutGrid,
  ListChecks,
  Maximize2,
  Minimize2,
  Plus,
  Smartphone,
  Target,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OnboardingChecklist } from '../components/OnboardingChecklist';
import { ProjectChecklistDrawer } from '../components/ProjectChecklistDrawer';
import { FarolBadge, ProgressRing, type TrafficLight } from '../components/ProgressRing';
import { QuickActionLauncher } from '../components/QuickActionLauncher';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';
import {
  ACTION_STATUS_LABELS,
  formatMetricValue,
  type ActionPreviewItem,
  type ActionStatus,
  type MeasurementType,
} from '../lib/indicators';
import { usePwa } from '../lib/pwa';
import { useTheme } from '../lib/theme';
import type { ChurchItem } from './ChurchesPage';

interface DashboardResponse {
  selectedYearIndex: number;
  calendarYear: number;
  initialYear: number;
  churchFilterId: string | null;
  overallPercent: number | null;
  farol: TrafficLight;
  coverage: {
    calculableItems: number;
    totalItems: number;
    pillarsWithData: number;
    totalPillars: number;
    label: string;
  };
  planningSummary?: {
    itemsWithGoalCount: number;
    itemsWithActivityCount: number;
    totalItems: number;
    planningPercent: number;
    totalActionsPlanned: number;
    totalActionsDone: number;
    totalActionsIdeas: number;
  };
  configuredItems?: Array<{
    indicatorId: string;
    pillarCode: string;
    pillarName: string;
    name: string;
    measurementType: MeasurementType;
    yearIndex: number;
    calendarYear: number;
    hasGoal: boolean;
    justification: string | null;
    targetValue: number | null;
    currentValue: number | null;
    progressPercent: number | null;
    farol: TrafficLight;
    plannedActionsCount: number;
    doneActionsCount: number;
    totalActionsCount: number;
    totalProjects: number;
    totalOccurrences: number;
    doneOccurrences: number;
    actionPreviews?: ActionPreviewItem[];
  }>;
  cycleAveragePercent: number | null;
  cycleYearsWithData: number;
  pillars: Array<{
    id: string;
    code: string;
    name: string;
    colorLight: string;
    colorDark: string;
    averagePercent: number | null;
    calculableItems: number;
    totalItems: number;
    itemsWithGoal?: number;
    itemsWithActivity?: number;
    plannedActionsCount?: number;
    doneActionsCount?: number;
    farol: TrafficLight;
    items?: Array<{
      indicatorId: string;
      pillarCode?: string;
      name: string;
      measurementType: MeasurementType;
      hasGoal?: boolean;
      justification?: string | null;
      totalActionsCount?: number;
      plannedActionsCount?: number;
      doneActionsCount?: number;
      totalProjects?: number;
      totalOccurrences?: number;
      doneOccurrences?: number;
      targetValue: number | null;
      currentValue: number | null;
      clampedProgressPercent: number | null;
      farol: TrafficLight;
      actionPreviews?: ActionPreviewItem[];
    }>;
  }>;
  yearComparison: Array<{
    yearIndex: number;
    calendarYear: number;
    label: string;
    percent: number;
    hasData: boolean;
    coverageLabel: string;
    farol: TrafficLight;
  }>;
  monthlySeries: Array<{
    month: number;
    label: string;
    expected: number;
    realized: number;
  }>;
  actionStatusCounts: Record<ActionStatus, number>;
  churchContributions: Array<{
    churchId: string;
    churchName: string;
    totalActions: number;
    inProgressActions?: number;
    doneActions: number;
    effectiveDoneActions?: number;
    progressPercent?: number;
    entriesTotal: number;
  }>;
  myWeek: {
    overdueActions: Array<{
      id: string;
      title: string;
      status: ActionStatus;
      startDate: string | null;
      indicatorId: string;
      indicatorName: string;
      pillarCode: string;
      yearIndex: number;
    }>;
    upcomingActions: Array<{
      id: string;
      title: string;
      status: ActionStatus;
      startDate: string | null;
      indicatorId: string;
      indicatorName: string;
      pillarCode: string;
      yearIndex: number;
    }>;
  };
  needsAttention: Array<{
    indicatorId: string;
    pillarCode: string;
    name: string;
    yearIndex: number;
    farol: TrafficLight;
    reasons: string[];
  }>;
}

interface MineResponse {
  actions: Array<{
    id: string;
    title: string;
    status: ActionStatus;
    startDate: string | null;
    indicatorId: string;
    indicatorName: string;
    pillarCode: string;
    yearIndex: number;
    calendarYear: number;
  }>;
  pendingChecklist: Array<{
    id: string;
    title: string;
    dueDate: string | null;
    actionTitle: string;
    indicatorId: string;
    pillarCode: string;
    yearIndex: number;
  }>;
}

export function HomePage() {
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const { canInstall, isInstalled, isIosSafari, promptInstall } = usePwa();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const initialYear = session?.district.initialYear ?? 2027;
  const nowYear = new Date().getFullYear();
  const defaultYearIdx =
    nowYear >= initialYear && nowYear <= initialYear + 3 ? nowYear - initialYear + 1 : 1;

  const [selectedYear, setSelectedYear] = useState(defaultYearIdx);
  const [selectedChurchId, setSelectedChurchId] = useState('');
  const [presentationMode, setPresentationMode] = useState(false);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [drawerTarget, setDrawerTarget] = useState<{
    pillarCode: string;
    indicatorId: string;
    yearIndex: number;
    accent: string;
  } | null>(null);

  useEffect(() => {
    if (!presentationMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresentationMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentationMode]);

  const dashboardQuery = useQuery({
    queryKey: ['dashboard', selectedYear, selectedChurchId],
    queryFn: () => {
      const params = new URLSearchParams({ yearIndex: String(selectedYear) });
      if (selectedChurchId) params.set('churchId', selectedChurchId);
      return apiRequest<DashboardResponse>(`/api/dashboard?${params.toString()}`);
    },
    enabled: Boolean(session),
  });

  const churchesQuery = useQuery({
    queryKey: ['churches-simple'],
    queryFn: () => apiRequest<{ churches: ChurchItem[] }>('/api/churches'),
    enabled: Boolean(session),
  });

  const mineQuery = useQuery({
    queryKey: ['my-actions'],
    queryFn: () => apiRequest<MineResponse>('/api/actions/mine'),
    enabled: Boolean(session) && !presentationMode,
  });

  if (!session) return null;

  const dash = dashboardQuery.data;
  const churches = churchesQuery.data?.churches ?? [];
  const mine = mineQuery.data;

  const axisColor = resolvedTheme === 'dark' ? '#A3B1C2' : '#56667A';
  const gridColor = resolvedTheme === 'dark' ? '#2A3747' : '#E1E7EE';
  const tooltipBg = resolvedTheme === 'dark' ? '#18222E' : '#FFFFFF';
  const tooltipText = resolvedTheme === 'dark' ? '#F1F5F9' : '#0F172A';
  const barHoverBg = resolvedTheme === 'dark' ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 32, 0.05)';
  const primaryColor = resolvedTheme === 'dark' ? '#6FA8DC' : '#1F4E79';
  const warningColor = resolvedTheme === 'dark' ? '#EAB308' : '#D97706';
  const successColor = resolvedTheme === 'dark' ? '#5CC29D' : '#1F7A53';

  const pillarBarData = (dash?.pillars ?? []).map((p) => ({
    name: p.name.replace(/^\d+\s+/, ''),
    percent: p.averagePercent ?? 0,
    color: resolvedTheme === 'dark' ? p.colorDark : p.colorLight,
    coverage: `${p.calculableItems}/${p.totalItems}`,
  }));

  const statusBarData = dash
    ? [
        { name: 'Ideias', count: dash.actionStatusCounts.IDEA },
        { name: 'Planejado', count: dash.actionStatusCounts.PLANNED },
        { name: 'Andamento', count: dash.actionStatusCounts.IN_PROGRESS },
        { name: 'Aguardando', count: dash.actionStatusCounts.WAITING },
        { name: 'Realizado', count: dash.actionStatusCounts.DONE },
      ]
    : [];

  const dashboardBody = (
    <div className="stack-lg">
      {/* Header & Filters */}
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {presentationMode
              ? `${session.district.systemName} — Distrito ${session.district.name}`
              : `Painel — Distrito ${session.district.name}`}
          </h1>
          <p className="page-subtitle">
            Associação {session.district.association} • Pastor(a): {session.user.name}
            {session.membership.timeInDistrict
              ? ` • ${session.membership.timeInDistrict.label} no distrito`
              : ''}
          </p>
        </div>

        <div className="row-wrap">
          <select
            className="select"
            style={{ width: 'auto', minWidth: 150 }}
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Filtrar painel por ano"
          >
            {[1, 2, 3, 4].map((idx) => (
              <option key={idx} value={idx}>
                Ano {idx} ({initialYear + idx - 1})
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 180 }}
            value={selectedChurchId}
            onChange={(e) => setSelectedChurchId(e.target.value)}
            aria-label="Filtrar painel por igreja"
          >
            <option value="">Todas as igrejas</option>
            {churches.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setPresentationMode((v) => !v)}
          >
            {presentationMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            <span>{presentationMode ? 'Sair da apresentação' : 'Modo apresentação'}</span>
          </button>
        </div>
      </div>

      {!presentationMode && (
        <section className="row-wrap" aria-label="Atalhos rápidos" style={{ gap: 10 }}>
          {isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setQuickActionOpen(true)}
            >
              <Plus size={17} />
              <span>Nova ação rápida</span>
            </button>
          )}
          <Link to="/indicadores" className="btn btn-secondary">
            <LayoutGrid size={17} />
            <span>Ficha Geral (4 anos)</span>
          </Link>
          <Link to="/kanban" className="btn btn-secondary">
            <Kanban size={17} />
            <span>Quadro Kanban</span>
          </Link>
          <Link to="/relatorios" className="btn btn-secondary">
            <FileBarChart2 size={17} />
            <span>Relatórios e PDF</span>
          </Link>
        </section>
      )}

      {!presentationMode && <OnboardingChecklist />}

      {dashboardQuery.isLoading || !dash ? (
        <div className="loading-screen">
          <div className="spinner" aria-hidden="true" />
          <span>Calculando indicadores e gráficos...</span>
        </div>
      ) : (
        <>
          {/* Executive Dual Summary: Execution + Planning Completeness */}
          <section className="card stack-md">
            <div className="row-wrap" style={{ justifyContent: 'space-between', gap: 24, alignItems: 'center' }}>
              <div className="row-wrap" style={{ gap: 20 }}>
                <ProgressRing
                  percent={dash.overallPercent}
                  size={120}
                  strokeWidth={11}
                  color={primaryColor}
                  label={`Progresso geral do Ano ${dash.selectedYearIndex}`}
                />
                <div className="stack-md" style={{ gap: 6 }}>
                  <div className="row-wrap" style={{ gap: 10 }}>
                    <h2 className="card-title" style={{ fontSize: '1.22rem' }}>
                      Ano {dash.selectedYearIndex} ({dash.calendarYear})
                    </h2>
                    <FarolBadge
                      farol={dash.farol}
                      hasGoal={(dash.planningSummary?.itemsWithGoalCount ?? dash.coverage.calculableItems) > 0}
                      calendarYear={dash.calendarYear}
                    />
                  </div>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
                    Execução realizada: <strong>{dash.overallPercent !== null ? `${dash.overallPercent}%` : '—'}</strong>{' '}
                    ({dash.coverage.label}).
                  </p>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                    Ciclo completo ({initialYear}–{initialYear + 3}):{' '}
                    <strong>
                      {dash.cycleAveragePercent !== null ? `${dash.cycleAveragePercent}%` : '—'}
                    </strong>{' '}
                    ({dash.cycleYearsWithData} de 4 anos com meta).
                  </p>
                </div>
              </div>

              {/* Planning completeness KPIs */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(115px, 1fr))',
                  gap: 10,
                  flex: '1 1 320px',
                  maxWidth: 460,
                }}
              >
                <Link
                  to="/indicadores"
                  className="session-item"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '10px 14px', textDecoration: 'none' }}
                >
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Metas definidas</span>
                  <strong style={{ fontSize: '1.25rem', color: primaryColor }}>
                    {dash.planningSummary?.itemsWithGoalCount ?? dash.coverage.calculableItems}
                    <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      /{dash.planningSummary?.totalItems ?? dash.coverage.totalItems}
                    </span>
                  </strong>
                </Link>
                <Link
                  to="/kanban"
                  className="session-item"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '10px 14px', textDecoration: 'none' }}
                >
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Ações no ano</span>
                  <strong style={{ fontSize: '1.25rem', color: 'var(--text)' }}>
                    {dash.planningSummary?.totalActionsPlanned ?? 0}
                    <span style={{ fontSize: '0.78rem', fontWeight: 500, color: successColor }}>
                      {' '}({dash.planningSummary?.totalActionsDone ?? 0} concl.)
                    </span>
                  </strong>
                </Link>
                <Link
                  to="/indicadores"
                  className="session-item"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '10px 14px', textDecoration: 'none' }}
                >
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Ficha iniciada</span>
                  <strong style={{ fontSize: '1.25rem', color: successColor }}>
                    {dash.planningSummary?.planningPercent ?? 0}%
                  </strong>
                </Link>
              </div>
            </div>
          </section>

          {/* 6 Indicator Cards — showing live goals & items directly inside! */}
          <section aria-label="Os 6 indicadores">
            <div className="indicator-cards-grid">
              {dash.pillars.map((pillar) => {
                const accent = resolvedTheme === 'dark' ? pillar.colorDark : pillar.colorLight;
                const activeItems = (pillar.items ?? []).filter(
                  (i) =>
                    i.hasGoal ||
                    (i.totalActionsCount ?? 0) > 0 ||
                    (i.totalProjects ?? 0) > 0 ||
                    (i.totalOccurrences ?? 0) > 0
                );
                const missingCount = Math.max(0, pillar.totalItems - activeItems.length);
                const hasAnyGoal = (pillar.itemsWithGoal ?? pillar.calculableItems) > 0;

                return (
                  <div
                    key={pillar.id}
                    className="indicator-card"
                    style={{ borderTop: `4px solid ${accent}`, justifyContent: 'space-between' }}
                  >
                    <div className="stack-md" style={{ gap: 10 }}>
                      <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <Link
                          to={`/indicadores/${pillar.code}`}
                          style={{ fontWeight: 700, fontSize: '1.02rem', color: 'var(--text)', textDecoration: 'none' }}
                        >
                          {pillar.name}
                        </Link>
                        <strong
                          style={{
                            fontFamily: 'var(--font-heading)',
                            fontSize: '1.12rem',
                            color: accent,
                          }}
                        >
                          {pillar.averagePercent !== null ? `${pillar.averagePercent}%` : '—'}
                        </strong>
                      </div>

                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${pillar.averagePercent ?? 0}%`,
                            backgroundColor: accent,
                          }}
                        />
                      </div>

                      <div className="row-wrap" style={{ justifyContent: 'space-between', fontSize: '0.78rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          <strong>{pillar.itemsWithGoal ?? pillar.calculableItems}</strong> de {pillar.totalItems} metas
                          {(pillar.plannedActionsCount ?? 0) > 0
                            ? ` • ${pillar.doneActionsCount ?? 0}/${pillar.plannedActionsCount} ações`
                            : ''}
                        </span>
                        <FarolBadge
                          farol={pillar.farol}
                          hasGoal={hasAnyGoal}
                          calendarYear={dash.calendarYear}
                        />
                      </div>

                      {/* Live configured items right inside the card! */}
                      {activeItems.length > 0 ? (
                        <div
                          className="stack-md"
                          style={{
                            gap: 6,
                            paddingTop: 6,
                            borderTop: '1px solid var(--border)',
                          }}
                        >
                          {activeItems.slice(0, 3).map((item) => {
                            const previews = item.actionPreviews ?? [];
                            return (
                              <button
                                key={item.indicatorId}
                                type="button"
                                onClick={() =>
                                  setDrawerTarget({
                                    pillarCode: pillar.code,
                                    indicatorId: item.indicatorId,
                                    yearIndex: dash.selectedYearIndex,
                                    accent,
                                  })
                                }
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'stretch',
                                  gap: 3,
                                  fontSize: '0.82rem',
                                  padding: '7px 9px',
                                  borderRadius: 6,
                                  backgroundColor: 'var(--surface-subtle)',
                                  border: '1px solid var(--border)',
                                  color: 'var(--text)',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                                title="Clique para abrir o checklist de projetos e avançar etapas"
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 8,
                                  }}
                                >
                                  <span
                                    style={{
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                      fontWeight: 600,
                                    }}
                                  >
                                    {item.name}
                                  </span>
                                  <span
                                    style={{
                                      whiteSpace: 'nowrap',
                                      color: accent,
                                      fontWeight: 700,
                                      fontSize: '0.76rem',
                                    }}
                                  >
                                    {item.clampedProgressPercent !== null
                                      ? `${Math.round(item.clampedProgressPercent)}%`
                                      : item.targetValue !== null
                                        ? `Meta ${formatMetricValue(item.targetValue, item.measurementType)}`
                                        : `${previews.length} ação(ões)`}
                                  </span>
                                </div>
                                {previews.length > 0 && (
                                  <div
                                    style={{
                                      fontSize: '0.74rem',
                                      color: 'var(--text-secondary)',
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      gap: 6,
                                    }}
                                  >
                                    <span
                                      style={{
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      • {previews[0].title}
                                      {previews.length > 1 ? ` (+${previews.length - 1})` : ''}
                                    </span>
                                    {previews[0].stepsTotal > 0 && (
                                      <span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                                        {previews[0].stepsDone}/{previews[0].stepsTotal} etapas
                                      </span>
                                    )}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                          {activeItems.length > 3 && (
                            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              + {activeItems.length - 3} outro(s) item(ns) planejado(s)
                            </span>
                          )}
                        </div>
                      ) : (
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                          Nenhuma meta definida neste indicador para {dash.calendarYear}.
                        </p>
                      )}
                    </div>

                    <Link
                      to={`/indicadores/${pillar.code}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        color: accent,
                        marginTop: 10,
                        textDecoration: 'none',
                      }}
                    >
                      <span>
                        {missingCount > 0 && activeItems.length > 0
                          ? `Planejar demais ${missingCount} item(ns)`
                          : 'Abrir indicador'}
                      </span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Configured Goals & Actions Summary — immediate visibility of everything the pastor fed in! */}
          {!presentationMode && (
            <section className="card stack-md" aria-label="Metas e ações já alimentadas">
              <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h2 className="card-title">
                    <Target size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    Seu planejamento em Ano {dash.selectedYearIndex} ({dash.calendarYear})
                  </h2>
                  <p className="card-subtitle">
                    Tudo o que você já definiu de metas, ações, obras e encontros aparece aqui com
                    acesso direto.
                  </p>
                </div>
                <Link to="/indicadores" className="btn btn-secondary btn-sm">
                  Ver todos os 27 itens
                </Link>
              </div>

              {(dash.configuredItems?.length ?? 0) === 0 ? (
                <div
                  style={{
                    padding: '20px 14px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border-strong)',
                    textAlign: 'center',
                  }}
                >
                  <p style={{ color: 'var(--text-secondary)', marginBottom: 12 }}>
                    Você ainda não definiu metas ou ações para o Ano {dash.selectedYearIndex} (
                    {dash.calendarYear}).
                  </p>
                  <Link to="/indicadores" className="btn btn-primary btn-sm">
                    Começar pela Ficha Geral (27 itens)
                  </Link>
                </div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Indicador / Item</th>
                        <th>Meta ({dash.calendarYear})</th>
                        <th>Realizado</th>
                        <th>Ações / Atividades</th>
                        <th>Situação</th>
                        <th style={{ textAlign: 'right' }}>Acessar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dash.configuredItems!.map((ci) => (
                        <tr key={ci.indicatorId}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{ci.name}</div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                              {ci.pillarName}
                              {ci.justification ? ` • ${ci.justification}` : ''}
                            </div>
                          </td>
                          <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {ci.targetValue !== null
                              ? formatMetricValue(ci.targetValue, ci.measurementType)
                              : '—'}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {formatMetricValue(ci.currentValue ?? 0, ci.measurementType)}
                            {ci.progressPercent !== null ? ` (${Math.round(ci.progressPercent)}%)` : ''}
                          </td>
                          <td style={{ fontSize: '0.84rem' }}>
                            {ci.measurementType === 'CONSTRUCTION' ? (
                              <span>{ci.totalProjects} obra(s)</span>
                            ) : ci.measurementType === 'RECURRENT' ? (
                              <span>
                                {ci.doneOccurrences}/{ci.totalOccurrences} encontros
                              </span>
                            ) : (ci.actionPreviews?.length ?? 0) > 0 ? (
                              <div className="stack-md" style={{ gap: 2 }}>
                                {ci.actionPreviews!.slice(0, 2).map((ap) => (
                                  <div key={ap.id} style={{ fontSize: '0.8rem' }}>
                                    <strong>{ap.title}</strong>
                                    {ap.stepsTotal > 0 && (
                                      <span style={{ color: 'var(--text-secondary)' }}>
                                        {' '}
                                        ({ap.stepsDone}/{ap.stepsTotal} etapas)
                                      </span>
                                    )}
                                  </div>
                                ))}
                                {ci.actionPreviews!.length > 2 && (
                                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                    +{ci.actionPreviews!.length - 2} outra(s)
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span>
                                {ci.doneActionsCount}/{ci.totalActionsCount} ações
                              </span>
                            )}
                          </td>
                          <td>
                            <FarolBadge
                              farol={ci.farol}
                              hasGoal={ci.hasGoal || (ci.actionPreviews?.length ?? 0) > 0}
                              calendarYear={ci.calendarYear}
                            />
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  setDrawerTarget({
                                    pillarCode: ci.pillarCode,
                                    indicatorId: ci.indicatorId,
                                    yearIndex: ci.yearIndex,
                                    accent: primaryColor,
                                  })
                                }
                              >
                                <ListChecks size={14} />
                                <span>Checklist</span>
                              </button>
                              <Link
                                to={`/indicadores/${ci.pillarCode}/${ci.indicatorId}/ano/${ci.yearIndex}`}
                                className="btn btn-secondary btn-sm"
                              >
                                Abrir
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Charts Section (Recharts, theme-aware + accessible text/numbers) */}
          <section className="charts-grid" aria-label="Gráficos de progresso">
            {/* 1. Barras por indicador */}
            <div className="card stack-md">
              <h3 className="card-title">Progresso por indicador (%)</h3>
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <BarChart data={pillarBarData} margin={{ top: 10, right: 12, left: -10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: axisColor, fontSize: 12 }} unit="%" />
                    <Tooltip
                      cursor={{ fill: barHoverBg }}
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: gridColor,
                        borderRadius: 8,
                        color: tooltipText,
                      }}
                      labelStyle={{ color: tooltipText, fontWeight: 700, marginBottom: 4 }}
                      itemStyle={{ color: tooltipText, fontWeight: 600 }}
                      formatter={(val: number) => [`${val}%`, 'Progresso']}
                    />
                    <Bar dataKey="percent" radius={[6, 6, 0, 0]}>
                      {pillarBarData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. Linha mensal Realizado x Esperado */}
            <div className="card stack-md">
              <h3 className="card-title">
                Evolução mensal — Realizado × Esperado ({dash.calendarYear})
              </h3>
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <LineChart
                    data={dash.monthlySeries}
                    margin={{ top: 10, right: 12, left: -10, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: axisColor, fontSize: 12 }} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: gridColor,
                        borderRadius: 8,
                        color: tooltipText,
                      }}
                      labelStyle={{ color: tooltipText, fontWeight: 700, marginBottom: 4 }}
                      itemStyle={{ fontWeight: 600 }}
                      formatter={(val: number) => `${val}%`}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="expected"
                      name="Esperado (%)"
                      stroke={axisColor}
                      strokeDasharray="5 5"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="realized"
                      name="Realizado (%)"
                      stroke={primaryColor}
                      strokeWidth={3}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 3. Comparação entre os 4 anos */}
            <div className="card stack-md">
              <h3 className="card-title">
                Comparação entre os 4 anos ({initialYear}–{initialYear + 3})
              </h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart
                    data={dash.yearComparison}
                    margin={{ top: 10, right: 12, left: -10, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: axisColor, fontSize: 12 }} unit="%" />
                    <Tooltip
                      cursor={{ fill: barHoverBg }}
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: gridColor,
                        borderRadius: 8,
                        color: tooltipText,
                      }}
                      labelStyle={{ color: tooltipText, fontWeight: 700, marginBottom: 4 }}
                      itemStyle={{ color: tooltipText, fontWeight: 600 }}
                      formatter={(val: number) => [`${val}%`, 'Progresso médio']}
                    />
                    <Bar dataKey="percent" name="Progresso (%)" fill={primaryColor} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4. Situação das ações */}
            <div className="card stack-md">
              <h3 className="card-title">Situação das ações ({dash.calendarYear})</h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart
                    data={statusBarData}
                    margin={{ top: 10, right: 12, left: -10, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <Tooltip
                      cursor={{ fill: barHoverBg }}
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: gridColor,
                        borderRadius: 8,
                        color: tooltipText,
                      }}
                      labelStyle={{ color: tooltipText, fontWeight: 700, marginBottom: 4 }}
                      itemStyle={{ color: tooltipText, fontWeight: 600 }}
                    />
                    <Bar dataKey="count" name="Ações" fill={successColor} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* 5. Contribuição por igreja */}
          {dash.churchContributions.length > 0 && (
            <section className="card stack-md">
              <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="card-title">Contribuição por igreja ({dash.calendarYear})</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Considera ações planejadas, em andamento e avanço real das etapas/concluídas
                </span>
              </div>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart
                    data={dash.churchContributions}
                    margin={{ top: 10, right: 12, left: -10, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="churchName" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <Tooltip
                      cursor={{ fill: barHoverBg }}
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: gridColor,
                        borderRadius: 8,
                        color: tooltipText,
                      }}
                      labelStyle={{ color: tooltipText, fontWeight: 700, marginBottom: 4 }}
                      itemStyle={{ fontWeight: 600 }}
                    />
                    <Legend />
                    <Bar dataKey="totalActions" name="Ações planejadas" fill={primaryColor} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="inProgressActions" name="Em andamento" fill={warningColor} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="effectiveDoneActions" name="Realizadas / Avanço" fill={successColor} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Actionable panels (hidden in Presentation Mode to keep private/personal focus clean) */}
          {!presentationMode && (
            <section className="charts-grid">
              {/* Minha semana */}
              <div className="card stack-md">
                <div className="row-wrap" style={{ gap: 8 }}>
                  <CalendarClock size={19} color="var(--primary)" aria-hidden="true" />
                  <h2 className="card-title">Minha semana</h2>
                </div>

                {dash.myWeek.overdueActions.length === 0 &&
                dash.myWeek.upcomingActions.length === 0 &&
                (mine?.actions.length ?? 0) === 0 &&
                (mine?.pendingChecklist.length ?? 0) === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    Nenhuma ação atrasada ou prevista para os próximos 14 dias.
                  </p>
                ) : (
                  <div className="stack-md" style={{ gap: 10 }}>
                    {dash.myWeek.overdueActions.map((a) => (
                      <Link
                        key={`od-${a.id}`}
                        to={`/indicadores/${a.pillarCode}/${a.indicatorId}/ano/${a.yearIndex}`}
                        className="session-item"
                        style={{ textDecoration: 'none', color: 'var(--text)', borderLeft: '3px solid var(--danger)' }}
                      >
                        <div>
                          <strong>{a.title}</strong>
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {a.indicatorName} • Prevista em {formatDateBR(a.startDate)}
                          </div>
                        </div>
                        <span className="badge" style={{ color: 'var(--danger)' }}>
                          Atrasada
                        </span>
                      </Link>
                    ))}

                    {dash.myWeek.upcomingActions.map((a) => (
                      <Link
                        key={`up-${a.id}`}
                        to={`/indicadores/${a.pillarCode}/${a.indicatorId}/ano/${a.yearIndex}`}
                        className="session-item"
                        style={{ textDecoration: 'none', color: 'var(--text)' }}
                      >
                        <div>
                          <strong>{a.title}</strong>
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {a.indicatorName} • {formatDateBR(a.startDate)}
                          </div>
                        </div>
                        <span className="badge badge-primary">{ACTION_STATUS_LABELS[a.status]}</span>
                      </Link>
                    ))}

                    {mine?.pendingChecklist.slice(0, 4).map((c) => (
                      <Link
                        key={`chk-${c.id}`}
                        to={`/indicadores/${c.pillarCode}/${c.indicatorId}/ano/${c.yearIndex}`}
                        className="session-item"
                        style={{ textDecoration: 'none', color: 'var(--text)' }}
                      >
                        <div>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            <CheckSquare size={14} color="var(--warning)" />
                            <strong>{c.title}</strong>
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            Ação: {c.actionTitle}
                          </div>
                        </div>
                        <span className="badge" style={{ color: 'var(--warning)' }}>
                          Pendência
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Precisa de atenção */}
              <div className="card stack-md">
                <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <AlertTriangle size={19} color="var(--warning)" aria-hidden="true" />
                      <h2 className="card-title">Precisa de atenção ({dash.needsAttention.length})</h2>
                    </div>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                      Itens atrasados ou ainda não iniciados em {dash.calendarYear} (os já planejados saem desta lista automaticamente).
                    </p>
                  </div>
                </div>

                {dash.needsAttention.length === 0 ? (
                  <p style={{ color: 'var(--success)', fontSize: '0.9rem', fontWeight: 600 }}>
                    Todos os itens ativos estão com metas e ações encaminhadas!
                  </p>
                ) : (
                  <div className="stack-md" style={{ gap: 8, maxHeight: 320, overflowY: 'auto' }}>
                    {dash.needsAttention.slice(0, 12).map((item) => (
                      <Link
                        key={item.indicatorId}
                        to={`/indicadores/${item.pillarCode}/${item.indicatorId}/ano/${item.yearIndex}`}
                        className="session-item"
                        style={{ padding: '10px 12px', textDecoration: 'none', color: 'var(--text)' }}
                      >
                        <strong style={{ fontSize: '0.9rem' }}>{item.name}</strong>
                        <div className="row-wrap" style={{ gap: 6 }}>
                          {item.reasons.map((r) => (
                            <span
                              key={r}
                              className="badge"
                              style={{
                                color:
                                  r === 'No vermelho'
                                    ? 'var(--danger)'
                                    : r === 'Falta ação'
                                      ? 'var(--warning)'
                                      : 'var(--text-secondary)',
                              }}
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {!presentationMode && (canInstall || isIosSafari || isInstalled) && (
            <section className="card row-wrap" style={{ justifyContent: 'space-between' }}>
              <div className="row-wrap" style={{ gap: 12 }}>
                <Smartphone size={22} color="var(--primary)" aria-hidden="true" />
                <div>
                  <h2 className="card-title" style={{ fontSize: '1rem' }}>
                    {isInstalled
                      ? 'Aplicativo instalado neste dispositivo'
                      : 'Instale no celular ou computador'}
                  </h2>
                  <p className="card-subtitle">
                    {isInstalled
                      ? 'Você já está usando o Igreja em Crescimento em modo aplicativo.'
                      : isIosSafari
                        ? 'No iPhone/iPad (Safari), toque em Compartilhar → "Adicionar à Tela de Início".'
                        : 'Acesse rapidamente em tela cheia como aplicativo nativo.'}
                  </p>
                </div>
              </div>
              {canInstall && (
                <button type="button" className="btn btn-primary" onClick={promptInstall}>
                  <Download size={18} aria-hidden="true" />
                  <span>Instalar agora</span>
                </button>
              )}
            </section>
          )}
        </>
      )}
      {quickActionOpen && isAdmin && (
        <QuickActionLauncher
          defaultYearIndex={selectedYear}
          onClose={() => setQuickActionOpen(false)}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          }}
        />
      )}

      {drawerTarget && (
        <ProjectChecklistDrawer
          pillarCode={drawerTarget.pillarCode}
          indicatorId={drawerTarget.indicatorId}
          yearIndex={drawerTarget.yearIndex}
          accentColor={drawerTarget.accent}
          onClose={() => setDrawerTarget(null)}
        />
      )}
    </div>
  );

  if (presentationMode) {
    return (
      <div className="presentation-overlay" role="region" aria-label="Modo apresentação">
        <div style={{ maxWidth: 1280, margin: '0 auto' }}>{dashboardBody}</div>
      </div>
    );
  }

  return dashboardBody;
}
