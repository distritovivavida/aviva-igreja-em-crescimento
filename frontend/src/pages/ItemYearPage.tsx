import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Hammer,
  MapPin,
  MessageSquare,
  Paperclip,
  Plus,
  Repeat,
  RotateCcw,
  Target,
  Trash2,
  Upload,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ActionWizardModal } from '../components/ActionWizardModal';
import { ConversationBox } from '../components/ConversationBox';
import { ItemGoalSection } from '../components/ItemGoalSection';
import { RemindersPanel } from '../components/RemindersPanel';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateBR } from '../lib/format';
import {
  ACTION_STATUS_LABELS,
  centsToInput,
  DURATION_UNIT_LABELS,
  formatCurrencyBRL,
  MEASUREMENT_LABELS,
  parseCurrencyToCents,
  type ActionDetail,
  type CatalogResponse,
  type ConstructionProjectDetail,
  type ItemYearResponse,
  type OccurrenceDetail,
  type ProjectStageDetail,
  type RecurrenceFrequency,
} from '../lib/indicators';
import { useTheme } from '../lib/theme';
import type { ChurchItem } from './ChurchesPage';

const DEFAULT_STAGES: ProjectStageDetail[] = [
  { name: 'Terreno', weightPercent: 15, progressPercent: 0, completed: false, notes: null },
  { name: 'Documentação', weightPercent: 15, progressPercent: 0, completed: false, notes: null },
  { name: 'Projeto', weightPercent: 15, progressPercent: 0, completed: false, notes: null },
  { name: 'Recursos', weightPercent: 20, progressPercent: 0, completed: false, notes: null },
  { name: 'Execução', weightPercent: 25, progressPercent: 0, completed: false, notes: null },
  { name: 'Inauguração', weightPercent: 10, progressPercent: 0, completed: false, notes: null },
];

export function ItemYearPage() {
  const { pillarCode, indicatorId, yearIndex: yearParam } = useParams();
  const yearIndex = Number(yearParam) || 1;
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const [activeTab, setActiveTab] = useState<'plano' | 'lembretes' | 'mensagens'>('plano');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  // Quick 1-line action bar (zero modal needed!)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDate, setQuickDate] = useState('');
  const [quickAreaId, setQuickAreaId] = useState('');
  const [savingQuickAction, setSavingQuickAction] = useState(false);

  // Inline step creation per action card
  const [newStepTextByAction, setNewStepTextByAction] = useState<Record<string, string>>({});
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  // Accordion state for action cards (collapsed by default for a clean compact screen)
  const [expandedActionIds, setExpandedActionIds] = useState<Record<string, boolean>>({});

  // Action modal states
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingAction, setEditingAction] = useState<ActionDetail | null>(null);
  const [copyTarget, setCopyTarget] = useState<ActionDetail | null>(null);
  const [copyYear, setCopyYear] = useState(yearIndex);
  const [cancelTarget, setCancelTarget] = useState<ActionDetail | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ActionDetail | null>(null);

  // Item-year notes & participants
  const [yearNotes, setYearNotes] = useState('');
  const [taggedUserIds, setTaggedUserIds] = useState<string[]>([]);
  const [savingYearMeta, setSavingYearMeta] = useState(false);

  // Construction project modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ConstructionProjectDetail | null>(null);
  const [projName, setProjName] = useState('');
  const [projCity, setProjCity] = useState('');
  const [projChurchId, setProjChurchId] = useState('');
  const [projBudgetPlanned, setProjBudgetPlanned] = useState('');
  const [projBudgetSpent, setProjBudgetSpent] = useState('');
  const [projNotes, setProjNotes] = useState('');
  const [projStages, setProjStages] = useState<ProjectStageDetail[]>(DEFAULT_STAGES);
  const [savingProject, setSavingProject] = useState(false);

  // Recurrence generator
  const [recFreq, setRecFreq] = useState<RecurrenceFrequency>('MONTHLY');
  const [recDow, setRecDow] = useState(3);
  const [recDom, setRecDom] = useState(15);
  const [generatingOcc, setGeneratingOcc] = useState(false);

  // Attachment file inputs
  const actionFileRef = useRef<HTMLInputElement | null>(null);
  const [uploadActionId, setUploadActionId] = useState<string | null>(null);
  const projectFileRef = useRef<HTMLInputElement | null>(null);
  const [uploadProjectId, setUploadProjectId] = useState<string | null>(null);

  const itemYearQuery = useQuery({
    queryKey: ['item-year', indicatorId, yearIndex, isAdmin && includeDeleted],
    queryFn: () =>
      apiRequest<ItemYearResponse>(
        `/api/indicators/${indicatorId}/years/${yearIndex}${isAdmin && includeDeleted ? '?includeDeleted=true' : ''}`
      ),
    enabled: Boolean(indicatorId),
  });

  const catalogQuery = useQuery({
    queryKey: ['indicators-catalog'],
    queryFn: () => apiRequest<CatalogResponse>('/api/indicators/catalog'),
  });

  const churchesQuery = useQuery({
    queryKey: ['churches-simple'],
    queryFn: () => apiRequest<{ churches: ChurchItem[] }>('/api/churches'),
  });

  const data = itemYearQuery.data;

  useEffect(() => {
    if (!data) return;
    setYearNotes(data.indicatorYear.notes || '');
    setTaggedUserIds(data.indicatorYear.assignments.map((a) => a.userId));
    if (data.indicatorYear.recurrenceFrequency) {
      setRecFreq(data.indicatorYear.recurrenceFrequency);
    }
    if (data.indicatorYear.recurrenceDayOfWeek !== null) {
      setRecDow(data.indicatorYear.recurrenceDayOfWeek);
    }
    if (data.indicatorYear.recurrenceDayOfMonth !== null) {
      setRecDom(data.indicatorYear.recurrenceDayOfMonth);
    }
  }, [data]);

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['item-year', indicatorId, yearIndex] }),
      queryClient.invalidateQueries({ queryKey: ['item-goal', indicatorId, yearIndex] }),
      queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['onboarding'] }),
      queryClient.invalidateQueries({ queryKey: ['reports-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['kanban'] }),
      queryClient.invalidateQueries({ queryKey: ['calendar-events'] }),
      queryClient.invalidateQueries({ queryKey: ['my-actions'] }),
    ]);
  }

  async function handleQuickCreateAction(e: React.FormEvent) {
    e.preventDefault();
    if (!quickTitle.trim() || !indicatorId) return;
    setSavingQuickAction(true);
    setFeedback(null);
    try {
      const created = await apiRequest<{ action?: { id: string } }>('/api/actions', {
        method: 'POST',
        body: {
          indicatorId,
          yearIndex,
          title: quickTitle.trim(),
          status: 'IDEA',
          startDate: quickDate || null,
          ministryAreaId: quickAreaId || null,
        },
      });
      if (created.action?.id) {
        setExpandedActionIds((prev) => ({ ...prev, [created.action!.id]: true }));
      }
      setQuickTitle('');
      setQuickDate('');
      setQuickAreaId('');
      setFeedback({
        type: 'success',
        text: 'Ação adicionada! Clique em "Editar" quando quiser completar os detalhes.',
      });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Não foi possível criar a ação rápida.',
      });
    } finally {
      setSavingQuickAction(false);
    }
  }

  async function handleToggleStep(actionId: string, stepId: string, completed: boolean) {
    setBusyStepId(stepId);
    setFeedback(null);
    try {
      await apiRequest(`/api/actions/${actionId}/steps/${stepId}`, {
        method: 'PATCH',
        body: { completed },
      });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao atualizar etapa.',
      });
    } finally {
      setBusyStepId(null);
    }
  }

  async function handleAddInlineStep(actionId: string, e: React.FormEvent) {
    e.preventDefault();
    const title = (newStepTextByAction[actionId] || '').trim();
    if (!title) return;
    setBusyStepId(`add-${actionId}`);
    setFeedback(null);
    try {
      await apiRequest(`/api/actions/${actionId}/steps`, {
        method: 'POST',
        body: { title },
      });
      setNewStepTextByAction((prev) => ({ ...prev, [actionId]: '' }));
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao adicionar etapa.',
      });
    } finally {
      setBusyStepId(null);
    }
  }

  async function handleDeleteInlineStep(actionId: string, stepId: string) {
    setBusyStepId(stepId);
    try {
      await apiRequest(`/api/actions/${actionId}/steps/${stepId}`, { method: 'DELETE' });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao remover etapa.',
      });
    } finally {
      setBusyStepId(null);
    }
  }

  async function handleQuickToggleActionDone(action: ActionDetail) {
    setFeedback(null);
    const nextStatus = action.status === 'DONE' ? 'PLANNED' : 'DONE';
    try {
      await apiRequest(`/api/actions/${action.id}`, {
        method: 'PATCH',
        body: {
          status: nextStatus,
          ...(nextStatus === 'DONE'
            ? { actualDate: new Date().toISOString().slice(0, 10) }
            : {}),
        },
      });
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'DONE'
            ? `Ação "${action.title}" marcada como realizada! Progresso atualizado.`
            : `Ação "${action.title}" reaberta como planejada.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Não foi possível alterar o status da ação.',
      });
    }
  }

  if (itemYearQuery.isLoading) {
    return (
      <div className="loading-screen">
        <div className="spinner" aria-hidden="true" />
        <span>Carregando planejamento do ano...</span>
      </div>
    );
  }

  if (itemYearQuery.isError || !data) {
    return (
      <div className="stack-md">
        <div className="alert alert-danger" role="alert">
          <AlertCircle size={18} />
          <span>Não foi possível carregar este item.</span>
        </div>
        <Link to="/indicadores" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
          Voltar para Ficha Geral
        </Link>
      </div>
    );
  }

  const accent =
    resolvedTheme === 'dark' ? data.indicator.pillar.colorDark : data.indicator.pillar.colorLight;
  const ministryAreas = catalogQuery.data?.ministryAreas ?? [];
  const members = catalogQuery.data?.districtMembers ?? [];
  const churches = churchesQuery.data?.churches ?? [];

  async function handleSaveYearMeta(e: React.FormEvent) {
    e.preventDefault();
    setSavingYearMeta(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/indicators/${indicatorId}/years/${yearIndex}`, {
        method: 'PATCH',
        body: {
          notes: yearNotes,
          assignments: taggedUserIds.map((userId) => ({ userId, role: 'PARTICIPANT' })),
        },
      });
      setFeedback({ type: 'success', text: 'Anotações e marcações do ano salvas.' });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar dados do ano.',
      });
    } finally {
      setSavingYearMeta(false);
    }
  }

  async function handleToggleChecklist(actionId: string, itemId: string, resolved: boolean) {
    try {
      await apiRequest(`/api/actions/${actionId}/checklist/${itemId}`, {
        method: 'PATCH',
        body: { resolved },
      });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao atualizar pendência.',
      });
    }
  }

  async function handleDuplicateAction(action: ActionDetail, targetYear?: number) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/actions/${action.id}/duplicate`, {
        method: 'POST',
        body: targetYear ? { targetYearIndex: targetYear } : {},
      });
      setCopyTarget(null);
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao duplicar ação.',
      });
    }
  }

  async function handleCreateFromTemplate(templateId: string) {
    if (!templateId) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/actions/${templateId}/duplicate`, {
        method: 'POST',
        body: { targetIndicatorId: indicatorId, targetYearIndex: yearIndex },
      });
      setFeedback({ type: 'success', text: `Modelo aplicado: ${res.message}` });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao aplicar modelo.',
      });
    }
  }

  async function handleCancelAction(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/actions/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason },
      });
      setCancelTarget(null);
      setCancelReason('');
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao cancelar ação.',
      });
    }
  }

  async function handleDeleteAction() {
    if (!deleteTarget) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/actions/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setDeleteTarget(null);
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar ação para a lixeira.',
      });
    }
  }

  async function handleRestoreAction(actionId: string) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/actions/${actionId}/restore`, {
        method: 'POST',
      });
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao restaurar ação.',
      });
    }
  }

  async function handleActionFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !uploadActionId) return;
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ message: string }>(
        `/api/actions/${uploadActionId}/attachments`,
        { method: 'POST', body: fd, isFormData: true }
      );
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar anexo.',
      });
    } finally {
      setUploadActionId(null);
      if (actionFileRef.current) actionFileRef.current.value = '';
    }
  }

  async function handleProjectFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !uploadProjectId) return;
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ message: string }>(
        `/api/works/projects/${uploadProjectId}/attachments`,
        { method: 'POST', body: fd, isFormData: true }
      );
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao enviar foto da obra.',
      });
    } finally {
      setUploadProjectId(null);
      if (projectFileRef.current) projectFileRef.current.value = '';
    }
  }

  function openNewProjectModal() {
    setEditingProject(null);
    setProjName('');
    setProjCity('');
    setProjChurchId('');
    setProjBudgetPlanned('');
    setProjBudgetSpent('');
    setProjNotes('');
    setProjStages(DEFAULT_STAGES.map((s) => ({ ...s })));
    setProjectModalOpen(true);
  }

  function openEditProjectModal(project: ConstructionProjectDetail) {
    setEditingProject(project);
    setProjName(project.name);
    setProjCity(project.city);
    setProjChurchId(project.churchId || '');
    setProjBudgetPlanned(centsToInput(project.budgetPlannedCents));
    setProjBudgetSpent(centsToInput(project.budgetSpentCents));
    setProjNotes(project.notes || '');
    setProjStages(project.stages.map((s) => ({ ...s })));
    setProjectModalOpen(true);
  }

  const stageWeightSum = projStages.reduce((acc, s) => acc + Number(s.weightPercent || 0), 0);

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    setSavingProject(true);
    setFeedback(null);
    try {
      const payload = {
        ...(!editingProject ? { indicatorId, yearIndex } : {}),
        name: projName,
        city: projCity,
        churchId: projChurchId || null,
        budgetPlannedCents: parseCurrencyToCents(projBudgetPlanned),
        budgetSpentCents: parseCurrencyToCents(projBudgetSpent),
        notes: projNotes || null,
        stages: projStages.map((s) => ({
          name: s.name,
          weightPercent: Number(s.weightPercent || 0),
          progressPercent: s.completed ? 100 : Number(s.progressPercent || 0),
          completed: s.completed || Number(s.progressPercent) === 100,
          notes: s.notes || null,
        })),
      };

      if (editingProject) {
        await apiRequest(`/api/works/projects/${editingProject.id}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/api/works/projects', { method: 'POST', body: payload });
      }
      setProjectModalOpen(false);
      setFeedback({ type: 'success', text: 'Projeto de obra salvo com sucesso.' });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar obra.',
      });
    } finally {
      setSavingProject(false);
    }
  }

  async function handleGenerateOccurrences(e: React.FormEvent) {
    e.preventDefault();
    setGeneratingOcc(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/works/occurrences/generate', {
        method: 'POST',
        body: {
          indicatorId,
          yearIndex,
          frequency: recFreq,
          dayOfWeek: recFreq !== 'MONTHLY' ? recDow : undefined,
          dayOfMonth: recFreq === 'MONTHLY' ? recDom : undefined,
        },
      });
      setFeedback({ type: 'success', text: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao gerar encontros.',
      });
    } finally {
      setGeneratingOcc(false);
    }
  }

  async function handleToggleOccurrence(occ: OccurrenceDetail) {
    try {
      const nextStatus = occ.status === 'DONE' ? 'PLANNED' : 'DONE';
      await apiRequest(`/api/works/occurrences/${occ.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao atualizar encontro.',
      });
    }
  }

  return (
    <div className="stack-lg">
      <input
        ref={actionFileRef}
        type="file"
        className="sr-only"
        onChange={handleActionFileUpload}
      />
      <input
        ref={projectFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf"
        className="sr-only"
        onChange={handleProjectFileUpload}
      />

      <div className="page-header">
        <div>
          <nav className="breadcrumb" aria-label="Caminho">
            <Link to="/indicadores">Ficha Geral</Link>
            <span>›</span>
            <Link to={`/indicadores/${pillarCode}`}>{data.indicator.pillar.name}</Link>
            <span>›</span>
            <span>{data.indicator.name}</span>
          </nav>
          <div className="row-wrap" style={{ gap: 10 }}>
            <span
              className="pillar-dot"
              style={{ backgroundColor: accent, width: 15, height: 15 }}
              aria-hidden="true"
            />
            <h1 className="page-title">{data.indicator.name}</h1>
            <span className="badge">{MEASUREMENT_LABELS[data.indicator.measurementType]}</span>
          </div>
          <p className="page-subtitle">
            Ano {data.indicatorYear.yearIndex} ({data.indicatorYear.calendarYear}) • Planejamento,
            ações, pendências e participantes.
          </p>
        </div>

        {isAdmin && (
          <div className="row-wrap">
            {data.templates.length > 0 && (
              <select
                className="select"
                style={{ width: 'auto', minWidth: 185 }}
                defaultValue=""
                onChange={(e) => {
                  const val = e.target.value;
                  e.target.value = '';
                  if (val) handleCreateFromTemplate(val);
                }}
                aria-label="Criar ação a partir de modelo"
              >
                <option value="">Usar modelo salvo...</option>
                {data.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingAction(null);
                setWizardOpen(true);
              }}
            >
              <Plus size={18} aria-hidden="true" />
              <span>Nova ação</span>
            </button>
          </div>
        )}
      </div>

      {/* 4-year switcher */}
      <nav className="year-pills" aria-label="Alternar ano do ciclo">
        {data.years.map((y) => (
          <Link
            key={y.yearIndex}
            to={`/indicadores/${pillarCode}/${indicatorId}/ano/${y.yearIndex}`}
            className={`year-pill ${y.yearIndex === yearIndex ? 'active' : ''}`}
          >
            Ano {y.yearIndex} ({y.calendarYear})
          </Link>
        ))}
      </nav>

      {/* Clean section tabs so the pastor never gets lost in a giant scroll */}
      <div className="tabs-bar" role="tablist" aria-label="Seções do planejamento">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'plano'}
          className={`tab-btn ${activeTab === 'plano' ? 'active' : ''}`}
          onClick={() => setActiveTab('plano')}
        >
          <Target size={16} aria-hidden="true" />
          <span>
            Meta e{' '}
            {data.indicator.measurementType === 'CONSTRUCTION'
              ? `Obras (${data.constructionProjects.length})`
              : data.indicator.measurementType === 'RECURRENT'
                ? `Encontros (${data.occurrences.length})`
                : `Ações (${data.actions.length})`}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'lembretes'}
          className={`tab-btn ${activeTab === 'lembretes' ? 'active' : ''}`}
          onClick={() => setActiveTab('lembretes')}
        >
          <Bell size={16} aria-hidden="true" />
          <span>
            Lembretes e Equipe{taggedUserIds.length > 0 ? ` (${taggedUserIds.length})` : ''}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'mensagens'}
          className={`tab-btn ${activeTab === 'mensagens' ? 'active' : ''}`}
          onClick={() => setActiveTab('mensagens')}
        >
          <MessageSquare size={16} aria-hidden="true" />
          <span>Mensagens</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {activeTab === 'plano' && (
        <>
          {/* Goal, Progress, Strategies & Entries Section */}
          {indicatorId && (
            <ItemGoalSection
              indicatorId={indicatorId}
              yearIndex={yearIndex}
              calendarYear={data.indicatorYear.calendarYear}
              accentColor={accent}
              isAdmin={isAdmin}
              progress={data.progress}
              actions={data.actions}
              churches={churches}
              members={members}
              onUpdated={refreshAll}
            />
          )}

      {/* OBRA: Construction Projects Section */}
      {data.indicator.measurementType === 'CONSTRUCTION' && (
        <section className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">
                <Hammer size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Projetos de obra ({data.constructionProjects.length})
              </h2>
              <p className="card-subtitle">
                Cada igreja a plantar, construir ou reformar possui etapas ponderadas que somam
                100%.
              </p>
            </div>
            {isAdmin && (
              <button type="button" className="btn btn-primary btn-sm" onClick={openNewProjectModal}>
                <Plus size={16} />
                <span>Nova obra</span>
              </button>
            )}
          </div>

          {data.constructionProjects.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Nenhuma obra cadastrada para este ano ainda.
            </p>
          ) : (
            <div className="stack-md">
              {data.constructionProjects.map((project) => (
                <article key={project.id} className="session-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>{project.name}</strong>
                      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        {project.city} • Previsto: {formatCurrencyBRL(project.budgetPlannedCents)} •
                        Gasto: {formatCurrencyBRL(project.budgetSpentCents)}
                      </div>
                    </div>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <span className="badge badge-primary">{project.progressPercent}% concluído</span>
                      {isAdmin && !project.deletedAt && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditProjectModal(project)}
                          >
                            <Edit3 size={14} />
                            <span>Editar etapas</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setUploadProjectId(project.id);
                              projectFileRef.current?.click();
                            }}
                          >
                            <Upload size={14} />
                            <span>Foto</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.min(100, project.progressPercent)}%`, backgroundColor: accent }}
                    />
                  </div>

                  <div className="chip-grid">
                    {project.stages.map((st, idx) => (
                      <span key={idx} className={`badge ${st.completed ? 'badge-success' : ''}`}>
                        {st.name} ({st.weightPercent}%): {st.completed ? '100%' : `${st.progressPercent}%`}
                      </span>
                    ))}
                  </div>

                  {project.attachments.length > 0 && (
                    <div className="row-wrap" style={{ gap: 8 }}>
                      {project.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={att.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="badge"
                        >
                          <Paperclip size={12} />
                          <span>{att.originalName}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* RECORRENTE: Occurrences Section */}
      {data.indicator.measurementType === 'RECURRENT' && (
        <section className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">
                <Repeat size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Encontros recorrentes ({data.occurrences.filter((o) => o.status === 'DONE').length}/
                {data.occurrences.length} realizados)
              </h2>
              <p className="card-subtitle">
                Defina a frequência (semanal, quinzenal ou mensal) para gerar os encontros do ano e
                registrar cada um.
              </p>
            </div>
          </div>

          {isAdmin && (
            <form className="row-wrap" onSubmit={handleGenerateOccurrences}>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as RecurrenceFrequency)}
                aria-label="Frequência dos encontros"
              >
                <option value="WEEKLY">Semanal</option>
                <option value="BIWEEKLY">Quinzenal</option>
                <option value="MONTHLY">Mensal</option>
              </select>

              {recFreq === 'MONTHLY' ? (
                <input
                  type="number"
                  min={1}
                  max={31}
                  className="input"
                  style={{ width: 110 }}
                  value={recDom}
                  onChange={(e) => setRecDom(Number(e.target.value))}
                  aria-label="Dia do mês"
                  title="Dia do mês (1 a 31)"
                />
              ) : (
                <select
                  className="select"
                  style={{ width: 'auto' }}
                  value={recDow}
                  onChange={(e) => setRecDow(Number(e.target.value))}
                  aria-label="Dia da semana"
                >
                  <option value={0}>Domingo</option>
                  <option value={1}>Segunda-feira</option>
                  <option value={2}>Terça-feira</option>
                  <option value={3}>Quarta-feira</option>
                  <option value={4}>Quinta-feira</option>
                  <option value={5}>Sexta-feira</option>
                  <option value={6}>Sábado</option>
                </select>
              )}

              <button type="submit" className="btn btn-primary btn-sm" disabled={generatingOcc}>
                {generatingOcc ? 'Gerando...' : `Gerar encontros de ${data.indicatorYear.calendarYear}`}
              </button>
            </form>
          )}

          {data.occurrences.length > 0 && (
            <div className="stack-md" style={{ maxHeight: 340, overflowY: 'auto' }}>
              {data.occurrences.map((occ) => (
                <div key={occ.id} className="session-item" style={{ padding: '10px 14px' }}>
                  <div>
                    <strong>{occ.title}</strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      Previsto: {formatDateBR(occ.scheduledDate)}
                      {occ.actualDate ? ` • Realizado em ${formatDateBR(occ.actualDate)}` : ''}
                    </div>
                  </div>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <span className={`badge ${occ.status === 'DONE' ? 'badge-success' : ''}`}>
                      {occ.status === 'DONE' ? 'Realizado' : 'Planejado'}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleToggleOccurrence(occ)}
                      >
                        {occ.status === 'DONE' ? 'Desmarcar' : 'Marcar realizado'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Actions List */}
      <section className="card stack-md">
        <div className="row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="card-title">Ações deste ano ({data.actions.length})</h2>
            <p className="card-subtitle">
              Adicione rapidamente em 1 linha abaixo ou abra o planejamento detalhado quando precisar.
            </p>
          </div>
          <div className="row-wrap" style={{ gap: 10 }}>
            {data.actions.length > 0 && (() => {
              const anyExpanded = data.actions.some((a) => expandedActionIds[a.id]);
              return (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    if (anyExpanded) {
                      setExpandedActionIds({});
                    } else {
                      const next: Record<string, boolean> = {};
                      for (const a of data.actions) next[a.id] = true;
                      setExpandedActionIds(next);
                    }
                  }}
                >
                  {anyExpanded ? 'Recolher todas' : 'Expandir todas'}
                </button>
              );
            })()}
            {isAdmin && (
              <>
                <label className="checkbox-row" style={{ padding: 0 }}>
                  <input
                    type="checkbox"
                    checked={includeDeleted}
                    onChange={(e) => setIncludeDeleted(e.target.checked)}
                  />
                  <span>Lixeira (30d)</span>
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEditingAction(null);
                    setWizardOpen(true);
                  }}
                >
                  <Plus size={15} />
                  <span>Planejamento completo</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 1-line Quick Action Input Bar */}
        {isAdmin && (
          <form onSubmit={handleQuickCreateAction} className="quick-action-row">
            <input
              type="text"
              className="input"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Adicionar ação rápida (ex.: Treinamento de Anciãos)..."
              aria-label="Título da ação rápida"
              required
            />
            <input
              type="date"
              className="input"
              value={quickDate}
              onChange={(e) => setQuickDate(e.target.value)}
              aria-label="Data opcional da ação rápida"
              title="Data opcional"
            />
            <select
              className="select"
              value={quickAreaId}
              onChange={(e) => setQuickAreaId(e.target.value)}
              aria-label="Área ou ministério opcional"
            >
              <option value="">Área/Ministério (opcional)</option>
              {ministryAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary" disabled={savingQuickAction}>
              <Plus size={16} />
              <span>{savingQuickAction ? '...' : 'Adicionar'}</span>
            </button>
          </form>
        )}

        {data.actions.length === 0 ? (
          <div style={{ padding: '16px 12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            <p style={{ margin: 0 }}>
              Nenhuma ação cadastrada para {data.indicatorYear.calendarYear} ainda — digite acima e
              aperte <strong>Enter</strong> para começar em segundos.
            </p>
          </div>
        ) : (
          <div className="stack-md">
            {data.actions.map((action) => {
              const inTrash = Boolean(action.deletedAt);
              const isExpanded = Boolean(expandedActionIds[action.id]);
              const stepsDoneCount = action.steps.filter((s) => s.completed).length;
              const stepsTotalCount = action.steps.length;
              const locationText =
                action.churchName || action.customLocation || action.onlineLink || 'Local a definir';
              const responsibleText =
                action.responsibleUserName || action.responsibleExternalName || 'A definir';

              const toggleExpand = () =>
                setExpandedActionIds((prev) => ({ ...prev, [action.id]: !prev[action.id] }));

              return (
                <article
                  key={action.id}
                  className="session-item"
                  style={{
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    opacity: inTrash ? 0.68 : 1,
                    borderLeft: `4px solid ${accent}`,
                    padding: isExpanded ? '14px 16px' : '10px 14px',
                  }}
                >
                  <div
                    className="row-wrap"
                    style={{ justifyContent: 'space-between', cursor: 'pointer', gap: 10 }}
                    onClick={toggleExpand}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleExpand();
                      }
                    }}
                  >
                    <div className="row-wrap" style={{ gap: 8, flex: 1, minWidth: 0 }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          color: 'var(--text-secondary)',
                          flexShrink: 0,
                        }}
                        aria-hidden="true"
                      >
                        {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                      </span>
                      <strong style={{ fontSize: '0.98rem' }}>{action.title}</strong>
                      <span
                        className={`badge ${
                          action.status === 'DONE'
                            ? 'badge-success'
                            : action.status === 'PLANNED' || action.status === 'IN_PROGRESS'
                              ? 'badge-primary'
                              : ''
                        }`}
                      >
                        {ACTION_STATUS_LABELS[action.status]}
                      </span>
                      {action.ministryAreaName && (
                        <span className="badge">{action.ministryAreaName}</span>
                      )}
                      {stepsTotalCount > 0 && (
                        <span
                          className={`badge ${
                            stepsDoneCount === stepsTotalCount ? 'badge-success' : ''
                          }`}
                        >
                          {stepsDoneCount}/{stepsTotalCount} etapas
                        </span>
                      )}
                      {!isExpanded && action.startDate && (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {formatDateBR(action.startDate)}
                        </span>
                      )}
                      {action.isTemplate && (
                        <span className="badge badge-primary">
                          <Bookmark size={12} /> Modelo
                        </span>
                      )}
                    </div>

                    {isAdmin && (
                      <div
                        className="row-wrap"
                        style={{ gap: 6 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {inTrash ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleRestoreAction(action.id)}
                          >
                            <RotateCcw size={14} />
                            <span>Restaurar</span>
                          </button>
                        ) : (
                          <>
                            {action.status !== 'CANCELLED' && (
                              <button
                                type="button"
                                className={`btn btn-sm ${
                                  action.status === 'DONE' ? 'btn-secondary' : 'btn-primary'
                                }`}
                                onClick={() => handleQuickToggleActionDone(action)}
                              >
                                <CheckCircle2 size={14} />
                                <span>{action.status === 'DONE' ? 'Reabrir' : 'Concluir'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setEditingAction(action);
                                setWizardOpen(true);
                              }}
                            >
                              <Edit3 size={14} />
                              <span>Editar</span>
                            </button>
                            {isExpanded && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  title="Duplicar ou copiar para outro ano"
                                  onClick={() => {
                                    setCopyTarget(action);
                                    setCopyYear(yearIndex);
                                  }}
                                >
                                  <Copy size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  title="Anexar arquivo (até 10 MB)"
                                  onClick={() => {
                                    setUploadActionId(action.id);
                                    actionFileRef.current?.click();
                                  }}
                                >
                                  <Upload size={14} />
                                </button>
                                {action.status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    title="Cancelar com motivo"
                                    onClick={() => {
                                      setCancelTarget(action);
                                      setCancelReason('');
                                    }}
                                  >
                                    <XCircle size={14} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  title="Enviar para lixeira"
                                  onClick={() => setDeleteTarget(action)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {isExpanded && (
                    <div
                      className="stack-md"
                      style={{ paddingTop: 10, borderTop: '1px solid var(--border)', marginTop: 4 }}
                    >

                  <div
                    className="row-wrap"
                    style={{ gap: 16, fontSize: '0.85rem', color: 'var(--text-secondary)' }}
                  >
                    <span className="row-wrap" style={{ gap: 5 }}>
                      <Calendar size={14} />
                      <span>
                        {action.startDate
                          ? `${formatDateBR(action.startDate)}${action.startTime ? ` às ${action.startTime}` : ''} (${action.isDateConfirmed ? 'confirmada' : 'possível'})`
                          : 'Data a definir'}
                      </span>
                    </span>
                    <span className="row-wrap" style={{ gap: 5 }}>
                      <MapPin size={14} />
                      <span>{locationText}</span>
                    </span>
                    <span className="row-wrap" style={{ gap: 5 }}>
                      <UserCheck size={14} />
                      <span>Resp.: {responsibleText}</span>
                    </span>
                    {action.durationValue && action.durationUnit && (
                      <span>
                        Duração: {action.durationValue}{' '}
                        {DURATION_UNIT_LABELS[action.durationUnit]}
                      </span>
                    )}
                    {action.budgetPlannedCents > 0 && (
                      <span>Orçamento: {formatCurrencyBRL(action.budgetPlannedCents)}</span>
                    )}
                  </div>

                  {action.objective && (
                    <div style={{ fontSize: '0.9rem' }}>
                      <strong>Objetivo:</strong> {action.objective}
                    </div>
                  )}

                  {action.cancelReason && (
                    <div className="alert alert-warning" style={{ padding: '8px 12px' }}>
                      <span>
                        <strong>Motivo do cancelamento:</strong> {action.cancelReason}
                      </span>
                    </div>
                  )}

                  {/* Interactive Project Steps Checklist (Etapas de execução) */}
                  {!inTrash && (
                    <div
                      className="stack-md"
                      style={{
                        gap: 8,
                        padding: 12,
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--surface-subtle)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      {(() => {
                        const stepsDone = action.steps.filter((s) => s.completed).length;
                        const stepsTotal = action.steps.length;
                        const stepPct =
                          action.status === 'DONE'
                            ? 100
                            : stepsTotal > 0
                              ? Math.round((stepsDone / stepsTotal) * 100)
                              : 0;
                        return (
                          <>
                            <div
                              className="row-wrap"
                              style={{ justifyContent: 'space-between', fontSize: '0.84rem' }}
                            >
                              <strong>
                                Checklist do projeto:{' '}
                                {stepsTotal > 0
                                  ? `${stepsDone}/${stepsTotal} etapas concluídas (${stepPct}%)`
                                  : 'Nenhuma etapa cadastrada ainda'}
                              </strong>
                              {stepsTotal > 0 && stepsDone === stepsTotal && action.status !== 'DONE' && isAdmin && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleQuickToggleActionDone(action)}
                                >
                                  <CheckCircle2 size={14} />
                                  <span>Todas feitas — Concluir ação!</span>
                                </button>
                              )}
                            </div>

                            {stepsTotal > 0 && (
                              <div className="progress-track">
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${stepPct}%`,
                                    backgroundColor:
                                      stepPct === 100 ? 'var(--success)' : accent,
                                  }}
                                />
                              </div>
                            )}

                            {action.steps.length > 0 && (
                              <div className="stack-md" style={{ gap: 6 }}>
                                {action.steps.map((st) => (
                                  <div
                                    key={st.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: 8,
                                      padding: '6px 10px',
                                      borderRadius: 6,
                                      backgroundColor: 'var(--surface)',
                                      border: '1px solid var(--border)',
                                    }}
                                  >
                                    <label
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8,
                                        cursor: isAdmin ? 'pointer' : 'default',
                                        flex: 1,
                                        fontSize: '0.88rem',
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={st.completed}
                                        disabled={!isAdmin || busyStepId === st.id}
                                        onChange={(e) =>
                                          st.id &&
                                          handleToggleStep(action.id, st.id, e.target.checked)
                                        }
                                      />
                                      <span
                                        style={
                                          st.completed
                                            ? { textDecoration: 'line-through', opacity: 0.65 }
                                            : undefined
                                        }
                                      >
                                        {st.title}
                                      </span>
                                      {(st.responsibleName || st.dueDate) && (
                                        <span
                                          style={{
                                            fontSize: '0.76rem',
                                            color: 'var(--text-secondary)',
                                          }}
                                        >
                                          ({[
                                            st.responsibleName,
                                            st.dueDate ? formatDateBR(st.dueDate) : null,
                                          ]
                                            .filter(Boolean)
                                            .join(' • ')})
                                        </span>
                                      )}
                                    </label>
                                    {isAdmin && st.id && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        style={{ padding: 4 }}
                                        disabled={busyStepId === st.id}
                                        onClick={() => handleDeleteInlineStep(action.id, st.id!)}
                                        aria-label={`Remover etapa ${st.title}`}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {isAdmin && (
                              <form
                                className="row-wrap"
                                style={{ gap: 6 }}
                                onSubmit={(e) => handleAddInlineStep(action.id, e)}
                              >
                                <input
                                  type="text"
                                  className="input"
                                  style={{ flex: 1, height: 36, fontSize: '0.84rem' }}
                                  value={newStepTextByAction[action.id] || ''}
                                  onChange={(e) =>
                                    setNewStepTextByAction((prev) => ({
                                      ...prev,
                                      [action.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="+ Adicionar etapa ao checklist deste projeto (Enter)..."
                                  aria-label={`Nova etapa para ${action.title}`}
                                />
                                <button
                                  type="submit"
                                  className="btn btn-secondary btn-sm"
                                  disabled={busyStepId === `add-${action.id}`}
                                >
                                  <Plus size={14} />
                                  <span>Etapa</span>
                                </button>
                              </form>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Readiness Index (Pendências) */}
                  {action.checklistItems.length > 0 && (
                    <div className="stack-md" style={{ gap: 8 }}>
                      <div className="row-wrap" style={{ justifyContent: 'space-between', fontSize: '0.84rem' }}>
                        <strong>
                          Prontidão: {action.readiness.resolved}/{action.readiness.total} pendências
                          resolvidas ({action.readiness.percentage}%)
                        </strong>
                        {action.readiness.pending > 0 && (
                          <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
                            Faltam {action.readiness.pending}: {action.readiness.missingTitles.join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${action.readiness.percentage}%`,
                            backgroundColor:
                              action.readiness.percentage === 100
                                ? 'var(--success)'
                                : 'var(--warning)',
                          }}
                        />
                      </div>
                      <div className="chip-grid">
                        {action.checklistItems.map((ci) => (
                          <label
                            key={ci.id}
                            className={`chip-toggle ${ci.resolved ? 'selected' : ''}`}
                            style={{ cursor: isAdmin ? 'pointer' : 'default' }}
                          >
                            <input
                              type="checkbox"
                              checked={ci.resolved}
                              disabled={!isAdmin || inTrash}
                              onChange={(e) =>
                                ci.id && handleToggleChecklist(action.id, ci.id, e.target.checked)
                              }
                            />
                            <span style={ci.resolved ? { textDecoration: 'line-through' } : undefined}>
                              {ci.title}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {action.assignments.length > 0 && (
                    <div className="row-wrap" style={{ gap: 6, fontSize: '0.82rem' }}>
                      <Users size={14} color="var(--text-secondary)" />
                      <span style={{ color: 'var(--text-secondary)' }}>Marcados:</span>
                      {action.assignments.map((asgn) => (
                        <span key={asgn.id} className="badge">
                          {asgn.userName}
                        </span>
                      ))}
                    </div>
                  )}

                  {action.attachments.length > 0 && (
                    <div className="row-wrap" style={{ gap: 8 }}>
                      {action.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={att.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="badge"
                        >
                          <Paperclip size={12} />
                          <span>{att.originalName}</span>
                        </a>
                      ))}
                    </div>
                  )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}

      {activeTab === 'lembretes' && (
        <>
          {/* Reminders (System, Email, Push, WhatsApp) */}
          <RemindersPanel
            indicatorYearId={data.indicatorYear.id}
            indicatorName={data.indicator.name}
            actions={data.actions}
            members={members}
            isAdmin={isAdmin}
          />

          {/* Item-Year Notes & Tagged Participants */}
          <form className="card form-stack" onSubmit={handleSaveYearMeta}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="card-title">Marcações e anotações deste item no ano</h2>
                <p className="card-subtitle">
                  Usuários marcados aqui recebem este item em &ldquo;Minhas ações&rdquo; (marcar não
                  concede permissão de edição a visualizadores).
                </p>
              </div>
            </div>

            <div className="field">
              <label>Usuários do distrito marcados neste item</label>
              <div className="chip-grid">
                {members.map((m) => {
                  const selected = taggedUserIds.includes(m.userId);
                  return (
                    <button
                      key={m.userId}
                      type="button"
                      disabled={!isAdmin}
                      className={`chip-toggle ${selected ? 'selected' : ''}`}
                      onClick={() =>
                        setTaggedUserIds((prev) =>
                          prev.includes(m.userId)
                            ? prev.filter((id) => id !== m.userId)
                            : [...prev, m.userId]
                        )
                      }
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field">
              <label htmlFor="year-notes">Anotações estratégicas do ano</label>
              <textarea
                id="year-notes"
                rows={2}
                className="textarea"
                value={yearNotes}
                onChange={(e) => setYearNotes(e.target.value)}
                disabled={!isAdmin}
                placeholder="Diretrizes gerais deste item para o ano..."
              />
            </div>

            {isAdmin && (
              <div>
                <button type="submit" className="btn btn-secondary" disabled={savingYearMeta}>
                  {savingYearMeta ? 'Salvando...' : 'Salvar marcações e anotações'}
                </button>
              </div>
            )}
          </form>
        </>
      )}

      {activeTab === 'mensagens' && (
        /* Private Conversation for this Item-Year */
        <ConversationBox
          targetType="INDICATOR_YEAR"
          targetId={data.indicatorYear.id}
          titleOverride={`Conversa privada — ${data.indicator.name} (Ano ${yearIndex})`}
        />
      )}

      {/* Action Wizard Modal */}
      {wizardOpen && isAdmin && indicatorId && (
        <ActionWizardModal
          indicatorId={indicatorId}
          indicatorName={data.indicator.name}
          yearIndex={yearIndex}
          calendarYear={data.indicatorYear.calendarYear}
          editingAction={editingAction}
          ministryAreas={ministryAreas}
          churches={churches}
          members={members}
          onClose={() => setWizardOpen(false)}
          onSaved={async () => {
            setWizardOpen(false);
            setFeedback({
              type: 'success',
              text: editingAction ? 'Ação atualizada com sucesso.' : 'Nova ação salva com sucesso.',
            });
            await refreshAll();
          }}
        />
      )}

      {/* Copy / Duplicate Modal */}
      {copyTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card form-stack">
            <h2 className="card-title">Duplicar ou copiar para outro ano</h2>
            <p className="card-subtitle">{copyTarget.title}</p>
            <div className="field">
              <label htmlFor="copy-year-select">Ano de destino</label>
              <select
                id="copy-year-select"
                className="select"
                value={copyYear}
                onChange={(e) => setCopyYear(Number(e.target.value))}
              >
                {data.years.map((y) => (
                  <option key={y.yearIndex} value={y.yearIndex}>
                    Ano {y.yearIndex} ({y.calendarYear})
                    {y.yearIndex === yearIndex ? ' — mesmo ano (duplicar)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setCopyTarget(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleDuplicateAction(copyTarget, copyYear)}
              >
                Confirmar cópia
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel with reason Modal */}
      {cancelTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card form-stack" onSubmit={handleCancelAction}>
            <h2 className="card-title">Cancelar ação</h2>
            <p className="card-subtitle">{cancelTarget.title}</p>
            <div className="field">
              <label htmlFor="cancel-reason-input">Motivo do cancelamento *</label>
              <textarea
                id="cancel-reason-input"
                rows={3}
                className="textarea"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                required
              />
            </div>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setCancelTarget(null)}>
                Voltar
              </button>
              <button type="submit" className="btn btn-danger">
                Confirmar cancelamento
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Trash confirmation Modal */}
      {deleteTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card stack-md">
            <h2 className="card-title">Enviar ação para a lixeira?</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
              <strong>{deleteTarget.title}</strong> poderá ser restaurada em até 30 dias.
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-danger" onClick={handleDeleteAction}>
                Enviar para lixeira
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Construction Project Modal */}
      {projectModalOpen && isAdmin && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card modal-card-lg form-stack" onSubmit={handleSaveProject}>
            <h2 className="card-title">
              {editingProject ? 'Editar projeto de obra' : 'Novo projeto de obra'}
            </h2>
            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="proj-name">Nome da obra / igreja *</label>
                <input
                  id="proj-name"
                  type="text"
                  className="input"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="proj-city">Cidade *</label>
                <input
                  id="proj-city"
                  type="text"
                  className="input"
                  value={projCity}
                  onChange={(e) => setProjCity(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label htmlFor="proj-budget-p">Orçamento previsto (R$)</label>
                <input
                  id="proj-budget-p"
                  type="text"
                  className="input"
                  value={projBudgetPlanned}
                  onChange={(e) => setProjBudgetPlanned(e.target.value)}
                  placeholder="0,00"
                />
              </div>
              <div className="field">
                <label htmlFor="proj-budget-s">Orçamento gasto (R$)</label>
                <input
                  id="proj-budget-s"
                  type="text"
                  className="input"
                  value={projBudgetSpent}
                  onChange={(e) => setProjBudgetSpent(e.target.value)}
                  placeholder="0,00"
                />
              </div>
            </div>

            <div className="field">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <label>
                  Etapas ponderadas (soma atual:{' '}
                  <strong style={{ color: stageWeightSum === 100 ? 'var(--success)' : 'var(--danger)' }}>
                    {stageWeightSum}%
                  </strong>{' '}
                  — deve somar 100%)
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setProjStages((s) => [
                      ...s,
                      { name: 'Nova etapa', weightPercent: 0, progressPercent: 0, completed: false, notes: null },
                    ])
                  }
                >
                  <Plus size={14} /> Etapa
                </button>
              </div>
              {projStages.map((st, idx) => (
                <div key={idx} className="inline-item-row">
                  <input
                    type="text"
                    className="input"
                    value={st.name}
                    onChange={(e) =>
                      setProjStages((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                      )
                    }
                    required
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="input"
                    value={st.weightPercent}
                    onChange={(e) =>
                      setProjStages((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, weightPercent: Number(e.target.value) } : item
                        )
                      )
                    }
                    title="Peso %"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="input"
                    value={st.progressPercent}
                    onChange={(e) =>
                      setProjStages((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                progressPercent: Number(e.target.value),
                                completed: Number(e.target.value) === 100,
                              }
                            : item
                        )
                      )
                    }
                    title="Avanço %"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setProjStages((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remover etapa"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setProjectModalOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingProject || stageWeightSum !== 100}
              >
                {savingProject ? 'Salvando...' : 'Salvar obra'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
