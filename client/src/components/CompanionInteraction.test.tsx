import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CompanionInteraction from './CompanionInteraction';
import ScenePixel from './SceneScale';
import type { RoomReaction } from '@/lib/sessionTypes';
afterEach(() => vi.useRealTimers());
const heart: RoomReaction = { id: 'r1', sessionId: 'room', playerId: 'me', reaction: 'heart', target: 'companion', pet: 'cat' };
it('exposes a touch target without changing the sprite dimensions and waits for confirmed interaction', async () => {
  vi.useFakeTimers();
  const send = vi.fn().mockResolvedValue(null);
  const view = render(<CompanionInteraction name="Mochi" label="Your cat" connected onPet={send}><svg width="21" height="15" /></CompanionInteraction>);
  expect(view.container.querySelector('svg')).toHaveAttribute('height', '15');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pet Mochi' })));
  expect(screen.getByRole('button')).toBeDisabled();
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByRole('button')).toBeEnabled();
  expect(send).toHaveBeenCalledTimes(1);
});
it('shows errors and permits retry, while partner art remains read-only', async () => {
  const send = vi.fn().mockResolvedValue('Wait a moment');
  const view = render(<CompanionInteraction name="Mochi" label="Your cat" connected onPet={send}><svg /></CompanionInteraction>);
  await act(async () => fireEvent.click(screen.getByRole('button')));
  expect(screen.getByRole('alert')).toHaveTextContent('Wait a moment');
  expect(screen.getByRole('button')).toBeEnabled();
  expect(screen.queryByRole('img', { name: 'Mochi was petted' })).toBeNull();
  view.rerender(<CompanionInteraction name="Buddy" label="Partner dog"><svg /></CompanionInteraction>);
  expect(screen.queryByRole('button')).toBeNull();
});
it('pats only for the confirmed room reaction, on the owner and partner screens alike', async () => {
  const send = vi.fn().mockResolvedValue(null);
  const mine = render(<CompanionInteraction name="Mochi" label="Your cat" connected onPet={send}><svg /></CompanionInteraction>);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pet Mochi' })));
  expect(screen.queryByRole('img', { name: 'Mochi was petted' })).toBeNull();
  mine.rerender(<CompanionInteraction name="Mochi" label="Your cat" connected onPet={send} reaction={heart}><svg /></CompanionInteraction>);
  expect(screen.getByRole('img', { name: 'Mochi was petted' })).toBeInTheDocument();
  mine.unmount();
  render(<CompanionInteraction name="Mochi" label="Alex’s cat" reaction={heart}><svg /></CompanionInteraction>);
  expect(screen.getByRole('img', { name: 'Mochi was petted' })).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
});
it('draws the hand and heart on the scene art pixel, outlined like other reactions', () => {
  const view = render(<ScenePixel value={2}><CompanionInteraction name="Mochi" label="Your cat" reaction={heart}><svg /></CompanionInteraction></ScenePixel>);
  const art = Array.from(screen.getByRole('img', { name: 'Mochi was petted' }).querySelectorAll('svg'));
  expect(art.length).toBeGreaterThanOrEqual(2);
  for (const svg of art) {
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect([Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))]).toEqual([w * 2, h * 2]);
  }
  expect(view.container.firstElementChild).toHaveStyle({ '--pat-px': '2px' });
});
it('offers the hover preview only while a pat can be sent', async () => {
  vi.useFakeTimers();
  const preview = (container: HTMLElement) => container.querySelectorAll('button ~ * svg').length;
  const send = vi.fn().mockResolvedValue(null);
  const view = render(<CompanionInteraction name="Mochi" label="Your cat" connected onPet={send}><svg /></CompanionInteraction>);
  expect(preview(view.container)).toBe(1);
  await act(async () => fireEvent.click(screen.getByRole('button')));
  expect(preview(view.container)).toBe(0);
  act(() => vi.advanceTimersByTime(3000));
  expect(preview(view.container)).toBe(1);
  view.rerender(<CompanionInteraction name="Mochi" label="Your cat" onPet={send}><svg /></CompanionInteraction>);
  expect(preview(view.container)).toBe(0);
});
