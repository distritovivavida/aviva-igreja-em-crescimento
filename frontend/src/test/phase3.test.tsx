import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ActionWizardModal } from '../components/ActionWizardModal';

describe('Phase 3 — Frontend tests (Action Wizard auto-draft and multi-step planning)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-saves draft while filling ActionWizardModal and navigates all 4 steps', () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <ActionWizardModal
        indicatorId="ind-1"
        indicatorName="Treinamentos"
        yearIndex={1}
        calendarYear={2027}
        editingAction={null}
        ministryAreas={[{ id: 'area-1', code: 'sonoplastia', name: 'Sonoplastia', isSystemDefault: true }]}
        churches={[]}
        members={[{ userId: 'u-1', name: 'Pr. João', email: 'joao@adventistas.org', role: 'PRIMARY_ADMIN', avatarUrl: null }]}
        onClose={onClose}
        onSaved={onSaved}
      />
    );

    const titleInput = screen.getByLabelText(/título da ação/i);
    fireEvent.change(titleInput, { target: { value: 'Treinamento de Sonoplastia' } });

    const draftRaw = localStorage.getItem('aviva_action_draft_ind-1_1');
    expect(draftRaw).toBeTruthy();
    expect(JSON.parse(draftRaw!).title).toBe('Treinamento de Sonoplastia');

    // Step 2: Quando e Onde
    fireEvent.click(screen.getByRole('tab', { name: /2\. quando e onde/i }));
    expect(screen.getByLabelText(/data inicial/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/durante quanto tempo/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/unidade de duração/i)).toBeInTheDocument();

    // Step 3: Quem, Como e Com quê
    fireEvent.click(screen.getByRole('tab', { name: /3\. quem, como e com quê/i }));
    expect(screen.getByLabelText(/orçamento previsto/i)).toBeInTheDocument();

    // Step 4: Pendências e Riscos
    fireEvent.click(screen.getByRole('tab', { name: /4\. pendências e riscos/i }));
    expect(screen.getByLabelText(/riscos e obstáculos/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/plano b/i)).toBeInTheDocument();
  });
});
