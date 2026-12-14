import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Plus, Save, Target, Trash2 } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateBR } from '../lib/format';
import type {
  ActionDetail,
  DistrictMemberBrief,
  MeasurementType,
  NumberMode,
} from '../lib/indicators';
import type { ChurchItem } from '../pages/ChurchesPage';
import { FarolBadge, ProgressRing, type TrafficLight } from './ProgressRing';

export interface ItemProgressData {
  calculable: boolean;
  warning: string | null;
  rawProgressPercent: number | null;
  clampedProgressPercent: number | null;
  realGrowthPercent: number | null;
  currentValue: number | null;
  targetValue: number | null;
  expectedPercentByNow: number | null;
  farol: TrafficLight;
  weight: number;
}

interface GoalResponse {
  indicatorId: string;
  pillarCode: string;
  isFinancePillar: boolean;
  measurementType: MeasurementType;
  numberMode: NumberMode | null;
  yearIndex: number;
  calendarYear: number;
  goal: {
    id: string;
    baselineValue: number | null;
    baselineSource: string | null;
    previousPeriodValue: number | null;
    targetValue: number | null;
    justification: string | null;
    weight: number;
    monitorUserId: string | null;
    monitorUserName: string | null;
    monitorName: string | null;
    monitorFrequency: string | null;
    resourcesNeeded: string | null;
    obstacles: string | null;
    planB: string | null;
    whatIsMissing: string | null;
    proofMethod: string | null;
    churchTargets: Array<{ churchId: string; churchName: string; targetValue: number }>;
    milestones: Array<{ month: number; label: string; expectedValue: number }>;
    strategies: Array<{
      id: string;
      title: string;
      description: string | null;
      actions: Array<{ id: string; title: string; status: string }>;
    }>;
    entries: Array<{
      id: string;
      churchId: string | null;
      churchName: string | null;
      entryDate: string;
      value: number;
      note: string | null;
      authorName: string;
      createdAt: string;
    }>;
  } | null;
}

interface ItemGoalSectionProps {
  indicatorId: string;
  yearIndex: number;
  calendarYear: number;
  accentColor: string;
  isAdmin: boolean;
  progress: ItemProgressData;
  actions: ActionDetail[];
  churches: ChurchItem[];
  members: DistrictMemberBrief[];
  onUpdated: () => Promise<void>;
}

export function ItemGoalSection({
  indicatorId,
  yearIndex,
  calendarYear,
  accentColor,
  isAdmin,
  progress,
  actions,
  churches,
  members,
  onUpdated,
}: ItemGoalSectionProps) {
  const queryClient = useQueryClient();

  const goalQuery = useQuery({
    queryKey: ['item-goal', indicatorId, yearIndex],
    queryFn: () => apiRequest<GoalResponse>(`/api/goals/${indicatorId}/years/${yearIndex}`),
  });

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  // Goal form fields
  const [baselineValue, setBaselineValue] = useState('');
  const [baselineSource, setBaselineSource] = useState('');
  const [previousPeriodValue, setPreviousPeriodValue] = useState('');
  const [targetValue, setTargetValue] = useState('');
  const [justification, setJustification] = useState('');
  const [monitorUserId, setMonitorUserId] = useState('');
  const [monitorFrequency, setMonitorFrequency] = useState('');
  const [resourcesNeeded, setResourcesNeeded] = useState('');
  const [obstacles, setObstacles] = useState('');
  const [planB, setPlanB] = useState('');
  const [whatIsMissing, setWhatIsMissing] = useState('');
  const [proofMethod, setProofMethod] = useState('');
  const [strategies, setStrategies] = useState<
    Array<{ title: string; description: string; actionIds: string[] }>
  >([]);
  const [churchTargets, setChurchTargets] = useState<Record<string, string>>({});
  const [savingGoal, setSavingGoal] = useState(false);

  // New entry form
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryChurchId, setEntryChurchId] = useState('');
  const [entryValue, setEntryValue] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  const data = goalQuery.data;
  const g = data?.goal;

  useEffect(() => {
    if (!data) return;
    setBaselineValue(g?.baselineValue !== null && g?.baselineValue !== undefined ? String(g.baselineValue) : '');
    setBaselineSource(g?.baselineSource || '');
    setPreviousPeriodValue(
      g?.previousPeriodValue !== null && g?.previousPeriodValue !== undefined
        ? String(g.previousPeriodValue)
        : ''
    );
    setTargetValue(g?.targetValue !== null && g?.targetValue !== undefined ? String(g.targetValue) : '');
    setJustification(g?.justification || '');
    setMonitorUserId(g?.monitorUserId || '');
    setMonitorFrequency(g?.monitorFrequency || '');
    setResourcesNeeded(g?.resourcesNeeded || '');
    setObstacles(g?.obstacles || '');
    setPlanB(g?.planB || '');
    setWhatIsMissing(g?.whatIsMissing || '');
    setProofMethod(g?.proofMethod || '');
    setStrategies(
      (g?.strategies ?? []).map((s) => ({
        title: s.title,
        description: s.description || '',
        actionIds: s.actions.map((a) => a.id),
      }))
    );
    const map: Record<string, string> = {};
    for (const ct of g?.churchTargets ?? []) {
      map[ct.churchId] = String(ct.targetValue);
    }
    setChurchTargets(map);
  }, [data, g]);

  async function handleQuickSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    setSavingGoal(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/goals/${indicatorId}/years/${yearIndex}/quick-target`, {
        method: 'PATCH',
        body: {
          targetValue: targetValue.trim() !== '' ? Number(targetValue) : null,
          ...(data?.measurementType !== 'PERCENTAGE' && baselineValue.trim() !== ''
            ? { baselineValue: Number(baselineValue) }
            : {}),
          justification: justification.trim() || null,
        },
      });
      setFeedback({ type: 'success', text: 'Meta salva! Progresso e Painel Início atualizados.' });
      await queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar meta.',
      });
    } finally {
      setSavingGoal(false);
    }
  }

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    setSavingGoal(true);
    setFeedback(null);
    try {
      const parsedChurchTargets = Object.entries(churchTargets)
        .filter(([, val]) => val.trim() !== '')
        .map(([churchId, val]) => ({ churchId, targetValue: Number(val) }));

      await apiRequest(`/api/goals/${indicatorId}/years/${yearIndex}`, {
        method: 'PUT',
        body: {
          baselineValue: baselineValue.trim() !== '' ? Number(baselineValue) : null,
          baselineSource: baselineSource || null,
          previousPeriodValue:
            previousPeriodValue.trim() !== '' ? Number(previousPeriodValue) : null,
          targetValue: targetValue.trim() !== '' ? Number(targetValue) : null,
          justification: justification || null,
          monitorUserId: monitorUserId || null,
          monitorFrequency: monitorFrequency || null,
          resourcesNeeded: resourcesNeeded || null,
          obstacles: obstacles || null,
          planB: planB || null,
          whatIsMissing: whatIsMissing || null,
          proofMethod: proofMethod || null,
          churchTargets: parsedChurchTargets,
          strategies: strategies
            .filter((s) => s.title.trim())
            .map((s) => ({
              title: s.title.trim(),
              description: s.description.trim() || null,
              actionIds: s.actionIds,
            })),
        },
      });
      setShowAdvanced(false);
      setFeedback({ type: 'success', text: 'Meta e plano estratégico salvos.' });
      await queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar meta.',
      });
    } finally {
      setSavingGoal(false);
    }
  }

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    if (entryValue.trim() === '') return;
    setSavingEntry(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/goals/${indicatorId}/years/${yearIndex}/entries`, {
        method: 'POST',
        body: {
          churchId: entryChurchId || null,
          entryDate,
          value: Number(entryValue),
          note: entryNote || null,
        },
      });
      setEntryValue('');
      setEntryNote('');
      setFeedback({ type: 'success', text: 'Lançamento registrado e progresso recalculado.' });
      await queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao registrar lançamento.',
      });
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleDeleteEntry(entryId: string) {
    setFeedback(null);
    try {
      await apiRequest(`/api/goals/entries/${entryId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao remover lançamento.',
      });
    }
  }

  const isNumericOrPercentage =
    data?.measurementType === 'NUMBER' || data?.measurementType === 'PERCENTAGE';

  const churchSplitSum = Object.values(churchTargets)
    .filter((v) => v.trim() !== '')
    .reduce((acc, v) => acc + Number(v || 0), 0);

  const nonCancelledActionsCount = actions.filter(
    (a) => !a.deletedAt && a.status !== 'CANCELLED'
  ).length;
  const isActionsType = data?.measurementType === 'ACTIONS';

  async function handleUseAutoMeta() {
    setSavingGoal(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/goals/${indicatorId}/years/${yearIndex}/quick-target`, {
        method: 'PATCH',
        body: { targetValue: null },
      });
      setTargetValue('');
      setFeedback({
        type: 'success',
        text: 'Meta automática ativada! Agora ela acompanha automaticamente as ações que você cadastrar.',
      });
      await queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao ativar meta automática.',
      });
    } finally {
      setSavingGoal(false);
    }
  }

  return (
    <section className="card stack-md">
      <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="row-wrap" style={{ gap: 16 }}>
          <ProgressRing
            percent={progress.rawProgressPercent}
            size={92}
            strokeWidth={9}
            color={accentColor}
            label="Progresso do item"
          />
          <div className="stack-md" style={{ gap: 6 }}>
            <div className="row-wrap" style={{ gap: 8 }}>
              <h2 className="card-title">
                <Target size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Meta e Progresso — Ano {yearIndex} ({calendarYear})
              </h2>
              <FarolBadge
                farol={progress.farol}
                hasGoal={progress.targetValue !== null || progress.calculable}
                calendarYear={calendarYear}
              />
            </div>

            {progress.warning ? (
              <p style={{ fontSize: '0.88rem', color: 'var(--warning)', fontWeight: 600 }}>
                Aviso: {progress.warning} (item fora da média geral até definir meta/base).
              </p>
            ) : (
              <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                Realizado: <strong>{progress.currentValue ?? 0}</strong>
                {progress.targetValue !== null ? (
                  <>
                    {' '}
                    • Meta:{' '}
                    <strong>
                      {progress.targetValue}
                      {data?.measurementType === 'PERCENTAGE' ? '%' : ''}
                    </strong>
                  </>
                ) : null}
                {progress.realGrowthPercent !== null ? (
                  <>
                    {' '}
                    • Crescimento real: <strong>{progress.realGrowthPercent}%</strong>
                  </>
                ) : null}
              </p>
            )}

            <div className="progress-track" style={{ maxWidth: 320 }}>
              <div
                className="progress-fill"
                style={{
                  width: `${progress.clampedProgressPercent ?? 0}%`,
                  backgroundColor: accentColor,
                }}
              />
            </div>

            {progress.targetValue !== null &&
              data?.measurementType === 'ACTIONS' &&
              actions.filter((a) => a.status !== 'CANCELLED').length === 0 && (
                <p style={{ fontSize: '0.82rem', color: 'var(--primary)', fontWeight: 500 }}>
                  Meta salva! Próximo passo: cadastre ações em &ldquo;+ Nova ação&rdquo; para
                  planejar como alcançar este alvo.
                </p>
              )}
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
          >
            <span>{showAdvanced ? 'Recolher detalhes estratégicos' : 'Plano estratégico (opcional)'}</span>
            {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        )}
      </div>

      {/* Inline 1-row Quick Goal Form (always ready, 0 extra clicks!) */}
      {isAdmin && !showAdvanced && (
        <form
          onSubmit={handleQuickSaveGoal}
          className={`quick-goal-row ${isNumericOrPercentage ? 'with-base' : ''}`}
        >
          <div className="field" style={{ gap: 4 }}>
            <label htmlFor="quick-goal-target" style={{ fontSize: '0.82rem' }}>
              {data?.measurementType === 'PERCENTAGE'
                ? 'Meta (%)'
                : isActionsType
                  ? 'Meta fixa (ou deixe vazio = soma das ações)'
                  : 'Meta do ano'}
            </label>
            <input
              id="quick-goal-target"
              type="number"
              step="any"
              min={0}
              className="input"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder={
                data?.measurementType === 'PERCENTAGE'
                  ? 'Ex.: 10'
                  : isActionsType
                    ? `Automática (${nonCancelledActionsCount} ações)`
                    : 'Ex.: 2'
              }
            />
          </div>

          {isNumericOrPercentage && (
            <div className="field" style={{ gap: 4 }}>
              <label htmlFor="quick-goal-base" style={{ fontSize: '0.82rem' }}>
                {data?.measurementType === 'PERCENTAGE' ? 'Base ano ant. (R$)' : 'Linha de base'}
              </label>
              <input
                id="quick-goal-base"
                type="number"
                step="any"
                className="input"
                value={data?.measurementType === 'PERCENTAGE' ? previousPeriodValue : baselineValue}
                onChange={(e) =>
                  data?.measurementType === 'PERCENTAGE'
                    ? setPreviousPeriodValue(e.target.value)
                    : setBaselineValue(e.target.value)
                }
                placeholder="Opcional"
              />
            </div>
          )}

          <div className="field" style={{ gap: 4 }}>
            <label htmlFor="quick-goal-just" style={{ fontSize: '0.82rem' }}>
              Justificativa / resumo (opcional)
            </label>
            <input
              id="quick-goal-just"
              type="text"
              className="input"
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Ex.: Um treinamento por semestre..."
            />
          </div>

          <div className="row-wrap" style={{ gap: 6 }}>
            <button type="submit" className="btn btn-primary" disabled={savingGoal}>
              <Save size={15} />
              <span>{savingGoal ? 'Salvando...' : 'Salvar meta'}</span>
            </button>
            {isActionsType && targetValue.trim() !== '' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={savingGoal}
                onClick={handleUseAutoMeta}
                title="Remover meta fixa para que a meta seja a soma automática das ações cadastradas"
              >
                Usar soma das ações
              </button>
            )}
          </div>
        </form>
      )}

      {feedback && (
        <div
          className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {data?.isFinancePillar && (
        <div className="alert alert-info">
          <span>
            <strong>Privacidade financeira (LGPD):</strong> em Finanças, registre exclusivamente{' '}
            <strong>totais agregados</strong> por igreja ou distrito — nunca nomes nem valores
            individuais de membros.
          </span>
        </div>
      )}

      {/* Goal Summary when advanced editor is closed */}
      {!showAdvanced && g && (g.strategies.length > 0 || g.proofMethod || g.resourcesNeeded || g.obstacles) && (
        <div className="stack-md" style={{ fontSize: '0.88rem', paddingTop: 4 }}>
          {g.strategies.length > 0 && (
            <div>
              <strong>Estratégias definidas:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
                {g.strategies.map((s) => (
                  <li key={s.id}>
                    <strong>{s.title}</strong>
                    {s.description ? ` — ${s.description}` : ''}
                    {s.actions.length > 0 && (
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {' '}
                        (ligada a {s.actions.map((a) => a.title).join(', ')})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {g.proofMethod && (
            <div style={{ color: 'var(--text-secondary)' }}>
              <strong>Comprovação:</strong> {g.proofMethod}
              {g.monitorUserName ? ` • Acompanhado por ${g.monitorUserName}` : ''}
              {g.monitorFrequency ? ` (${g.monitorFrequency})` : ''}
            </div>
          )}
        </div>
      )}

      {/* Optional Advanced Strategic Plan Accordion */}
      {showAdvanced && isAdmin && (
        <form className="form-stack" onSubmit={handleSaveGoal}>
          <hr className="divider" />
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: 0 }}>
            Todos os campos abaixo são opcionais — preencha somente o que ajudar você e sua equipe
            a acompanhar melhor esta meta.
          </p>
          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="goal-target">
                {data?.measurementType === 'PERCENTAGE'
                  ? 'Meta de crescimento-alvo (%)'
                  : 'Meta do ano'}
              </label>
              <input
                id="goal-target"
                type="number"
                step="any"
                min={0}
                className="input"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder={data?.measurementType === 'PERCENTAGE' ? 'Ex.: 12' : 'Ex.: 20'}
              />
            </div>

            {data?.measurementType === 'PERCENTAGE' ? (
              <div className="field">
                <label htmlFor="goal-prev-period">
                  Valor total do mesmo período do ano anterior (R$)
                </label>
                <input
                  id="goal-prev-period"
                  type="number"
                  step="any"
                  min={0}
                  className="input"
                  value={previousPeriodValue}
                  onChange={(e) => setPreviousPeriodValue(e.target.value)}
                  placeholder="Ex.: 100000"
                />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="goal-baseline">Situação atual (linha de base)</label>
                <input
                  id="goal-baseline"
                  type="number"
                  step="any"
                  className="input"
                  value={baselineValue}
                  onChange={(e) => setBaselineValue(e.target.value)}
                  placeholder="Ex.: 10"
                />
              </div>
            )}
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="goal-source">Fonte do dado</label>
              <input
                id="goal-source"
                type="text"
                className="input"
                value={baselineSource}
                onChange={(e) => setBaselineSource(e.target.value)}
                placeholder="Ex.: ACMS / Secretaria / Relatório da Tesouraria"
              />
            </div>
            <div className="field">
              <label htmlFor="goal-proof">Como o resultado será comprovado?</label>
              <input
                id="goal-proof"
                type="text"
                className="input"
                value={proofMethod}
                onChange={(e) => setProofMethod(e.target.value)}
                placeholder="Ex.: Relatório trimestral ACMS / Ata da comissão"
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="goal-just">Justificativa da meta</label>
            <textarea
              id="goal-just"
              rows={2}
              className="textarea"
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="goal-monitor">Quem acompanha?</label>
              <select
                id="goal-monitor"
                className="select"
                value={monitorUserId}
                onChange={(e) => setMonitorUserId(e.target.value)}
              >
                <option value="">Selecionar usuário...</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="goal-freq">Com que frequência?</label>
              <input
                id="goal-freq"
                type="text"
                className="input"
                value={monitorFrequency}
                onChange={(e) => setMonitorFrequency(e.target.value)}
                placeholder="Ex.: Mensal / Quinzenal / Trimestral"
              />
            </div>
          </div>

          {/* Strategies linked to actions */}
          <div className="field">
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <label>Como vamos alcançar — Estratégias ligadas a ações</label>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  setStrategies((prev) => [...prev, { title: '', description: '', actionIds: [] }])
                }
              >
                <Plus size={14} /> Estratégia
              </button>
            </div>
            {strategies.map((st, idx) => (
              <div key={idx} className="session-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div className="row-wrap">
                  <input
                    type="text"
                    className="input"
                    style={{ flex: 1 }}
                    placeholder="Estratégia (ex.: Campanha de assinatura MANÁ nos PGs)"
                    value={st.title}
                    onChange={(e) =>
                      setStrategies((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setStrategies((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remover estratégia"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                {actions.length > 0 && (
                  <div className="chip-grid">
                    {actions
                      .filter((a) => !a.deletedAt)
                      .map((act) => {
                        const linked = st.actionIds.includes(act.id);
                        return (
                          <button
                            key={act.id}
                            type="button"
                            className={`chip-toggle ${linked ? 'selected' : ''}`}
                            onClick={() =>
                              setStrategies((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        actionIds: linked
                                          ? item.actionIds.filter((id) => id !== act.id)
                                          : [...item.actionIds, act.id],
                                      }
                                    : item
                                )
                              )
                            }
                          >
                            {act.title}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Church target split */}
          {churches.length > 0 && (
            <div className="field">
              <label>
                Parte de cada igreja na meta{' '}
                {data?.measurementType === 'NUMBER' && targetValue
                  ? `(soma atual: ${churchSplitSum} / meta total: ${targetValue})`
                  : '(opcional)'}
              </label>
              <div className="form-grid form-grid-2">
                {churches.map((ch) => (
                  <div key={ch.id} className="row-wrap" style={{ gap: 8 }}>
                    <span style={{ flex: 1, fontSize: '0.88rem' }}>{ch.name}</span>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      className="input"
                      style={{ width: 110 }}
                      value={churchTargets[ch.id] ?? ''}
                      onChange={(e) =>
                        setChurchTargets((prev) => ({ ...prev, [ch.id]: e.target.value }))
                      }
                      placeholder="0"
                      aria-label={`Meta da igreja ${ch.name}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="goal-res">Recursos necessários</label>
              <input
                id="goal-res"
                type="text"
                className="input"
                value={resourcesNeeded}
                onChange={(e) => setResourcesNeeded(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="goal-missing">O que falta para dar certo?</label>
              <input
                id="goal-missing"
                type="text"
                className="input"
                value={whatIsMissing}
                onChange={(e) => setWhatIsMissing(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="goal-obs">Obstáculos</label>
              <input
                id="goal-obs"
                type="text"
                className="input"
                value={obstacles}
                onChange={(e) => setObstacles(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="goal-planb">Plano B</label>
              <input
                id="goal-planb"
                type="text"
                className="input"
                value={planB}
                onChange={(e) => setPlanB(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={savingGoal}>
              <Save size={16} />
              <span>{savingGoal ? 'Salvando meta...' : 'Salvar meta e plano estratégico'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Lançamentos (Entries) */}
      {isNumericOrPercentage && (
        <div className="stack-md">
          <hr className="divider" />
          <h3 className="card-title" style={{ fontSize: '1rem' }}>
            Lançamentos ({g?.entries.length ?? 0})
          </h3>

          {isAdmin && (
            <form className="inline-item-row" onSubmit={handleAddEntry}>
              <input
                type="date"
                className="input"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
                aria-label="Data do lançamento"
              />
              <select
                className="select"
                value={entryChurchId}
                onChange={(e) => setEntryChurchId(e.target.value)}
                aria-label="Igreja do lançamento"
              >
                <option value="">Distrito (geral)</option>
                {churches.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="any"
                className="input"
                value={entryValue}
                onChange={(e) => setEntryValue(e.target.value)}
                placeholder={data?.measurementType === 'PERCENTAGE' ? 'Total período (R$)' : 'Valor'}
                required
                aria-label="Valor do lançamento"
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingEntry}>
                {savingEntry ? '...' : 'Lançar'}
              </button>
              <input
                type="text"
                className="input"
                style={{ gridColumn: '1 / -1' }}
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                placeholder="Observação do lançamento (sem dados individuais em Finanças)"
                aria-label="Observação do lançamento"
              />
            </form>
          )}

          {g && g.entries.length > 0 && (
            <div className="stack-md" style={{ gap: 8 }}>
              {g.entries.map((entry) => (
                <div key={entry.id} className="session-item" style={{ padding: '8px 12px' }}>
                  <div>
                    <strong>
                      {data?.measurementType === 'PERCENTAGE'
                        ? `R$ ${entry.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                        : entry.value.toLocaleString('pt-BR')}
                    </strong>{' '}
                    — {formatDateBR(entry.entryDate)}
                    {entry.churchName ? ` • ${entry.churchName}` : ' • Distrito'}
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Por {entry.authorName}
                      {entry.note ? ` • ${entry.note}` : ''}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDeleteEntry(entry.id)}
                      aria-label="Excluir lançamento"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
