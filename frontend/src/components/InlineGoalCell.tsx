import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, ListChecks } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import {
  formatYearCellDisplay,
  type IndicatorYearSummary,
  type MeasurementType,
} from '../lib/indicators';

interface InlineGoalCellProps {
  pillarCode: string;
  indicatorId: string;
  indicatorName: string;
  measurementType: MeasurementType;
  ys: IndicatorYearSummary;
  accent: string;
  fastEditMode: boolean;
  onOpenChecklist?: () => void;
}

export function InlineGoalCell({
  pillarCode,
  indicatorId,
  indicatorName,
  measurementType,
  ys,
  accent,
  fastEditMode,
  onOpenChecklist,
}: InlineGoalCellProps) {
  const queryClient = useQueryClient();
  const initialVal =
    ys.targetValue !== null && ys.targetValue !== undefined ? String(ys.targetValue) : '';
  const [val, setVal] = useState(initialVal);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setVal(ys.targetValue !== null && ys.targetValue !== undefined ? String(ys.targetValue) : '');
  }, [ys.targetValue]);

  const toUrl = `/indicadores/${pillarCode}/${indicatorId}/ano/${ys.yearIndex}`;

  async function saveTarget() {
    const trimmed = val.trim();
    const numericVal = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && (Number.isNaN(numericVal) || numericVal! < 0)) {
      return;
    }
    const prevVal = ys.targetValue ?? null;
    if (numericVal === prevVal) return;

    setSaving(true);
    try {
      await apiRequest(`/api/goals/${indicatorId}/years/${ys.yearIndex}/quick-target`, {
        method: 'PATCH',
        body: { targetValue: numericVal },
      });
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1400);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['indicators-catalog'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['onboarding'] }),
        queryClient.invalidateQueries({ queryKey: ['reports-summary'] }),
      ]);
    } catch {
      // keep previous value if failed
    } finally {
      setSaving(false);
    }
  }

  if (fastEditMode) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 6px',
          borderRadius: 'var(--radius-sm)',
          border: `1px solid ${savedFlash ? 'var(--success)' : val.trim() !== '' ? accent : 'var(--border)'}`,
          backgroundColor: 'var(--surface)',
        }}
      >
        <input
          type="number"
          step="any"
          min={0}
          value={val}
          disabled={saving}
          onChange={(e) => setVal(e.target.value)}
          onBlur={() => void saveTarget()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          placeholder={measurementType === 'PERCENTAGE' ? '%' : 'Meta'}
          aria-label={`Meta de ${indicatorName} — Ano ${ys.yearIndex} (${ys.calendarYear})`}
          style={{
            width: '100%',
            minWidth: 56,
            border: 'none',
            background: 'transparent',
            color: 'var(--text)',
            fontSize: '0.88rem',
            fontWeight: 600,
            textAlign: 'center',
            outline: 'none',
          }}
        />
        {measurementType === 'PERCENTAGE' && (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>%</span>
        )}
        {savedFlash ? (
          <Check size={14} color="var(--success)" aria-label="Salvo" />
        ) : (
          <Link
            to={toUrl}
            title="Abrir planejamento completo deste ano"
            aria-label={`Abrir ${indicatorName} Ano ${ys.yearIndex}`}
            style={{ color: 'var(--text-secondary)', display: 'inline-flex', padding: 2 }}
          >
            <ExternalLink size={13} />
          </Link>
        )}
      </div>
    );
  }

  const cell = formatYearCellDisplay(measurementType, ys);
  const previews = ys.actionPreviews ?? [];
  const hasProgress = ys.progressPercent !== null && ys.progressPercent !== undefined;

  if (!cell.filled) {
    return (
      <Link
        to={toUrl}
        className="year-cell-link"
        style={{
          flexDirection: 'column',
          gap: 2,
          padding: '8px 10px',
          borderStyle: 'dashed',
        }}
      >
        <span style={{ fontWeight: 500, color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
          {cell.primary}
        </span>
      </Link>
    );
  }

  return (
    <div
      className="year-cell-link"
      style={{
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: 4,
        padding: '8px 10px',
        borderColor: accent,
        borderStyle: 'solid',
        backgroundColor: 'var(--primary-soft)',
        textAlign: 'left',
      }}
    >
      <Link
        to={toUrl}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6,
          textDecoration: 'none',
          color: 'var(--text)',
        }}
      >
        <span style={{ fontWeight: 700, fontSize: '0.82rem' }}>{cell.primary}</span>
        {hasProgress && (
          <span style={{ fontSize: '0.74rem', fontWeight: 700, color: accent }}>
            {Math.round(ys.progressPercent!)}%
          </span>
        )}
      </Link>

      {/* Show ACTUAL action names & checklist step counts right inside the cell! */}
      {previews.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {previews.slice(0, 2).map((act) => (
            <div
              key={act.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 4,
                fontSize: '0.73rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textDecoration: act.status === 'DONE' ? 'line-through' : undefined,
                }}
              >
                {act.status === 'DONE' ? '✓' : '•'} {act.title}
              </span>
              {act.stepsTotal > 0 && (
                <span style={{ whiteSpace: 'nowrap', fontWeight: 600, color: accent }}>
                  {act.stepsDone}/{act.stepsTotal}
                </span>
              )}
            </div>
          ))}
          {previews.length > 2 && (
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              +{previews.length - 2} outra(s)
            </span>
          )}
        </div>
      ) : (
        cell.secondary && (
          <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
            {cell.secondary}
          </span>
        )
      )}

      {onOpenChecklist && (previews.length > 0 || measurementType === 'ACTIONS') && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenChecklist();
          }}
          style={{
            marginTop: 2,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            fontSize: '0.73rem',
            fontWeight: 600,
            color: accent,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 6,
            padding: '3px 7px',
            cursor: 'pointer',
          }}
        >
          <ListChecks size={12} />
          <span>Checklist</span>
        </button>
      )}
    </div>
  );
}
