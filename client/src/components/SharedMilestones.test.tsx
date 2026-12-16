import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
const hook = vi.fn();
vi.mock('@/hooks/useSharedMilestones', () => ({ useSharedMilestones: (...args: unknown[]) => hook(...args) }));
import SharedMilestones from './SharedMilestones';
beforeEach(() => hook.mockReset());
it('separates loading, errors/retry and a successfully empty history', () => {
  const retry = vi.fn(); hook.mockReturnValue({ rows: [], loaded: false, error: null, retry });
  const view = render(<SharedMilestones userId="alice" connected />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading'); expect(screen.queryByText(/Complete a duo/)).toBeNull();
  hook.mockReturnValue({ rows: [], loaded: false, error: 'Unavailable', retry }); view.rerender(<SharedMilestones userId="alice" connected />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry milestones' })); expect(retry).toHaveBeenCalledOnce();
  hook.mockReturnValue({ rows: [], loaded: true, error: null, retry }); view.rerender(<SharedMilestones userId="alice" connected />);
  expect(screen.getByText('Complete a duo round to start milestones together.')).toBeVisible();
});
it('shows achieved badges and exact next progress from saved duo totals', () => {
  hook.mockReturnValue({ rows: [{ partnerId: 'bob', partnerName: 'Bob', seconds: 3600, rounds: 10, streak: null }], loaded: true, error: null });
  render(<SharedMilestones userId="alice" connected />);
  expect(screen.getByText('10 rounds together')).toBeVisible(); expect(screen.getByText('First shared hour')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: '25 rounds together with Bob' })).toHaveAttribute('aria-valuenow', '40');
  expect(screen.getByRole('progressbar', { name: '10 hours together with Bob' })).toHaveAttribute('aria-valuenow', '10');
  expect(screen.queryByText(/grew|new milestone/i)).toBeNull();
});
it('shows each partner its own streak and leaves streaks out when unavailable', () => {
  hook.mockReturnValue({ loaded: true, error: null, rows: [
    { partnerId: 'bob', partnerName: 'Bob', seconds: 600, rounds: 2, streak: { current: 2, best: 3 } },
    { partnerId: 'cy', partnerName: 'Cy', seconds: 600, rounds: 2, streak: { current: 0, best: 1 } },
    { partnerId: 'di', partnerName: 'Di', seconds: 600, rounds: 2, streak: null },
  ] });
  render(<SharedMilestones userId="alice" connected />);
  const card = (name: string) => screen.getByRole('heading', { name: `With ${name}` }).closest('article')!;
  expect(card('Bob')).toHaveTextContent('2 shared days in a row · best 3');
  expect(card('Cy')).toHaveTextContent('Best: 1 shared day in a row. Any day together starts a new one.');
  expect(card('Di')).not.toHaveTextContent(/in a row/);
  expect(screen.getByText(/A missed day never takes a milestone away/)).toBeVisible();
});
