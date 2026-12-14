import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { FarolBadge, type TrafficLight } from '../components/ProgressRing';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ChurchItem } from './ChurchesPage';

interface ReportSummaryResponse {
  district: {
    id: string;
    name: string;
    association: string;
    systemName: string;
    initialYear: number;
  };
  pastorName: string;
  filter: {
    yearIndex: number;
    calendarYear: number;
    month: number | null;
    churchId: string | null;
    churchName: string | null;
    pillarCode: string | null;
  };
  overallPercent: number | null;
  overallFarol: TrafficLight;
  coverageLabel: string;
  pillars: Array<{
    id: string;
    code: string;
    name: string;
    averagePercent: number | null;
    farol: TrafficLight;
    items: Array<{
      indicatorId: string;
      name: string;
      years: Array<{
        yearIndex: number;
        calendarYear: number;
        progressPercent: number | null;
        farol: TrafficLight;
        compactText: string;
      }>;
    }>;
  }>;
  annualReviews: Array<{
    yearIndex: number;
    calendarYear: number;
    completed: boolean;
    reviewDate: string | null;
  }>;
  churchesSummary: Array<{
    id: string;
    name: string;
    city: string;
    memberCount: number;
    totalActions: number;
    doneActions: number;
    entriesTotal: number;
  }>;
}

const MONTHS = [
  { value: '', label: 'Ano inteiro (Relatório Anual)' },
  { value: '1', label: 'Janeiro' },
  { value: '2', label: 'Fevereiro' },
  { value: '3', label: 'Março' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Maio' },
  { value: '6', label: 'Junho' },
  { value: '7', label: 'Julho' },
  { value: '8', label: 'Agosto' },
  { value: '9', label: 'Setembro' },
  { value: '10', label: 'Outubro' },
  { value: '11', label: 'Novembro' },
  { value: '12', label: 'Dezembro' },
];

export function ReportsPage() {
  const { session } = useAuth();
  const initialYear = session?.district.initialYear ?? 2027;

  const [yearIndex, setYearIndex] = useState(1);
  const [month, setMonth] = useState('');
  const [churchId, setChurchId] = useState('');
  const [pillarCode, setPillarCode] = useState('');

  const churchesQuery = useQuery({
    queryKey: ['churches-simple'],
    queryFn: () => apiRequest<{ churches: ChurchItem[] }>('/api/churches'),
  });

  const qs = new URLSearchParams();
  qs.set('yearIndex', String(yearIndex));
  if (month) qs.set('month', month);
  if (churchId) qs.set('churchId', churchId);
  if (pillarCode) qs.set('pillarCode', pillarCode);

  const summaryQuery = useQuery({
    queryKey: ['reports-summary', yearIndex, month, churchId, pillarCode],
    queryFn: () => apiRequest<ReportSummaryResponse>(`/api/reports/summary?${qs.toString()}`),
  });

  const data = summaryQuery.data;
  const churches = churchesQuery.data?.churches ?? [];

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Relatórios e Ficha Oficial</h1>
          <p className="page-subtitle">
            Exporte a ficha &ldquo;Igreja em Crescimento&rdquo; (6 blocos × 4 anos) em PDF sempre em
            tema claro ou gere relatórios mensais e anuais em PDF e Excel (.xlsx).
          </p>
        </div>
      </div>

      {/* Official 6x4 Sheet Card */}
      <section className="card stack-md">
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row-wrap" style={{ gap: 12 }}>
            <Printer size={24} color="var(--brand-primary)" />
            <div>
              <h2 className="card-title">
                Ficha &ldquo;{session?.district.systemName}&rdquo; — 4 Anos (PDF Oficial)
              </h2>
              <p className="card-subtitle">
                Layout oficial dos 6 indicadores × 4 anos ({initialYear}–{initialYear + 3}) +
                acompanhamento anual do pastor e do campo, sempre em tema claro pronto para
                impressão.
              </p>
            </div>
          </div>
          <a
            href="/api/reports/sheet.pdf"
            download
            className="btn btn-primary"
          >
            <Download size={17} />
            <span>Baixar Ficha 4 Anos (PDF)</span>
          </a>
        </div>
      </section>

      {/* Period Filters & Downloads */}
      <section className="card stack-md">
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="card-title">Relatório Mensal / Anual por Indicador e Igreja</h2>
            <p className="card-subtitle">
              Filtre o período desejado, confira a prévia abaixo e baixe em PDF ou Excel.
            </p>
          </div>
          <div className="row-wrap">
            <a
              href={`/api/reports/period.pdf?${qs.toString()}`}
              download
              className="btn btn-secondary"
            >
              <FileText size={16} />
              <span>Exportar PDF</span>
            </a>
            <a
              href={`/api/reports/period.xlsx?${qs.toString()}`}
              download
              className="btn btn-primary"
            >
              <FileSpreadsheet size={16} />
              <span>Exportar Excel (.xlsx)</span>
            </a>
          </div>
        </div>

        <div className="kanban-filters">
          <select
            className="select"
            value={yearIndex}
            onChange={(e) => setYearIndex(Number(e.target.value))}
            aria-label="Selecionar ano do relatório"
          >
            {[1, 2, 3, 4].map((yi) => (
              <option key={yi} value={yi}>
                Ano {yi} ({initialYear + yi - 1})
              </option>
            ))}
          </select>

          <select
            className="select"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Selecionar mês do relatório"
          >
            {MONTHS.map((m) => (
              <option key={m.value || 'all'} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={churchId}
            onChange={(e) => setChurchId(e.target.value)}
            aria-label="Filtrar relatório por igreja"
          >
            <option value="">Todas as igrejas</option>
            {churches.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={pillarCode}
            onChange={(e) => setPillarCode(e.target.value)}
            aria-label="Filtrar relatório por indicador"
          >
            <option value="">Todos os 6 indicadores</option>
            <option value="01-lideranca">01 Liderança</option>
            <option value="02-construcao">02 Construção</option>
            <option value="03-financas">03 Finanças</option>
            <option value="04-relacionamento">04 Relacionamento</option>
            <option value="05-novas-geracoes">05 Novas Gerações</option>
            <option value="06-missionarios">06 Missionários</option>
          </select>
        </div>
      </section>

      {/* Live Preview matching exports */}
      {summaryQuery.isLoading || !data ? (
        <div className="loading-screen">
          <div className="spinner" aria-hidden="true" />
          <span>Preparando prévia do relatório...</span>
        </div>
      ) : (
        <section className="card stack-md">
          <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 className="card-title">
                Prévia dos Dados — Ano {data.filter.yearIndex} ({data.filter.calendarYear})
              </h3>
              <p className="card-subtitle">
                Progresso geral:{' '}
                <strong>
                  {data.overallPercent !== null ? `${Math.round(data.overallPercent)}%` : 'Sem dados'}
                </strong>{' '}
                • {data.coverageLabel}
              </p>
            </div>
            <FarolBadge
              farol={data.overallFarol}
              hasGoal={data.overallPercent !== null}
              calendarYear={data.filter.calendarYear}
            />
          </div>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 240 }}>Item da Ficha</th>
                  <th className="cell-num" style={{ minWidth: 115 }}>
                    Ano 1 ({initialYear})
                  </th>
                  <th className="cell-num" style={{ minWidth: 115 }}>
                    Ano 2 ({initialYear + 1})
                  </th>
                  <th className="cell-num" style={{ minWidth: 115 }}>
                    Ano 3 ({initialYear + 2})
                  </th>
                  <th className="cell-num" style={{ minWidth: 115 }}>
                    Ano 4 ({initialYear + 3})
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.pillars.map((pillar) => (
                  <Fragment key={pillar.id}>
                    <tr className="table-group-row">
                      <td colSpan={5}>
                        <div
                          className="row-wrap"
                          style={{ justifyContent: 'space-between', alignItems: 'center' }}
                        >
                          <span>{pillar.name}</span>
                          <span className="badge badge-primary">
                            {pillar.averagePercent !== null
                              ? `${Math.round(pillar.averagePercent)}% no Ano ${data.filter.yearIndex}`
                              : 'Sem metas no ano'}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {pillar.items.map((item) => (
                      <tr key={item.indicatorId}>
                        <td style={{ fontWeight: 500 }}>{item.name}</td>
                        {item.years.map((cell) => {
                          const isBlank =
                            cell.compactText === '—' || cell.compactText === '___ %';
                          const isSelectedCol = cell.yearIndex === yearIndex;
                          return (
                            <td
                              key={cell.yearIndex}
                              className={`cell-num ${
                                !isBlank && isSelectedCol
                                  ? 'cell-highlight'
                                  : isBlank
                                    ? 'cell-muted'
                                    : ''
                              }`}
                            >
                              {cell.compactText}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
