import { describe, expect, it } from 'vitest';
import { betEdge, maxLayOdds, maxPassOdds, potentialWin, type EdgeSpec } from './odds';
import { DEFAULT_RULES, POINT_NUMBERS, type OddsScheme } from './types';

const multiples: Record<OddsScheme, number[]> = {
  '1x': [1, 1, 1], '2x': [2, 2, 2], '3-4-5': [3, 4, 5], '5x': [5, 5, 5],
  '10x': [10, 10, 10], '20x': [20, 20, 20], '100x': [100, 100, 100],
};

describe.each(Object.keys(multiples) as OddsScheme[])('%s odds limits', (scheme) => {
  it.each(POINT_NUMBERS)('caps both sides on %i, including fractional limits', (point) => {
    const column = Math.min(point, 14 - point) - 4;
    for (const stake of [5, 17, 100]) {
      const pass = stake * multiples[scheme][column];
      expect(maxPassOdds(stake, point, scheme)).toBe(pass);
      // Dollar lay per $100 of right-side odds at this table.
      expect(maxLayOdds(stake, point, scheme)).toBe(Math.floor(pass * [400, 225, 144][column] / 100));
    }
  });
});

const prices: [EdgeSpec, string][] = [
  [{ kind: 'PASS' }, '1.41'], [{ kind: 'DONT_PASS' }, '1.36'],
  [{ kind: 'COME' }, '1.41'], [{ kind: 'DONT_COME' }, '1.36'],
  [{ kind: 'BIG', number: 6 }, '9.09'], [{ kind: 'BIG', number: 8 }, '9.09'],
  [{ kind: 'HARDWAY', number: 4 }, '11.11'], [{ kind: 'HARDWAY', number: 10 }, '11.11'],
  [{ kind: 'HARDWAY', number: 6 }, '9.09'], [{ kind: 'HARDWAY', number: 8 }, '9.09'],
  [{ kind: 'PROP', prop: 'ANY_7' }, '16.67'], [{ kind: 'PROP', prop: 'ANY_CRAPS' }, '11.11'],
  [{ kind: 'PROP', prop: 'YO' }, '11.11'], [{ kind: 'PROP', prop: 'THREE' }, '11.11'],
  [{ kind: 'PROP', prop: 'TWO' }, '13.89'], [{ kind: 'PROP', prop: 'TWELVE' }, '13.89'],
  [{ kind: 'PROP', prop: 'HORN' }, '12.50'], [{ kind: 'PROP', prop: 'WORLD' }, '13.33'],
  [{ kind: 'PROP', prop: 'C_AND_E' }, '11.11'],
  [{ kind: 'PROP', prop: 'HORN_HIGH_2' }, '12.78'], [{ kind: 'PROP', prop: 'HORN_HIGH_12' }, '12.78'],
  [{ kind: 'PROP', prop: 'HORN_HIGH_3' }, '12.22'], [{ kind: 'PROP', prop: 'HORN_HIGH_YO' }, '12.22'],
  [{ kind: 'HOP', hop: [1, 5] }, '11.11'], [{ kind: 'HOP', hop: [4, 4] }, '13.89'],
  [{ kind: 'FIRE' }, '20.76'], [{ kind: 'ATS', ats: 'ALL' }, '20.61'],
  [{ kind: 'ATS', ats: 'SMALL' }, '18.30'], [{ kind: 'ATS', ats: 'TALL' }, '18.30'],
];

describe('house edge at the posted payouts', () => {
  it.each(prices)('prices %j at %s percent', (spec, expected) => {
    const price = betEdge(spec, DEFAULT_RULES);
    expect((100 * price.edge).toFixed(2)).toEqual(expected);
    expect(price.payout).toContain(':');
  });

  it.each(POINT_NUMBERS)('takes true odds and applies the correct vig on %i', (number) => {
    const price = (spec: EdgeSpec, vigOnWin = true) =>
      (100 * betEdge(spec, { ...DEFAULT_RULES, vigOnWin }).edge).toFixed(2);
    const i = Math.min(number, 14 - number) - 4;
    expect(price({ kind: 'ODDS', number })).toBe('0.00');
    expect(price({ kind: 'LAY_ODDS', number })).toBe('0.00');
    expect(price({ kind: 'PLACE', number })).toBe(['6.67', '4.00', '1.52'][i]);
    for (const kind of ['BUY', 'LAY'] as const) {
      expect(price({ kind, number })).toBe(['1.67', '2.00', '2.27'][i]);
    }
    expect(price({ kind: 'BUY', number }, false)).toBe(['3.17', '2.86', '2.60'][i]);
    expect(price({ kind: 'LAY', number }, false)).toBe(['2.44', '3.23', '4.00'][i]);
  });

  it.each([
    [false, false, '5.56'], [false, true, '2.78'], [true, false, '2.78'], [true, true, '0.00'],
  ] as const)('prices Field when triple on two is %s and on twelve is %s', (two, twelve, edge) => {
    const rules = { ...DEFAULT_RULES, fieldPays3OnTwo: two, fieldPays3OnTwelve: twelve };
    expect((100 * betEdge({ kind: 'FIELD' }, rules).edge).toFixed(2)).toBe(edge);
  });

  it('quotes profit after missed legs and rounded vig, without adding the stake back', () => {
    expect(potentialWin({ kind: 'PROP', prop: 'HORN' }, 4, DEFAULT_RULES)).toBe(27);
    expect(potentialWin({ kind: 'PROP', prop: 'WORLD' }, 5, DEFAULT_RULES)).toBe(26);
    expect(potentialWin({ kind: 'BUY', number: 4 }, 25, DEFAULT_RULES)).toBe(49);
    expect(potentialWin({ kind: 'LAY', number: 10 }, 40, DEFAULT_RULES)).toBe(19);
  });
});

it('applies the actual chip commission in the live inspector', () => {
  const four = { kind: 'BUY', number: 4 } as const;
  expect(betEdge(four, DEFAULT_RULES, 5).edge).toBeCloseTo(1 / 15);
  expect(betEdge(four, DEFAULT_RULES, 25).edge).toBeCloseTo(1 / 75);
  expect(betEdge({ kind: 'LAY', number: 4 }, DEFAULT_RULES, 20).edge).toBeCloseTo(1 / 30);
});
