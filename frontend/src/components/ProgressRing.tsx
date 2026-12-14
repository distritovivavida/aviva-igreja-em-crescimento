export type TrafficLight = 'GREEN' | 'YELLOW' | 'RED' | 'GRAY';

export const FAROL_META: Record<
  TrafficLight,
  { label: string; colorVar: string; bgVar: string }
> = {
  GREEN: { label: 'Verde — No ritmo', colorVar: 'var(--success)', bgVar: 'var(--success-bg)' },
  YELLOW: { label: 'Amarelo — Atenção', colorVar: 'var(--warning)', bgVar: 'var(--warning-bg)' },
  RED: { label: 'Vermelho — Crítico', colorVar: 'var(--danger)', bgVar: 'var(--danger-bg)' },
  GRAY: { label: 'Cinza — Sem meta', colorVar: 'var(--text-secondary)', bgVar: 'var(--surface-subtle)' },
};

export function FarolBadge({
  farol,
  hasGoal,
  calendarYear,
}: {
  farol: TrafficLight;
  hasGoal?: boolean;
  calendarYear?: number;
}) {
  if (farol === 'GRAY' && hasGoal) {
    return (
      <span
        className="badge"
        style={{
          backgroundColor: 'var(--primary-soft)',
          color: 'var(--primary)',
          borderColor: 'transparent',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: 'var(--primary)',
            display: 'inline-block',
          }}
          aria-hidden="true"
        />
        <span>{calendarYear ? `Planejado (${calendarYear})` : 'Planejado — ano futuro'}</span>
      </span>
    );
  }

  const meta = FAROL_META[farol];
  return (
    <span
      className="badge"
      style={{
        backgroundColor: meta.bgVar,
        color: meta.colorVar,
        borderColor: 'transparent',
      }}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          backgroundColor: meta.colorVar,
          display: 'inline-block',
        }}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

interface ProgressRingProps {
  percent: number | null;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}

export function ProgressRing({
  percent,
  size = 112,
  strokeWidth = 10,
  color = 'var(--primary)',
  label,
}: ProgressRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const dashOffset = circumference - (clamped / 100) * circumference;
  const display = percent === null ? '—' : `${percent}%`;

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
      role="img"
      aria-label={label ? `${label}: ${display}` : `Progresso: ${display}`}
    >
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={percent === null ? 'var(--border-strong)' : color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.35s ease' }}
        />
      </svg>
      <span
        style={{
          position: 'absolute',
          fontFamily: 'var(--font-heading)',
          fontWeight: 700,
          fontSize: size >= 100 ? '1.25rem' : '0.95rem',
          color: 'var(--text)',
        }}
      >
        {display}
      </span>
    </div>
  );
}
