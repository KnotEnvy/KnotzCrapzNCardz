import { describe, expect, it } from 'vitest';
import { stickmanCall } from './calls';
import { applyRoll } from './resolve';
import { createTable } from './table';
import { POINT_NUMBERS, type DieFace, type Roll } from './types';

const dice = (d1: DieFace, d2: DieFace): Roll => ({ d1, d2, total: d1 + d2 });
const comeOut = createTable();
const point = applyRoll(comeOut, dice(2, 4)).state;

describe('stickman calls', () => {
  it.each([
    [1, 1, 'Snake Eyes'], [1, 2, 'Ace-Deuce'], [2, 2, 'Hard Four — Little Joe'],
    [2, 3, 'Five — Fever'], [3, 3, 'Hard Six — Pair of Treys'], [6, 1, 'Seven, Winner!'],
    [4, 4, 'Hard Eight — Square Pair'], [5, 4, 'Nine — Center Field Nine'],
    [5, 5, 'Hard Ten — Puppy Paws'], [5, 6, 'Yo-Eleven!'], [6, 6, 'Boxcars'],
  ] as const)('calls %i and %i on the come-out', (d1, d2, phrase) => {
    const record = applyRoll(comeOut, dice(d1, d2)).record;
    const call = stickmanCall(record);
    expect(call.headline).toContain(phrase);
    if (record.outcome === 'NATURAL') expect(call.detail).toBe('Front Line Winner!');
    if (record.roll.total === 12) expect(call.detail).toContain('Bar');
    if (record.outcome === 'POINT_ESTABLISHED') expect(call.detail).toContain(`point is ${d1 + d2}`);
  });

  it('distinguishes easy, neutral, winning and losing point rolls', () => {
    expect(stickmanCall(applyRoll(point, dice(2, 6)).record)).toEqual({
      headline: 'Easy Eight', detail: 'Still looking for 6',
    });
    expect(stickmanCall(applyRoll(point, dice(3, 3)).record)).toEqual({
      headline: 'Winner 6!', detail: 'Pay the Line, Take the Odds!', slang: 'Hard Six — Pair of Treys',
    });
    expect(stickmanCall(applyRoll(point, dice(5, 2)).record)).toEqual({
      headline: 'Seven Out', detail: "Line Away, Pay the Don'ts!",
    });
  });

  it('has a call for every ordered pair from every puck position', () => {
    for (const n of [null, ...POINT_NUMBERS]) {
      const state = n === null ? comeOut : { ...point, point: n };
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
        const record = applyRoll(state, dice(a as DieFace, b as DieFace)).record;
        const { headline, detail } = stickmanCall(record);
        expect(headline).toBeTruthy();
        expect(detail).toBeTruthy();
        if (record.outcome === 'NEUTRAL') expect(detail).not.toMatch(/winner|craps/i);
      }
    }
  });
});
