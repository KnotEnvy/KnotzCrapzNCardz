/** The parts of a chip that are arithmetic. */

import { describe, expect, it } from 'vitest';
import { chipBreakdown, chipLabel, chipTurn } from './Chip';

describe('chips', () => {
  it('turns each chip its own way, and the same way every time', () => {
    const stack = [0, 1, 2, 3, 4].map((i) => chipTurn(i, 12_500));
    expect(stack).toEqual([0, 1, 2, 3, 4].map((i) => chipTurn(i, 12_500)));
    expect(new Set(stack).size).toBe(5);
    for (const deg of stack) {
      expect(deg).toBeGreaterThanOrEqual(0);
      expect(deg).toBeLessThan(360);
    }
  });

  it('stacks largest first and stops at five', () => {
    expect(chipBreakdown(13_000).map((d) => d.label)).toEqual(['100', '25', '5']);
    expect(chipBreakdown(1_000_000)).toHaveLength(5);
    expect(chipBreakdown(0)).toHaveLength(0);
    // Half of an odd one-dollar bet, surrendered. Still a chip on the felt.
    expect(chipBreakdown(50)).toHaveLength(1);
  });

  it('prints an amount that fits on a face', () => {
    expect([2500, 750, 125_000, 100_000, 2_500_000].map(chipLabel)).toEqual(['25', '7.5', '1.3K', '1K', '25K']);
  });
});
