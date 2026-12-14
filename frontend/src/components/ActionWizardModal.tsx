import React, { useEffect, useState } from 'react';
import { AlertCircle, Plus, Save, Trash2, X } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  centsToInput,
  parseCurrencyToCents,
  type ActionDetail,
  type ActionStatus,
  type DistrictMemberBrief,
  type DurationUnit,
  type MinistryAreaItem,
} from '../lib/indicators';
import type { ChurchItem } from '../pages/ChurchesPage';

interface ActionWizardModalProps {
  indicatorId: string;
  indicatorName: string;
  yearIndex: number;
  calendarYear: number;
  editingAction: ActionDetail | null;
  ministryAreas: MinistryAreaItem[];
  churches: ChurchItem[];
  members: DistrictMemberBrief[];
  onClose: () => void;
  onSaved: () => void;
}

interface WizardStepRow {
  title: string;
  responsibleName: string;
  dueDate: string;
  completed: boolean;
}

interface WizardChecklistRow {
  title: string;
  responsibleUserId: string;
  responsibleExternalName: string;
  dueDate: string;
  resolved: boolean;
}

interface WizardFormState {
  title: string;
  status: ActionStatus;
  isTemplate: boolean;
  ministryAreaId: string;
  targetAudience: string;
  expectedPeople: string;
  participatingChurchIds: string[];
  startDate: string;
  endDate: string;
  isDateConfirmed: boolean;
  startTime: string;
  recurrenceNote: string;
  churchId: string;
  customLocation: string;
  address: string;
  onlineLink: string;
  responsibleUserId: string;
  responsibleExternalName: string;
  assignedUserIds: string[];
  externalTeam: string;
  guestName: string;
  durationValue: string;
  durationUnit: DurationUnit;
  objective: string;
  expectedResult: string;
  steps: WizardStepRow[];
  budgetPlanned: string;
  budgetSpent: string;
  materials: string;
  fundingSource: string;
  checklistItems: WizardChecklistRow[];
  risksObstacles: string;
  planB: string;
  observations: string;
}

function emptyState(): WizardFormState {
  return {
    title: '',
    status: 'IDEA',
    isTemplate: false,
    ministryAreaId: '',
    targetAudience: '',
    expectedPeople: '',
    participatingChurchIds: [],
    startDate: '',
    endDate: '',
    isDateConfirmed: false,
    startTime: '',
    recurrenceNote: '',
    churchId: '',
    customLocation: '',
    address: '',
    onlineLink: '',
    responsibleUserId: '',
    responsibleExternalName: '',
    assignedUserIds: [],
    externalTeam: '',
    guestName: '',
    durationValue: '',
    durationUnit: 'HOURS',
    objective: '',
    expectedResult: '',
    steps: [],
    budgetPlanned: '',
    budgetSpent: '',
    materials: '',
    fundingSource: '',
    checklistItems: [],
    risksObstacles: '',
    planB: '',
    observations: '',
  };
}

function fromAction(a: ActionDetail): WizardFormState {
  return {
    title: a.title,
    status: a.status,
    isTemplate: a.isTemplate,
    ministryAreaId: a.ministryAreaId || '',
    targetAudience: a.targetAudience || '',
    expectedPeople: a.expectedPeople !== null ? String(a.expectedPeople) : '',
    participatingChurchIds: a.participatingChurches.map((c) => c.id),
    startDate: a.startDate || '',
    endDate: a.endDate || '',
    isDateConfirmed: a.isDateConfirmed,
    startTime: a.startTime || '',
    recurrenceNote: a.recurrenceNote || '',
    churchId: a.churchId || '',
    customLocation: a.customLocation || '',
    address: a.address || '',
    onlineLink: a.onlineLink || '',
    responsibleUserId: a.responsibleUserId || '',
    responsibleExternalName: a.responsibleExternalName || '',
    assignedUserIds: a.assignments.map((x) => x.userId),
    externalTeam: a.externalTeam || '',
    guestName: a.guestName || '',
    durationValue: a.durationValue !== null ? String(a.durationValue) : '',
    durationUnit: a.durationUnit || 'HOURS',
    objective: a.objective || '',
    expectedResult: a.expectedResult || '',
    steps: a.steps.map((s) => ({
      title: s.title,
      responsibleName: s.responsibleName || '',
      dueDate: s.dueDate || '',
      completed: s.completed,
    })),
    budgetPlanned: centsToInput(a.budgetPlannedCents),
    budgetSpent: centsToInput(a.budgetSpentCents),
    materials: a.materials || '',
    fundingSource: a.fundingSource || '',
    checklistItems: a.checklistItems.map((c) => ({
      title: c.title,
      responsibleUserId: c.responsibleUserId || '',
      responsibleExternalName: c.responsibleExternalName || '',
      dueDate: c.dueDate || '',
      resolved: c.resolved,
    })),
    risksObstacles: a.risksObstacles || '',
    planB: a.planB || '',
    observations: a.observations || '',
  };
}

const STEP_LABELS = [
  { id: 1, title: '1. O quê e Para quê' },
  { id: 2, title: '2. Quando e Onde' },
  { id: 3, title: '3. Quem, Como e Com quê' },
  { id: 4, title: '4. Pendências e Riscos' },
];

export function ActionWizardModal({
  indicatorId,
  indicatorName,
  yearIndex,
  calendarYear,
  editingAction,
  ministryAreas,
  churches,
  members,
  onClose,
  onSaved,
}: ActionWizardModalProps) {
  const draftKey = `aviva_action_draft_${indicatorId}_${yearIndex}`;

  const [step, setStep] = useState(1);
  const [draftRestored, setDraftRestored] = useState(false);
  const [form, setForm] = useState<WizardFormState>(() => {
    if (editingAction) return fromAction(editingAction);
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved) as WizardFormState;
        return { ...emptyState(), ...parsed };
      }
    } catch {
      // ignore invalid draft
    }
    return emptyState();
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!editingAction) {
      try {
        if (localStorage.getItem(draftKey)) setDraftRestored(true);
      } catch {
        // ignore
      }
    }
  }, [draftKey, editingAction]);

  // Automatic draft saving for new actions
  useEffect(() => {
    if (editingAction) return;
    try {
      if (form.title || form.objective || form.observations) {
        localStorage.setItem(draftKey, JSON.stringify(form));
      }
    } catch {
      // ignore storage quota
    }
  }, [form, draftKey, editingAction]);

  function clearDraft() {
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    setDraftRestored(false);
    setForm(emptyState());
  }

  function toggleArrayId(field: 'participatingChurchIds' | 'assignedUserIds', id: string) {
    setForm((prev) => {
      const exists = prev[field].includes(id);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((x) => x !== id) : [...prev[field], id],
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      const payload = {
        ...(!editingAction ? { indicatorId, yearIndex } : {}),
        title: form.title,
        status: form.status,
        isTemplate: form.isTemplate,
        ministryAreaId: form.ministryAreaId || null,
        targetAudience: form.targetAudience || null,
        expectedPeople: form.expectedPeople ? Number(form.expectedPeople) : null,
        participatingChurchIds: form.participatingChurchIds,
        startDate: form.startDate || null,
        endDate: form.endDate || null,
        isDateConfirmed: form.isDateConfirmed,
        startTime: form.startTime || null,
        recurrenceNote: form.recurrenceNote || null,
        churchId: form.churchId || null,
        customLocation: form.customLocation || null,
        address: form.address || null,
        onlineLink: form.onlineLink || null,
        responsibleUserId: form.responsibleUserId || null,
        responsibleExternalName: form.responsibleExternalName || null,
        assignments: form.assignedUserIds.map((userId) => ({
          userId,
          role: userId === form.responsibleUserId ? ('OWNER' as const) : ('PARTICIPANT' as const),
        })),
        externalTeam: form.externalTeam || null,
        guestName: form.guestName || null,
        durationValue: form.durationValue ? Number(form.durationValue) : null,
        durationUnit: form.durationValue ? form.durationUnit : null,
        objective: form.objective || null,
        expectedResult: form.expectedResult || null,
        steps: form.steps
          .filter((s) => s.title.trim())
          .map((s) => ({
            title: s.title.trim(),
            responsibleName: s.responsibleName.trim() || null,
            dueDate: s.dueDate || null,
            completed: s.completed,
          })),
        budgetPlannedCents: parseCurrencyToCents(form.budgetPlanned),
        budgetSpentCents: parseCurrencyToCents(form.budgetSpent),
        materials: form.materials || null,
        fundingSource: form.fundingSource || null,
        checklistItems: form.checklistItems
          .filter((c) => c.title.trim())
          .map((c) => ({
            title: c.title.trim(),
            responsibleUserId: c.responsibleUserId || null,
            responsibleExternalName: c.responsibleExternalName.trim() || null,
            dueDate: c.dueDate || null,
            resolved: c.resolved,
          })),
        risksObstacles: form.risksObstacles || null,
        planB: form.planB || null,
        observations: form.observations || null,
      };

      if (editingAction) {
        await apiRequest(`/api/actions/${editingAction.id}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/api/actions', {
          method: 'POST',
          body: payload,
        });
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // ignore
        }
      }

      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar ação.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-wizard-title"
    >
      <form className="modal-card modal-card-lg form-stack" onSubmit={handleSubmit}>
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2 id="action-wizard-title" className="card-title">
              {editingAction ? 'Editar ação' : 'Nova ação de planejamento'}
            </h2>
            <p className="card-subtitle">
              {indicatorName} • Ano {yearIndex} ({calendarYear})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Fechar formulário"
          >
            <X size={18} />
          </button>
        </div>

        {!editingAction && (
          <div className="row-wrap" style={{ justifyContent: 'space-between', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              {draftRestored
                ? 'Rascunho recuperado. Preencha só o que já souber e clique em Salvar em qualquer etapa.'
                : 'Preencha só o que já souber — rascunho salvo automaticamente e você pode salvar em qualquer etapa.'}
            </span>
            {(form.title || form.objective) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearDraft}>
                Limpar rascunho
              </button>
            )}
          </div>
        )}

        <div className="wizard-steps" role="tablist" aria-label="Etapas do planejamento">
          {STEP_LABELS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={step === s.id}
              className={`wizard-step-btn ${step === s.id ? 'active' : ''}`}
              onClick={() => setStep(s.id)}
            >
              <span>{s.title}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {step === 1 && (
          <div className="form-stack">
            <div className="field">
              <label htmlFor="act-title">O quê? — Título da ação *</label>
              <input
                id="act-title"
                type="text"
                className="input"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Ex.: Treinamento de Sonoplastia e Transmissão"
                required
              />
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-area">Área ou ministério</label>
                <select
                  id="act-area"
                  className="select"
                  value={form.ministryAreaId}
                  onChange={(e) => setForm((f) => ({ ...f, ministryAreaId: e.target.value }))}
                >
                  <option value="">Selecionar área/ministério...</option>
                  {ministryAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="act-status">Situação</label>
                <select
                  id="act-status"
                  className="select"
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as ActionStatus }))
                  }
                >
                  <option value="IDEA">Ideia (exige apenas título)</option>
                  <option value="PLANNED">Planejado (exige data, responsável, local e objetivo)</option>
                  <option value="IN_PROGRESS">Em andamento</option>
                  <option value="WAITING">Aguardando</option>
                  <option value="DONE">Realizado</option>
                </select>
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-audience">Para quem? — Público-alvo</label>
                <input
                  id="act-audience"
                  type="text"
                  className="input"
                  value={form.targetAudience}
                  onChange={(e) => setForm((f) => ({ ...f, targetAudience: e.target.value }))}
                  placeholder="Ex.: Equipes de mídia, anciãos, jovens"
                />
              </div>

              <div className="field">
                <label htmlFor="act-expected-people">Número esperado de pessoas</label>
                <input
                  id="act-expected-people"
                  type="number"
                  min={0}
                  className="input"
                  value={form.expectedPeople}
                  onChange={(e) => setForm((f) => ({ ...f, expectedPeople: e.target.value }))}
                  placeholder="Ex.: 45"
                />
              </div>
            </div>

            {churches.length > 0 && (
              <div className="field">
                <label>Igrejas participantes</label>
                <div className="chip-grid">
                  {churches.map((c) => {
                    const selected = form.participatingChurchIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`chip-toggle ${selected ? 'selected' : ''}`}
                        onClick={() => toggleArrayId('participatingChurchIds', c.id)}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="act-objective">Para quê? — Objetivo (onde quero chegar)</label>
              <textarea
                id="act-objective"
                rows={2}
                className="textarea"
                value={form.objective}
                onChange={(e) => setForm((f) => ({ ...f, objective: e.target.value }))}
                placeholder="Descreva claramente o propósito espiritual e prático desta ação..."
              />
            </div>

            <div className="field">
              <label htmlFor="act-expected-result">Resultado mensurável esperado</label>
              <input
                id="act-expected-result"
                type="text"
                className="input"
                value={form.expectedResult}
                onChange={(e) => setForm((f) => ({ ...f, expectedResult: e.target.value }))}
                placeholder="Ex.: 100% das igrejas com 2 operadores capacitados"
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="form-stack">
            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-start-date">Quando? — Data inicial (possível ou confirmada)</label>
                <input
                  id="act-start-date"
                  type="date"
                  className="input"
                  value={form.startDate}
                  onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                />
              </div>

              <div className="field">
                <label htmlFor="act-end-date">Data final (opcional)</label>
                <input
                  id="act-end-date"
                  type="date"
                  className="input"
                  value={form.endDate}
                  onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-time">Horário</label>
                <input
                  id="act-time"
                  type="time"
                  className="input"
                  value={form.startTime}
                  onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                />
              </div>

              <label className="checkbox-row" style={{ alignSelf: 'end' }}>
                <input
                  type="checkbox"
                  checked={form.isDateConfirmed}
                  onChange={(e) => setForm((f) => ({ ...f, isDateConfirmed: e.target.checked }))}
                />
                <span>Data já confirmada</span>
              </label>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-duration-val">Durante quanto tempo? — Duração</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="act-duration-val"
                    type="number"
                    min={1}
                    className="input"
                    value={form.durationValue}
                    onChange={(e) => setForm((f) => ({ ...f, durationValue: e.target.value }))}
                    placeholder="Ex.: 3"
                  />
                  <select
                    className="select"
                    value={form.durationUnit}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, durationUnit: e.target.value as DurationUnit }))
                    }
                    aria-label="Unidade de duração"
                  >
                    <option value="HOURS">Horas</option>
                    <option value="DAYS">Dias</option>
                    <option value="WEEKS">Semanas</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="act-recurrence">Repetição (opcional)</label>
                <input
                  id="act-recurrence"
                  type="text"
                  className="input"
                  value={form.recurrenceNote}
                  onChange={(e) => setForm((f) => ({ ...f, recurrenceNote: e.target.value }))}
                  placeholder="Ex.: Trimestral / 1º sábado do mês"
                />
              </div>
            </div>

            <hr className="divider" />

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-church">Onde? — Igreja ou grupo cadastrado</label>
                <select
                  id="act-church"
                  className="select"
                  value={form.churchId}
                  onChange={(e) => setForm((f) => ({ ...f, churchId: e.target.value }))}
                >
                  <option value="">Outro local / livre...</option>
                  {churches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="act-custom-loc">Ou local livre</label>
                <input
                  id="act-custom-loc"
                  type="text"
                  className="input"
                  value={form.customLocation}
                  onChange={(e) => setForm((f) => ({ ...f, customLocation: e.target.value }))}
                  placeholder="Ex.: Auditório da Associação / Sítio"
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-address">Endereço</label>
                <input
                  id="act-address"
                  type="text"
                  className="input"
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                />
              </div>

              <div className="field">
                <label htmlFor="act-link">Link online (se híbrido ou online)</label>
                <input
                  id="act-link"
                  type="url"
                  className="input"
                  value={form.onlineLink}
                  onChange={(e) => setForm((f) => ({ ...f, onlineLink: e.target.value }))}
                  placeholder="https://meet.google.com/..."
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="form-stack">
            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-resp-user">Quem irá realizar? — Responsável (usuário)</label>
                <select
                  id="act-resp-user"
                  className="select"
                  value={form.responsibleUserId}
                  onChange={(e) => setForm((f) => ({ ...f, responsibleUserId: e.target.value }))}
                >
                  <option value="">Selecionar usuário do distrito...</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="act-resp-ext">Ou responsável externo</label>
                <input
                  id="act-resp-ext"
                  type="text"
                  className="input"
                  value={form.responsibleExternalName}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, responsibleExternalName: e.target.value }))
                  }
                  placeholder="Nome de líder sem conta no sistema"
                />
              </div>
            </div>

            <div className="field">
              <label>Equipe — Marcar usuários do distrito</label>
              <div className="chip-grid">
                {members.map((m) => {
                  const selected = form.assignedUserIds.includes(m.userId);
                  return (
                    <button
                      key={m.userId}
                      type="button"
                      className={`chip-toggle ${selected ? 'selected' : ''}`}
                      onClick={() => toggleArrayId('assignedUserIds', m.userId)}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-ext-team">Equipe externa (nomes)</label>
                <input
                  id="act-ext-team"
                  type="text"
                  className="input"
                  value={form.externalTeam}
                  onChange={(e) => setForm((f) => ({ ...f, externalTeam: e.target.value }))}
                  placeholder="Ex.: Diáconos e equipe de louvor"
                />
              </div>

              <div className="field">
                <label htmlFor="act-guest">Convidado / Palestrante</label>
                <input
                  id="act-guest"
                  type="text"
                  className="input"
                  value={form.guestName}
                  onChange={(e) => setForm((f) => ({ ...f, guestName: e.target.value }))}
                  placeholder="Ex.: Departamental da ASM"
                />
              </div>
            </div>

            <hr className="divider" />

            <div className="field">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <label>Como? — Etapas de execução</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      steps: [
                        ...f.steps,
                        { title: '', responsibleName: '', dueDate: '', completed: false },
                      ],
                    }))
                  }
                >
                  <Plus size={15} />
                  <span>Adicionar etapa</span>
                </button>
              </div>
              {form.steps.map((s, idx) => (
                <div key={idx} className="inline-item-row">
                  <input
                    type="text"
                    className="input"
                    placeholder="Descrição da etapa"
                    value={s.title}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        steps: f.steps.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        ),
                      }))
                    }
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Responsável"
                    value={s.responsibleName}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        steps: f.steps.map((item, i) =>
                          i === idx ? { ...item, responsibleName: e.target.value } : item
                        ),
                      }))
                    }
                  />
                  <input
                    type="date"
                    className="input"
                    value={s.dueDate}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        steps: f.steps.map((item, i) =>
                          i === idx ? { ...item, dueDate: e.target.value } : item
                        ),
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        steps: f.steps.filter((_, i) => i !== idx),
                      }))
                    }
                    aria-label="Remover etapa"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            <hr className="divider" />

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-budget-planned">Com quê? — Orçamento previsto (R$)</label>
                <input
                  id="act-budget-planned"
                  type="text"
                  className="input"
                  value={form.budgetPlanned}
                  onChange={(e) => setForm((f) => ({ ...f, budgetPlanned: e.target.value }))}
                  placeholder="0,00"
                />
              </div>

              <div className="field">
                <label htmlFor="act-budget-spent">Orçamento gasto (R$)</label>
                <input
                  id="act-budget-spent"
                  type="text"
                  className="input"
                  value={form.budgetSpent}
                  onChange={(e) => setForm((f) => ({ ...f, budgetSpent: e.target.value }))}
                  placeholder="0,00"
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-materials">Materiais necessários</label>
                <input
                  id="act-materials"
                  type="text"
                  className="input"
                  value={form.materials}
                  onChange={(e) => setForm((f) => ({ ...f, materials: e.target.value }))}
                  placeholder="Apostilas, projetor, lanche..."
                />
              </div>

              <div className="field">
                <label htmlFor="act-funding">Origem do recurso</label>
                <input
                  id="act-funding"
                  type="text"
                  className="input"
                  value={form.fundingSource}
                  onChange={(e) => setForm((f) => ({ ...f, fundingSource: e.target.value }))}
                  placeholder="Orçamento da igreja / departamento / oferta"
                />
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="form-stack">
            <div className="field">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <label>O que falta para dar certo? — Pendências (calcula prontidão)</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      checklistItems: [
                        ...f.checklistItems,
                        {
                          title: '',
                          responsibleUserId: '',
                          responsibleExternalName: '',
                          dueDate: '',
                          resolved: false,
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={15} />
                  <span>Adicionar pendência</span>
                </button>
              </div>
              {form.checklistItems.map((c, idx) => (
                <div key={idx} className="inline-item-row">
                  <input
                    type="text"
                    className="input"
                    placeholder="O que precisa ser resolvido?"
                    value={c.title}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        checklistItems: f.checklistItems.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        ),
                      }))
                    }
                  />
                  <select
                    className="select"
                    value={c.responsibleUserId}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        checklistItems: f.checklistItems.map((item, i) =>
                          i === idx ? { ...item, responsibleUserId: e.target.value } : item
                        ),
                      }))
                    }
                  >
                    <option value="">Responsável (usuário)...</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    className="input"
                    value={c.dueDate}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        checklistItems: f.checklistItems.map((item, i) =>
                          i === idx ? { ...item, dueDate: e.target.value } : item
                        ),
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        checklistItems: f.checklistItems.filter((_, i) => i !== idx),
                      }))
                    }
                    aria-label="Remover pendência"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="act-risks">E se der errado? — Riscos e obstáculos</label>
                <textarea
                  id="act-risks"
                  rows={2}
                  className="textarea"
                  value={form.risksObstacles}
                  onChange={(e) => setForm((f) => ({ ...f, risksObstacles: e.target.value }))}
                  placeholder="Chuva, conflito de agenda, falta de quórum..."
                />
              </div>

              <div className="field">
                <label htmlFor="act-planb">Plano B</label>
                <textarea
                  id="act-planb"
                  rows={2}
                  className="textarea"
                  value={form.planB}
                  onChange={(e) => setForm((f) => ({ ...f, planB: e.target.value }))}
                  placeholder="Alternativa já definida caso o risco ocorra..."
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="act-obs">Observações</label>
              <textarea
                id="act-obs"
                rows={3}
                className="textarea"
                value={form.observations}
                onChange={(e) => setForm((f) => ({ ...f, observations: e.target.value }))}
                placeholder="Anotações livres, contatos úteis, detalhes extras..."
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.isTemplate}
                onChange={(e) => setForm((f) => ({ ...f, isTemplate: e.target.checked }))}
              />
              <span>Salvar também como modelo reutilizável para futuras ações</span>
            </label>
          </div>
        )}

        <div className="row-wrap" style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <div className="row-wrap">
            {step > 1 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep((s) => s - 1)}
              >
                Anterior
              </button>
            )}
            {step < 4 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep((s) => s + 1)}
              >
                Próxima etapa
              </button>
            )}
          </div>

          <div className="row-wrap">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={16} aria-hidden="true" />
              <span>{saving ? 'Salvando...' : editingAction ? 'Salvar alterações' : 'Salvar ação'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
