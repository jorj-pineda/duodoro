import { describe, expect, it } from 'vitest';
import { GARDEN_PALETTE } from './palette';
import { keysUsed } from './pixelMap';
import { GARDEN_HEIGHT, GARDEN_WIDTH, gardenAt } from './sharedGarden';

const features = (rounds: number) => gardenAt(rounds).reached.map(stage => stage.feature);

describe('shared garden', () => {
  it('changes visibly with every saved round up to full bloom, then stays grown', () => {
    for (let rounds = 1; rounds <= 100; rounds++) {
      expect(gardenAt(rounds).map, `round ${rounds}`).not.toEqual(gardenAt(rounds - 1).map);
    }
    expect(gardenAt(250).map).toEqual(gardenAt(100).map);
    expect(gardenAt(100).next).toBeNull();
  });

  it('grows each flower from sprout to bloom over three rounds', () => {
    expect(gardenAt(0)).toMatchObject({ blooming: 0, growing: 0 });
    expect(gardenAt(1)).toMatchObject({ blooming: 0, growing: 1 });
    expect(gardenAt(3)).toMatchObject({ blooming: 1, growing: 0 });
    expect(gardenAt(4)).toMatchObject({ blooming: 1, growing: 1 });
    expect(gardenAt(99)).toMatchObject({ blooming: 33, growing: 0 });
  });

  it('unlocks each feature exactly at its round and names the next one', () => {
    expect(gardenAt(0)).toMatchObject({ reached: [], roundsToNext: 1, next: { noun: 'the first sprout' } });
    expect(features(5)).toEqual(['sprout', 'flower']);
    expect(features(6)).toEqual(['sprout', 'flower', 'path']);
    expect(gardenAt(14)).toMatchObject({ roundsToNext: 1, next: { noun: 'a little pond' } });
    expect(features(15)).toContain('pond');
    expect(keysUsed(gardenAt(14).map).has('o')).toBe(false);
    expect(keysUsed(gardenAt(15).map).has('o')).toBe(true);
    expect(features(24)).toContain('sapling');
    expect(features(25)).toContain('tree');
    expect(features(25)).not.toContain('sapling');
    expect(features(34)).not.toContain('bench');
    expect(features(35)).toContain('bench');
    expect(keysUsed(gardenAt(49).map).has('R')).toBe(false);
    expect(keysUsed(gardenAt(50).map).has('R')).toBe(true);
    expect(keysUsed(gardenAt(75).map).has('x')).toBe(true);
    expect(features(100)).toEqual(['sprout', 'flower', 'path', 'pond', 'tree', 'bench', 'blossomTree', 'lantern', 'butterflies']);
  });

  it('treats missing, negative and fractional totals as whole saved rounds', () => {
    expect(gardenAt(Number.NaN)).toEqual(gardenAt(0));
    expect(gardenAt(-3)).toEqual(gardenAt(0));
    expect(gardenAt(7.9)).toEqual(gardenAt(7));
  });

  it('keeps one width and grows taller, never shorter, using palette colours only', () => {
    let height = 0;
    for (let rounds = 0; rounds <= 100; rounds++) {
      const { map } = gardenAt(rounds);
      expect(map.every(row => row.length === GARDEN_WIDTH)).toBe(true);
      expect(map.length).toBeGreaterThanOrEqual(height);
      expect(map[0]).toMatch(/[^.]/);
      height = map.length;
      for (const key of keysUsed(map)) expect(GARDEN_PALETTE).toHaveProperty(key);
    }
    expect(gardenAt(0).map.length).toBeLessThan(height);
    expect(height).toBeLessThanOrEqual(GARDEN_HEIGHT);
  });
});
