import { describe, expect, it } from 'vitest';
import { defaultRules, presetById, tableFigures } from './engine/rules';
import { expectedCostPer100 } from './expectedCost';

const common = tableFigures(defaultRules());
const stakes = { ante: 1000, pairPlus: 500, sixCard: 500 };

describe('expected cost per 100 hands', () => {
  it('uses the full edges for the current stakes and rounds only the total to cents', () => {
    expect(expectedCostPer100(stakes, common)).toBe(11292);
    expect(expectedCostPer100({ ante: 0, pairPlus: 0, sixCard: 0 }, common)).toBe(0);
    expect(expectedCostPer100({ ante: 0, pairPlus: 500, sixCard: 0 }, common)).toBe(3638);
    expect(expectedCostPer100({ ante: 500, pairPlus: 500, sixCard: 1000 }, common)).toBe(13886);
  });

  it('prices the opening Ante once, including any Play, and excludes unavailable side bets', () => {
    const mainOnly = tableFigures({ ...defaultRules(), pairPlus: false, sixCard: false });
    const riding = { ...stakes, play: 1000 };
    expect(expectedCostPer100(riding, mainOnly)).toBe(3373);
  });

  it('changes with the active paytables', () => {
    const best = tableFigures(presetById('best').rules);
    const tight = tableFigures(presetById('tight').rules);
    expect(expectedCostPer100(stakes, best)).toBeLessThan(expectedCostPer100(stakes, common));
    expect(expectedCostPer100(stakes, tight)).toBeGreaterThan(expectedCostPer100(stakes, common));
  });
});
