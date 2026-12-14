import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Pencil,
  Plus,
  Settings2,
  Tags,
  Trash2,
  Zap,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { InlineGoalCell } from '../components/InlineGoalCell';
import { ProjectChecklistDrawer } from '../components/ProjectChecklistDrawer';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  MEASUREMENT_LABELS,
  type CatalogIndicatorItem,
  type CatalogResponse,
  type MeasurementType,
  type NumberMode,
} from '../lib/indicators';
import { useTheme } from '../lib/theme';

export function PillarPage() {
  const { pillarCode } = useParams();
  const { session } = useAuth();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const isAdmin =
    session?.membership.role === 'PRIMARY_ADMIN' || session?.membership.role === 'ADMIN';

  const [showInactive, setShowInactive] = useState(false);
  const [fastEditMode, setFastEditMode] = useState(false);
  const [drawerTarget, setDrawerTarget] = useState<{
    pillarCode: string;
    indicatorId: string;
    yearIndex: number;
    accent: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'danger'; text: string } | null>(
    null
  );

  // Add custom indicator modal
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemType, setNewItemType] = useState<MeasurementType>('ACTIONS');
  const [newItemNumberMode, setNewItemNumberMode] = useState<NumberMode>('ACCUMULATED');
  const [savingItem, setSavingItem] = useState(false);

  // Configure item modal
  const [configItem, setConfigItem] = useState<CatalogIndicatorItem | null>(null);
  const [cfgName, setCfgName] = useState('');
  const [cfgType, setCfgType] = useState<MeasurementType>('ACTIONS');
  const [cfgNumberMode, setCfgNumberMode] = useState<NumberMode>('ACCUMULATED');
  const [cfgActive, setCfgActive] = useState(true);

  // Manage ministry areas modal
  const [areasOpen, setAreasOpen] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');

  const catalogQuery = useQuery({
    queryKey: ['indicators-catalog', isAdmin && showInactive],
    queryFn: () =>
      apiRequest<CatalogResponse>(
        `/api/indicators/catalog${isAdmin && showInactive ? '?includeInactive=true' : ''}`
      ),
  });

  if (catalogQuery.isLoading) {
    return (
      <div className="loading-screen">
        <div className="spinner" aria-hidden="true" />
        <span>Carregando indicador...</span>
      </div>
    );
  }

  const catalog = catalogQuery.data;
  const pillar = catalog?.pillars.find((p) => p.code === pillarCode);

  if (!catalog || !pillar) {
    return (
      <div className="stack-md">
        <div className="alert alert-danger">
          <AlertCircle size={18} />
          <span>Indicador não encontrado.</span>
        </div>
        <Link to="/indicadores" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
          Voltar para Ficha Geral
        </Link>
      </div>
    );
  }

  const accent = resolvedTheme === 'dark' ? pillar.colorDark : pillar.colorLight;

  function openConfigModal(item: CatalogIndicatorItem) {
    setConfigItem(item);
    setCfgName(item.name);
    setCfgType(item.measurementType);
    setCfgNumberMode(item.numberMode || 'ACCUMULATED');
    setCfgActive(item.active);
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    if (!pillar) return;
    setSavingItem(true);
    setFeedback(null);
    try {
      await apiRequest('/api/indicators', {
        method: 'POST',
        body: {
          pillarId: pillar.id,
          name: newItemName,
          measurementType: newItemType,
          numberMode: newItemType === 'NUMBER' ? newItemNumberMode : null,
        },
      });
      setAddItemOpen(false);
      setNewItemName('');
      setFeedback({ type: 'success', text: 'Novo item extra adicionado ao indicador.' });
      await queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao criar item extra.',
      });
    } finally {
      setSavingItem(false);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configItem) return;
    setSavingItem(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/indicators/${configItem.id}/config`, {
        method: 'PATCH',
        body: {
          customName: cfgName.trim() !== configItem.defaultName ? cfgName.trim() : null,
          measurementType: cfgType,
          numberMode: cfgType === 'NUMBER' ? cfgNumberMode : null,
          active: cfgActive,
        },
      });
      setConfigItem(null);
      setFeedback({ type: 'success', text: 'Configuração do item atualizada.' });
      await queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao atualizar configuração.',
      });
    } finally {
      setSavingItem(false);
    }
  }

  async function handleAddArea(e: React.FormEvent) {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    try {
      await apiRequest('/api/indicators/areas', {
        method: 'POST',
        body: { name: newAreaName.trim() },
      });
      setNewAreaName('');
      await queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao adicionar área.',
      });
    }
  }

  async function handleRemoveArea(areaId: string) {
    try {
      await apiRequest(`/api/indicators/areas/${areaId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        text: err instanceof ApiError ? err.message : 'Erro ao remover área.',
      });
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <nav className="breadcrumb" aria-label="Caminho">
            <Link to="/indicadores">Ficha Geral</Link>
            <span>›</span>
            <span>{pillar.name}</span>
          </nav>
          <div className="row-wrap" style={{ gap: 10 }}>
            <span
              className="pillar-dot"
              style={{ backgroundColor: accent, width: 16, height: 16 }}
              aria-hidden="true"
            />
            <h1 className="page-title">{pillar.name}</h1>
            {isAdmin && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title="Renomear esta ênfase"
                onClick={async () => {
                  const novoNome = window.prompt('Novo nome da ênfase:', pillar.name);
                  if (!novoNome || novoNome.trim() === pillar.name) return;
                  try {
                    await apiRequest(`/api/indicators/pillars/${pillar.id}`, {
                      method: 'PATCH',
                      body: { name: novoNome.trim() },
                    });
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
                      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
                    ]);
                    setFeedback({ type: 'success', text: 'Nome da ênfase atualizado!' });
                  } catch (err) {
                    setFeedback({
                      type: 'danger',
                      text: err instanceof ApiError ? err.message : 'Erro ao renomear ênfase.',
                    });
                  }
                }}
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="page-subtitle">
            Escolha um item e um ano ({catalog.years[0]?.calendarYear}–
            {catalog.years[3]?.calendarYear}) para planejar e acompanhar as ações do distrito.
          </p>
        </div>

        {isAdmin && (
          <div className="row-wrap">
            <button
              type="button"
              className={`btn ${fastEditMode ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFastEditMode((v) => !v)}
            >
              <Zap size={16} aria-hidden="true" />
              <span>{fastEditMode ? 'Concluir metas rápido' : 'Preencher metas rápido'}</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setAreasOpen(true)}>
              <Tags size={17} aria-hidden="true" />
              <span>Áreas / Ministérios</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setAddItemOpen(true)}>
              <Plus size={18} aria-hidden="true" />
              <span>Novo item extra</span>
            </button>
          </div>
        )}
      </div>

      {fastEditMode && (
        <div className="alert alert-info" role="status">
          <span>
            <strong>Modo rápido ativo:</strong> digite a meta de cada ano e aperte{' '}
            <strong>Tab</strong> ou <strong>Enter</strong> para salvar automaticamente. Use o ícone{' '}
            <strong>↗</strong> para abrir as ações daquele ano.
          </span>
        </div>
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

      {isAdmin && (
        <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
          <label className="checkbox-row" style={{ padding: 0 }}>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            <span>Mostrar itens desativados</span>
          </label>
        </div>
      )}

      <div className="ficha-table-wrap">
        <table className="ficha-table">
          <thead>
            <tr>
              <th style={{ width: '34%' }}>Item</th>
              {catalog.years.map((y) => (
                <th key={y.yearIndex} style={{ textAlign: 'center' }}>
                  Ano {y.yearIndex} ({y.calendarYear})
                </th>
              ))}
              {isAdmin && <th style={{ width: 90, textAlign: 'right' }}>Opções</th>}
            </tr>
          </thead>
          <tbody>
            {pillar.items.map((item) => (
              <tr key={item.id} style={!item.active ? { opacity: 0.6 } : undefined}>
                <td>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <strong>{item.name}</strong>
                    {!item.isSystemDefault && <span className="badge badge-primary">Extra</span>}
                    {!item.active && <span className="badge">Desativado</span>}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {MEASUREMENT_LABELS[item.measurementType]}
                    {item.numberMode
                      ? ` • ${item.numberMode === 'ACCUMULATED' ? 'Acumulado' : 'Total'}`
                      : ''}
                  </div>
                </td>

                {item.yearSummaries.map((ys) => (
                  <td key={ys.yearIndex}>
                    <InlineGoalCell
                      pillarCode={pillar.code}
                      indicatorId={item.id}
                      indicatorName={item.name}
                      measurementType={item.measurementType}
                      ys={ys}
                      accent={accent}
                      fastEditMode={isAdmin && fastEditMode}
                      onOpenChecklist={() =>
                        setDrawerTarget({
                          pillarCode: pillar.code,
                          indicatorId: item.id,
                          yearIndex: ys.yearIndex,
                          accent,
                        })
                      }
                    />
                  </td>
                ))}

                {isAdmin && (
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openConfigModal(item)}
                      aria-label={`Configurar ${item.name}`}
                      title="Configurar item"
                    >
                      <Settings2 size={16} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {addItemOpen && isAdmin && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="add-item-title">
          <form className="modal-card form-stack" onSubmit={handleCreateItem}>
            <h2 id="add-item-title" className="card-title">
              Novo item extra em {pillar.name}
            </h2>
            <div className="field">
              <label htmlFor="new-item-name">Nome do item</label>
              <input
                id="new-item-name"
                type="text"
                className="input"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="new-item-type">Tipo de medição</label>
              <select
                id="new-item-type"
                className="select"
                value={newItemType}
                onChange={(e) => setNewItemType(e.target.value as MeasurementType)}
              >
                <option value="ACTIONS">Ações</option>
                <option value="RECURRENT">Recorrente</option>
                <option value="CONSTRUCTION">Obra</option>
                <option value="PERCENTAGE">Percentual (%)</option>
                <option value="NUMBER">Número</option>
              </select>
            </div>
            {newItemType === 'NUMBER' && (
              <div className="field">
                <label htmlFor="new-item-mode">Modo numérico</label>
                <select
                  id="new-item-mode"
                  className="select"
                  value={newItemNumberMode}
                  onChange={(e) => setNewItemNumberMode(e.target.value as NumberMode)}
                >
                  <option value="ACCUMULATED">Acumulado (soma dos lançamentos)</option>
                  <option value="TOTAL">Total (comparação atual vs base)</option>
                </select>
              </div>
            )}
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setAddItemOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingItem}>
                {savingItem ? 'Salvando...' : 'Criar item'}
              </button>
            </div>
          </form>
        </div>
      )}

      {configItem && isAdmin && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cfg-item-title">
          <form className="modal-card form-stack" onSubmit={handleSaveConfig}>
            <h2 id="cfg-item-title" className="card-title">
              Configurar item
            </h2>
            <div className="field">
              <label htmlFor="cfg-name">Nome exibido no distrito</label>
              <input
                id="cfg-name"
                type="text"
                className="input"
                value={cfgName}
                onChange={(e) => setCfgName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-type">Tipo de medição</label>
              <select
                id="cfg-type"
                className="select"
                value={cfgType}
                onChange={(e) => setCfgType(e.target.value as MeasurementType)}
              >
                <option value="ACTIONS">Ações</option>
                <option value="RECURRENT">Recorrente</option>
                <option value="CONSTRUCTION">Obra</option>
                <option value="PERCENTAGE">Percentual (%)</option>
                <option value="NUMBER">Número</option>
              </select>
            </div>
            {cfgType === 'NUMBER' && (
              <div className="field">
                <label htmlFor="cfg-mode">Modo numérico</label>
                <select
                  id="cfg-mode"
                  className="select"
                  value={cfgNumberMode}
                  onChange={(e) => setCfgNumberMode(e.target.value as NumberMode)}
                >
                  <option value="ACCUMULATED">Acumulado</option>
                  <option value="TOTAL">Total</option>
                </select>
              </div>
            )}
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={cfgActive}
                onChange={(e) => setCfgActive(e.target.checked)}
              />
              <span>Item ativo no distrito</span>
            </label>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfigItem(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingItem}>
                {savingItem ? 'Salvando...' : 'Salvar configuração'}
              </button>
            </div>
          </form>
        </div>
      )}

      {areasOpen && isAdmin && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="areas-modal-title">
          <div className="modal-card stack-md">
            <h2 id="areas-modal-title" className="card-title">
              Áreas e Ministérios ({catalog.ministryAreas.length})
            </h2>
            <form className="row-wrap" onSubmit={handleAddArea}>
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                placeholder="Adicionar nova área ou ministério..."
                value={newAreaName}
                onChange={(e) => setNewAreaName(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Adicionar
              </button>
            </form>
            <div className="stack-md" style={{ maxHeight: 300, overflowY: 'auto' }}>
              {catalog.ministryAreas.map((a) => (
                <div key={a.id} className="session-item" style={{ padding: '8px 12px' }}>
                  <span>{a.name}</span>
                  {a.isSystemDefault ? (
                    <span className="badge">Padrão</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleRemoveArea(a.id)}
                      aria-label={`Remover ${a.name}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setAreasOpen(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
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
}
