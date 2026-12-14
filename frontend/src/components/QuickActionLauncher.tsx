import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { CatalogResponse } from '../lib/indicators';
import type { ChurchItem } from '../pages/ChurchesPage';
import { ActionWizardModal } from './ActionWizardModal';

interface QuickActionLauncherProps {
  defaultYearIndex: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function QuickActionLauncher({
  defaultYearIndex,
  onClose,
  onSaved,
}: QuickActionLauncherProps) {
  const queryClient = useQueryClient();

  const catalogQuery = useQuery({
    queryKey: ['indicators-catalog'],
    queryFn: () => apiRequest<CatalogResponse>('/api/indicators/catalog'),
  });

  const churchesQuery = useQuery({
    queryKey: ['churches-simple'],
    queryFn: () => apiRequest<{ churches: ChurchItem[] }>('/api/churches'),
  });

  const catalog = catalogQuery.data;
  const churches = churchesQuery.data?.churches ?? [];

  const [pillarCode, setPillarCode] = useState('01-lideranca');
  const [indicatorId, setIndicatorId] = useState('');
  const [yearIndex, setYearIndex] = useState(defaultYearIndex);
  const [step, setStep] = useState<'pick' | 'wizard'>('pick');

  const selectedPillar =
    catalog?.pillars.find((p) => p.code === pillarCode) ?? catalog?.pillars[0];
  const pillarItems = selectedPillar?.items ?? [];
  const selectedItemObj = pillarItems.find((i) => i.id === indicatorId) ?? pillarItems[0];
  const effectiveIndicatorId = selectedItemObj?.id || '';
  const selectedYearObj = catalog?.years.find((y) => y.yearIndex === yearIndex);

  if (step === 'wizard' && catalog && selectedItemObj && selectedYearObj) {
    return (
      <ActionWizardModal
        indicatorId={selectedItemObj.id}
        indicatorName={selectedItemObj.name}
        yearIndex={yearIndex}
        calendarYear={selectedYearObj.calendarYear}
        editingAction={null}
        ministryAreas={catalog.ministryAreas}
        churches={churches}
        members={catalog.districtMembers}
        onClose={onClose}
        onSaved={async () => {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
            queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
            queryClient.invalidateQueries({ queryKey: ['my-actions'] }),
            queryClient.invalidateQueries({ queryKey: ['onboarding'] }),
            queryClient.invalidateQueries({ queryKey: ['kanban'] }),
            queryClient.invalidateQueries({ queryKey: ['calendar-events'] }),
          ]);
          await onSaved();
          onClose();
        }}
      />
    );
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="quick-act-title">
      <div className="modal-card stack-md">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2 id="quick-act-title" className="card-title">
              <Plus size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Nova ação rápida
            </h2>
            <p className="card-subtitle">
              Escolha em qual indicador, item e ano esta ação pertence.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        {catalogQuery.isLoading || !catalog ? (
          <div className="loading-screen" style={{ minHeight: 120 }}>
            <div className="spinner" aria-hidden="true" />
            <span>Carregando indicadores...</span>
          </div>
        ) : (
          <div className="form-stack">
            <div className="field">
              <label htmlFor="qa-pillar">1. Indicador</label>
              <select
                id="qa-pillar"
                className="select"
                value={selectedPillar?.code || ''}
                onChange={(e) => {
                  const code = e.target.value;
                  setPillarCode(code);
                  const pil = catalog.pillars.find((p) => p.code === code);
                  setIndicatorId(pil?.items[0]?.id || '');
                }}
              >
                {catalog.pillars.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="qa-item">2. Item da ficha</label>
              <select
                id="qa-item"
                className="select"
                value={effectiveIndicatorId}
                onChange={(e) => setIndicatorId(e.target.value)}
              >
                {pillarItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="qa-year">3. Ano do ciclo</label>
              <select
                id="qa-year"
                className="select"
                value={yearIndex}
                onChange={(e) => setYearIndex(Number(e.target.value))}
              >
                {catalog.years.map((y) => (
                  <option key={y.yearIndex} value={y.yearIndex}>
                    Ano {y.yearIndex} ({y.calendarYear})
                  </option>
                ))}
              </select>
            </div>

            <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!effectiveIndicatorId}
                onClick={() => setStep('wizard')}
              >
                Continuar para a ação →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
