import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FarolBadge, ProgressRing } from '../components/ProgressRing';

describe('Phase 4 — Frontend components tests (ProgressRing & FarolBadge accessibility)', () => {
  it('renders numeric percentage and accessible aria-label in ProgressRing', () => {
    render(<ProgressRing percent={75} label="Progresso geral" />);
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Progresso geral: 75%' })).toBeInTheDocument();
  });

  it('renders text alternatives alongside color in FarolBadge', () => {
    const { rerender } = render(<FarolBadge farol="GREEN" />);
    expect(screen.getByText(/verde — no ritmo/i)).toBeInTheDocument();

    rerender(<FarolBadge farol="RED" />);
    expect(screen.getByText(/vermelho — crítico/i)).toBeInTheDocument();

    rerender(<FarolBadge farol="GRAY" />);
    expect(screen.getByText(/cinza — sem meta/i)).toBeInTheDocument();

    rerender(<FarolBadge farol="GRAY" hasGoal calendarYear={2027} />);
    expect(screen.getByText(/planejado \(2027\)/i)).toBeInTheDocument();
  });
});
