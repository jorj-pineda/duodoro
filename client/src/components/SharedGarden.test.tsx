import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
const hook = vi.fn();
vi.mock('@/hooks/useSharedMilestones', () => ({ useSharedMilestones: (...args: unknown[]) => hook(...args) }));
import SharedGarden from './SharedGarden';
import SharedMilestones from './SharedMilestones';

it('describes what has grown and how far the next unlock is', () => {
  render(<SharedGarden rounds={16} partnerName="Bob" />);
  expect(screen.getByRole('img', { name: 'Garden with Bob: 5 flowers in bloom, 1 flower growing, stepping stones, a sapling and a little pond.' })).toBeVisible();
  expect(screen.getByText('Next: a shade tree in 9 rounds. Every saved round helps a flower grow.')).toBeVisible();
});

it('starts as an empty plot and ends in full bloom', () => {
  const view = render(<SharedGarden rounds={0} partnerName="Bob" />);
  expect(screen.getByRole('img', { name: 'Garden with Bob: an empty plot, ready for a first sprout.' })).toBeVisible();
  expect(screen.getByText(/Next: the first sprout in 1 round\./)).toBeVisible();
  view.rerender(<SharedGarden rounds={140} partnerName="Bob" />);
  expect(screen.getByRole('img', { name: /33 flowers in bloom, stepping stones, a little pond, a shade tree, a bench for two, a blossom tree, a lantern and butterflies\.$/ })).toBeVisible();
  expect(screen.getByText('In full bloom, grown by both of you.')).toBeVisible();
  expect(screen.queryByText(/Next:/)).toBeNull();
});

it('grows a separate garden for each partner after their next milestones', () => {
  hook.mockReturnValue({ loaded: true, error: null, retry: vi.fn(), rows: [
    { partnerId: 'bob', partnerName: 'Bob', seconds: 3600, rounds: 10 },
    { partnerId: 'cy', partnerName: 'Cy', seconds: 600, rounds: 2 },
  ] });
  render(<SharedMilestones userId="alice" connected />);
  const card = (name: string) => screen.getByRole('heading', { name: `With ${name}` }).closest('article')!;
  const bob = within(card('Bob')).getByRole('img', { name: /^Garden with Bob: 3 flowers in bloom, 1 flower growing, stepping stones and a sapling\.$/ });
  expect(within(card('Cy')).getByRole('img', { name: 'Garden with Cy: 1 flower growing.' })).toBeVisible();
  const next = within(card('Bob')).getByRole('progressbar', { name: '10 hours together with Bob' });
  expect(next.compareDocumentPosition(bob) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(bob.querySelectorAll('svg [fill]').length).toBeGreaterThan(0);
});
