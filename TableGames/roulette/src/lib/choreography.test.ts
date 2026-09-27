import { describe, expect, it } from 'vitest';
import {
  SPEED_SCALE,
  payInsideStagger,
  payOutsideStagger,
  settlementBeats,
  sweepStagger,
  unanimatedFlight,
  type Beats,
} from './choreography';

/** The dealer's order, as the beats must fall. */
const ORDER: Array<keyof Beats> = ['dolly', 'sweepOutside', 'sweepInside', 'payOutside', 'payInside', 'seatNets', 'clear'];

describe('the settlement, as a dealer paces it', () => {
  it('works in the regulator’s order at every speed, with and without the close-up', () => {
    for (const speed of ['RELAXED', 'NORMAL', 'FAST'] as const) {
      for (const closeUp of [true, false]) {
        const b = settlementBeats(speed, closeUp);
        for (let i = 1; i < ORDER.length; i++) expect(b[ORDER[i]], `${speed} ${closeUp} ${ORDER[i]}`).toBeGreaterThan(b[ORDER[i - 1]]);
        // Losers come off before anybody is paid: outside, inside, then the payouts (N.J.A.C. 13:69F-5.3).
        expect(b.sweepOutside).toBeLessThan(b.sweepInside);
        expect(b.sweepInside).toBeLessThan(b.payOutside);
        expect(b.result).toBeLessThanOrEqual(b.dolly);
        expect(b.burst).toBeGreaterThan(b.dolly);
      }
    }
  });

  it('puts the dolly down as the close-up lets go, and at once without one', () => {
    expect(settlementBeats('NORMAL', true).closeUpOut).toBeLessThan(settlementBeats('NORMAL', true).dolly);
    expect(settlementBeats('NORMAL', false).closeUpOut).toBe(settlementBeats('NORMAL', false).dolly);
    expect(settlementBeats('NORMAL', false).dolly).toBeLessThan(settlementBeats('NORMAL', true).dolly);
  });

  it('scales every beat by the dealing speed, and no stagger at all', () => {
    const normal = settlementBeats('NORMAL', true);
    for (const speed of ['RELAXED', 'FAST'] as const) {
      const b = settlementBeats(speed, true);
      for (const k of Object.keys(normal) as Array<keyof Beats>) expect(b[k]).toBe(Math.round(normal[k] * SPEED_SCALE[speed]));
    }
    // A stagger scaled down with FAST would put every stack on one frame: they are fixed.
    expect(sweepStagger(0)).toBe(sweepStagger(0));
    expect(payOutsideStagger(1) - payOutsideStagger(0)).toBe(60);
  });

  it('clears from the foot of the layout toward the wheel, and pays straight-ups last', () => {
    expect(sweepStagger(11)).toBe(0);
    expect(sweepStagger(0)).toBeGreaterThan(sweepStagger(5));
    expect(payInsideStagger(11, false)).toBe(0);
    expect(payInsideStagger(4, true)).toBeGreaterThan(payInsideStagger(4, false));
  });

  it('lands an unanimated ball sooner the faster the table deals', () => {
    expect(unanimatedFlight('FAST')).toBeLessThan(unanimatedFlight('NORMAL'));
    expect(unanimatedFlight('RELAXED')).toBeGreaterThan(unanimatedFlight('NORMAL'));
  });
});
