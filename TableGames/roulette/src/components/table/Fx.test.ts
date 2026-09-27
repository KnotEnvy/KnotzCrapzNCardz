/**
 * The decisions in the effects layer: which money flies where, and which
 * boxes light, on which beat.
 *
 * Every fixture is a real settlement — chips placed and the ball landed
 * through the engine on a chosen pocket (`launchWith`) — so the effects are
 * judged against the settlements the game actually produces, not ones written
 * to match the assertion. Animation itself is CSS and is not tested here.
 */

import { describe, expect, it } from 'vitest';
import { settlementBeats } from '@/lib/choreography';
import { layoutFor } from '@/lib/engine/bets';
import { presetRules } from '@/lib/engine/rules';
import { closeBets, createTable, launchWith, place, settle } from '@/lib/engine/table';
import type { Placement, Pocket, SeatId, TableState } from '@/lib/engine/types';
import { BEATS, type Beat, type Showing } from '@/lib/store/useGame';
import { boxResults, flightsFor } from './Fx';
import { FULL, COMPACT, outsideBoxes, type RouletteGeometry } from './layout';

const unwrap = (r: ReturnType<typeof place>): TableState => {
  if (!r.ok) throw new Error(r.reason);
  return r.table;
};

/** Two seats' bets, a ball landed in `pocket`, and the settlement stopped at `beat`. */
function landed(bets: Partial<Record<SeatId, Placement[]>>, pocket: Pocket, beat: Beat): Showing {
  let table = createTable(presetRules('strip-00'), { seats: 2 });
  for (const [seat, placements] of Object.entries(bets)) table = unwrap(place(table, seat as SeatId, placements!));
  table = unwrap(launchWith(table, pocket, 1));
  table = unwrap(closeBets(table));
  const result = settle(table);
  return {
    n: 1,
    pocket,
    table,
    before: table.stakes,
    sequence: result.sequence,
    settlements: result.settlements,
    beats: settlementBeats('NORMAL', true),
    beat,
    closeUp: true,
  };
}

const layout = layoutFor('AMERICAN');
const seats = [
  { id: 'S1' as SeatId, colour: 0, occupied: true },
  { id: 'S2' as SeatId, colour: 1, occupied: true },
];
const flights = (s: Showing, g: RouletteGeometry = FULL) => flightsFor(s, g, layout, seats);

// Seat 1 loses outside (black) and inside (17); seat 2 wins red and a straight on 32. The ball lands on 32, red.
const BETS: Partial<Record<SeatId, Placement[]>> = {
  S1: [
    { bet: 'black', amount: 1000 },
    { bet: 'straight:17', amount: 1000 },
  ],
  S2: [
    { bet: 'red', amount: 1000 },
    { bet: 'straight:32', amount: 1000 },
  ],
};

describe('money crossing the felt', () => {
  it('moves nothing before the dealer reaches the layout', () => {
    for (const beat of ['RESULT', 'DOLLY'] as const) expect(flights(landed(BETS, 32, beat))).toEqual([]);
  });

  it('rakes the outside losers first, to the tray, one flight per seat', () => {
    const out = flights(landed(BETS, 32, 'SWEPT_OUTSIDE'));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ win: false, to: FULL.bank, colour: 0 });
    // Then the inside losers, in a second pass.
    const both = flights(landed(BETS, 32, 'SWEPT_INSIDE'));
    expect(both.filter((f) => !f.win)).toHaveLength(2);
    expect(both.every((f) => !f.win)).toBe(true);
  });

  it('tosses outside payouts before inside ones, each to its own seat, never a stake nobody won', () => {
    const outside = flights(landed(BETS, 32, 'PAID_OUTSIDE')).filter((f) => f.win);
    expect(outside.map((f) => f.cents)).toEqual([1000]);
    const all = flights(landed(BETS, 32, 'PAID_INSIDE')).filter((f) => f.win);
    expect(all.map((f) => f.cents).sort((a, b) => a - b)).toEqual([1000, 1000 * 35]);
    // Seat 2 sits at the second plate; seat 1 won nothing, so nothing flies toward it.
    expect(new Set(all.map((f) => f.to.x)).size).toBe(1);
  });

  it('tosses to the foot of the table on a phone, where there are no plates', () => {
    const phone = flights(landed(BETS, 32, 'PAID_INSIDE'), COMPACT).filter((f) => f.win);
    for (const f of phone) expect(f.to.y).toBeGreaterThan(COMPACT.h);
  });

  it('flies at most six payouts at once, the biggest first', () => {
    const many: Placement[] = [1, 2, 4, 5, 7, 8, 10, 11].map((n, i) => ({ bet: `split:${n}-${n + 3}`, amount: 1000 * (i + 1) }));
    // On 8: splits 5-8 and 8-11 win; add straights so more than six stakes are paid.
    const bets = { S1: [...many, ...[8].map((n) => ({ bet: `straight:${n}`, amount: 100 }))], S2: [{ bet: 'even', amount: 1000 }, { bet: 'dozen:1', amount: 1000 }, { bet: 'column:2', amount: 1000 }, { bet: 'low', amount: 1000 }, { bet: 'black', amount: 1000 }, { bet: 'corner:4-5-7-8', amount: 500 }, { bet: 'corner:7-8-10-11', amount: 500 }] };
    const inside = flights(landed(bets, 8, 'PAID_INSIDE')).filter((f) => f.win && f.key.includes('toss-in'));
    expect(inside.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < inside.length; i++) expect(inside[i].cents).toBeLessThanOrEqual(inside[i - 1].cents);
  });
});

describe('the outside boxes answering', () => {
  const bets = outsideBoxes(FULL, 'AMERICAN').map((b) => b.bet);

  it('lights a losing box on the outside sweep and a winning one only when it is paid', () => {
    expect(boxResults(landed(BETS, 32, 'DOLLY'), bets).size).toBe(0);
    const swept = boxResults(landed(BETS, 32, 'SWEPT_OUTSIDE'), bets);
    expect([...swept]).toEqual([['black', false]]);
    const paid = boxResults(landed(BETS, 32, 'PAID_OUTSIDE'), bets);
    expect(paid.get('red')).toBe(true);
    expect(paid.get('black')).toBe(false);
  });

  it('never lights a box nobody bet on, nor an inside bet', () => {
    const paid = boxResults(landed(BETS, 32, 'PAID_INSIDE'), bets);
    expect([...paid.keys()].sort()).toEqual(['black', 'red']);
  });

  it('lights every box that paid as a win, whichever seat it paid', () => {
    const split = boxResults(
      landed({ S1: [{ bet: 'black', amount: 1000 }], S2: [{ bet: 'red', amount: 1000 }, { bet: 'dozen:3', amount: 1000 }] }, 32, 'PAID_INSIDE'),
      bets,
    );
    expect(split.get('red')).toBe(true);
    expect(split.get('dozen:3')).toBe(true);
    expect(split.get('black')).toBe(false);
  });

  it('counts a green under the double-zero rules as a loss on every outside box', () => {
    const green = boxResults(landed(BETS, 37, 'PAID_INSIDE'), bets);
    expect([...green.values()].every((win) => !win)).toBe(true);
  });

  it('walks the beats in the dealer’s order', () => {
    expect(BEATS.indexOf('SWEPT_OUTSIDE')).toBeLessThan(BEATS.indexOf('SWEPT_INSIDE'));
    expect(BEATS.indexOf('SWEPT_INSIDE')).toBeLessThan(BEATS.indexOf('PAID_OUTSIDE'));
    expect(BEATS.indexOf('PAID_OUTSIDE')).toBeLessThan(BEATS.indexOf('PAID_INSIDE'));
  });
});
