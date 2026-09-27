/**
 * The engine's test suite.
 *
 * Written for value rather than for count: each test either pins a rule a
 * casino would care about, or covers a path where getting it wrong moves
 * money. The catalogue — which bets each layout books, and what they cover —
 * is pinned in `catalogue.test.ts`; the exact figures in `analysis.test.ts`;
 * and the measurements, where the engine is spun millions of times and held
 * against those figures, in `stats.sim.test.ts` under its own config.
 *
 * Almost everything here spins to a chosen pocket. `spinTo` releases the ball
 * through `launchWith`, the test seam that takes the pocket instead of drawing
 * it, so a test can say "the ball lands in 00" rather than hunting for a seed
 * that spins it.
 */

import { describe, expect, it } from 'vitest';
import { layoutFor, PAYS } from './bets';
import { dollars, fmt, winnings } from './money';
import { dealerStep, NET_HISTORY_LIMIT, RECORDS_LIMIT, HISTORY_LIMIT, settleStake, type SettleResult } from './resolve';
import { createRng } from './rng';
import {
  DEFAULT_PRESET,
  RULE_PRESETS,
  defaultRules,
  matchingPreset,
  maxStakeFor,
  presetById,
  presetRules,
  validateRules,
} from './rules';
import {
  abandonSpin,
  betsOpen,
  checkMinimums,
  clearBets,
  closeBets,
  createTable,
  DEFAULT_BANKROLL,
  doubleBets,
  freeStake,
  launch,
  launchRefusal,
  launchWith,
  nextRound,
  onLayout,
  place,
  prisonStake,
  rebet,
  rebuy,
  remove,
  renameSeat,
  seatOf,
  seatPattern,
  setPrisonChoice,
  setRules,
  setSeatColour,
  setSeatOccupied,
  settle,
  stakesOf,
  takeBack,
  type ActionResult,
} from './table';
import {
  DOUBLE_ZERO,
  POCKET_SLOTS,
  SEAT_IDS,
  TRIPLE_ZERO,
  type BetKind,
  type Placement,
  type Pocket,
  type SeatId,
  type TableRules,
  type TableState,
  type TopLine,
  type WheelKind,
} from './types';
import { wheelOf } from './wheel';

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

const $ = dollars;

function must(res: ActionResult): TableState {
  if (!res.ok) throw new Error(res.reason);
  return res.table;
}

function table(preset = DEFAULT_PRESET, seats = 1, bankroll?: number): TableState {
  return createTable(presetRules(preset), { seats, bankroll });
}

/** Chips down for one seat, by bet id, in cents. */
function bet(t: TableState, seat: SeatId, spots: Record<string, number>): TableState {
  return must(place(t, seat, Object.entries(spots).map(([id, amount]) => ({ bet: id, amount }))));
}

/** Release the ball into `pocket`, call no more bets, and settle. */
function spinTo(t: TableState, pocket: Pocket): SettleResult {
  return settle(must(closeBets(must(launchWith(t, pocket, 12_345)))));
}

/** A whole spin, back to an open layout. */
function play(t: TableState, pocket: Pocket): TableState {
  return must(nextRound(spinTo(t, pocket).table));
}

function outcomeOf(res: SettleResult, seat: SeatId, betId: string) {
  return res.sequence.find((s) => s.seat === seat && s.bet === betId);
}

/** Every cent a table holds for its players: bankrolls and chips on the layout. */
function players(t: TableState): number {
  return t.seats.reduce((n, s) => n + s.bankroll, 0) + t.stakes.reduce((n, s) => n + s.amount, 0);
}

/**
 * What each kind pays, typed from the regulator's table (N.J.A.C. 13:69F-5.2,
 * and the Sands rule sheet for the green box and the six-number top line)
 * rather than read from `bets.ts`, so the settlement is checked against the
 * rule and not against itself.
 */
const RULE_SHEET_PAYS: Record<BetKind, number> = {
  STRAIGHT: 35,
  SPLIT: 17,
  STREET: 11,
  TRIO: 11,
  CORNER: 8,
  FIRST_FOUR: 8,
  FIVE: 6,
  TOP_LINE: 5,
  SIX_LINE: 5,
  COLUMN: 2,
  DOZEN: 2,
  RED: 1,
  BLACK: 1,
  ODD: 1,
  EVEN: 1,
  LOW: 1,
  HIGH: 1,
  GREEN: 11,
};

/** The dealer's four passes, in the order the hand makes them. */
const ORDER = ['SWEEP_OUTSIDE', 'SWEEP_INSIDE', 'PAY_OUTSIDE', 'PAY_INSIDE'];

/* ------------------------------------------------------------------ *
 * Money and presets
 * ------------------------------------------------------------------ */

describe('money', () => {
  it('floors a half-back rather than rounding it up', () => {
    expect(winnings($(5), 1, 2)).toBe(250);
    expect(winnings(501, 1, 2)).toBe(250);
    expect(winnings($(10), 35, 1)).toBe($(350));
  });

  it('formats cents as a dealer would say them', () => {
    expect(fmt($(1000))).toBe('$1,000');
    expect(fmt($(12.5))).toBe('$12.50');
    expect(fmt(-$(25))).toBe('-$25');
  });
});

describe('the presets', () => {
  it('deals six real tables, each one legal, the Strip double zero by default', () => {
    expect(RULE_PRESETS.map((p) => p.id)).toEqual(['strip-00', 'strip-000', 'atlantic-city', 'european', 'french', 'monte-carlo']);
    for (const p of RULE_PRESETS) {
      expect(validateRules(p.rules), p.id).toBeNull();
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.note.length).toBeGreaterThan(0);
      expect(matchingPreset(p.rules)?.id).toBe(p.id);
    }
    expect(defaultRules()).toEqual(presetById('strip-00').rules);
    expect(defaultRules().limits).toMatchObject({ minChip: $(1), minInside: $(10), minOutside: $(10), maxStraight: $(500) });
    expect(presetById('nonsense').id).toBe('strip-00');
  });

  it('hands out copies, so changing a table never changes a preset', () => {
    const rules = defaultRules();
    rules.limits.minInside = $(50);
    expect(presetById('strip-00').rules.limits.minInside).toBe($(10));
  });

  it('matches a preset by wheel and zero rule, whatever the limits', () => {
    expect(matchingPreset({ ...presetRules('french'), limits: presetRules('strip-00').limits })?.id).toBe('french');
    // MGM's top line is a real Strip table, but not one of the presets.
    expect(matchingPreset({ ...presetRules('strip-000'), topLine: 'MGM' })).toBeNull();
  });

  it('scales the inside maximums with the numbers covered', () => {
    const l = defaultRules().limits;
    const max = (kind: BetKind) => maxStakeFor(l, kind);
    expect([max('STRAIGHT'), max('SPLIT'), max('STREET'), max('TRIO'), max('CORNER'), max('FIRST_FOUR')]).toEqual([
      $(500),
      $(1000),
      $(1500),
      $(1500),
      $(2000),
      $(2000),
    ]);
    expect([max('FIVE'), max('SIX_LINE'), max('TOP_LINE'), max('GREEN')]).toEqual([$(2500), $(3000), $(3000), $(1500)]);
    expect([max('DOZEN'), max('COLUMN'), max('RED'), max('HIGH')]).toEqual([$(2500), $(2500), $(5000), $(5000)]);
  });

  it('refuses a zero rule on a wheel whose regulator never wrote it, and limits no bet could meet', () => {
    const r = defaultRules();
    expect(validateRules({ ...r, wheel: 'EUROPEAN', zeroRule: 'SURRENDER' })).toBe('Surrender is the Atlantic City rule for the double-zero wheel.');
    expect(validateRules({ ...r, zeroRule: 'LA_PARTAGE' })).toBe('La partage is dealt on the single-zero wheel only.');
    expect(validateRules({ ...r, wheel: 'TRIPLE', zeroRule: 'EN_PRISON' })).toBe('En prison is dealt on the single-zero wheel only.');
    expect(validateRules({ ...r, limits: { ...r.limits, minInside: 1050 } })).toBe('Every limit has to be a whole number of $1 wheel chips.');
    expect(validateRules({ ...r, limits: { ...r.limits, maxEvenMoney: $(5) } })).toBe('The even-money maximum is below the outside minimum.');
    expect(validateRules({ ...r, limits: { ...r.limits, maxDozenColumn: $(5) } })).toBe('The dozen and column maximum is below the outside minimum.');
    expect(validateRules({ ...r, limits: { ...r.limits, minChip: 0 } })).toBe('Every limit has to be a positive amount.');
    expect(validateRules({ ...r, limits: { ...r.limits, maxEvenMoney: $(2_000_000) } })).toBe('No limit on this table goes above $1,000,000.');
    expect(validateRules({ ...r, wheel: 'SQUARE' as WheelKind })).toBe('That is not a wheel this table deals.');
    expect(validateRules({ ...r, lateBets: 'yes' as unknown as boolean })).toBe('Late betting has to be on or off.');
    expect(validateRules({ ...r, wheel: 'AMERICAN', zeroRule: 'SURRENDER' })).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * Betting
 * ------------------------------------------------------------------ */

describe('betting', () => {
  it('takes chips from the bankroll as they go down, and adds to a stake rather than replacing it', () => {
    let t = bet(table(), 'S1', { 'straight:17': $(5) });
    t = bet(t, 'S1', { 'straight:17': $(5), red: $(10) });
    expect(freeStake(t, 'S1', 'straight:17')).toBe($(10));
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(20));
    expect(onLayout(t, 'S1')).toBe($(20));
    expect(seatPattern(t, 'S1')).toEqual([
      { bet: 'straight:17', amount: $(10) },
      { bet: 'red', amount: $(10) },
    ]);
  });

  it('books only what the layout books', () => {
    expect(place(table(), 'S1', [{ bet: 'split:0-3', amount: $(10) }])).toEqual({ ok: false, reason: 'That bet is not on this layout.' });
    expect(place(table(), 'S1', [{ bet: 'green', amount: $(10) }])).toMatchObject({ ok: false });
    expect(place(table('european'), 'S1', [{ bet: 'first-four:0-1-2-3', amount: $(25) }])).toMatchObject({ ok: true });
    expect(place(table('strip-000'), 'S1', [{ bet: 'green', amount: $(15) }])).toMatchObject({ ok: true });
  });

  it('takes whole wheel chips only', () => {
    expect(place(table(), 'S1', [{ bet: 'red', amount: 1050 }])).toEqual({ ok: false, reason: 'Bets go down in multiples of $1.' });
    expect(place(table('french'), 'S1', [{ bet: 'red', amount: $(102) }])).toEqual({ ok: false, reason: 'Bets go down in multiples of $5.' });
    expect(place(table(), 'S1', [{ bet: 'red', amount: 0 }])).toMatchObject({ ok: false });
    expect(place(table(), 'S1', [{ bet: 'red', amount: -$(10) }])).toMatchObject({ ok: false });
    expect(place(table(), 'S1', [{ bet: 'red', amount: Number.NaN }])).toMatchObject({ ok: false });
    expect(place(table(), 'S1', [])).toEqual({ ok: false, reason: 'Nothing to place.' });
  });

  it('holds every kind to its maximum at placement, counting what is already on the bet', () => {
    const cases: Array<[string, string, number]> = [
      ['strip-00', 'straight:17', $(500)],
      ['strip-00', 'split:14-17', $(1000)],
      ['strip-00', 'street:1-2-3', $(1500)],
      ['strip-00', 'trio:0-00-2', $(1500)],
      ['strip-00', 'corner:1-2-4-5', $(2000)],
      ['strip-00', 'five:0-00-1-2-3', $(2500)],
      ['strip-00', 'six-line:1-2-3-4-5-6', $(3000)],
      ['strip-00', 'column:1', $(2500)],
      ['strip-00', 'dozen:3', $(2500)],
      ['strip-00', 'red', $(5000)],
      ['strip-000', 'top-line:0-00-000-1-2-3', $(3000)],
      ['strip-000', 'green', $(1500)],
      ['european', 'first-four:0-1-2-3', $(4000)],
    ];
    for (const [preset, id, max] of cases) {
      const t = table(preset, 1, $(100_000));
      const name = layoutFor(t.rules.wheel, t.rules.topLine).byId.get(id)!.name;
      expect(place(t, 'S1', [{ bet: id, amount: max }]), id).toMatchObject({ ok: true });
      expect(place(t, 'S1', [{ bet: id, amount: max + $(1) }]), id).toEqual({ ok: false, reason: `${name} takes at most ${fmt(max)}.` });
      const half = bet(t, 'S1', { [id]: max - $(1) });
      expect(place(half, 'S1', [{ bet: id, amount: $(2) }]), id).toMatchObject({ ok: false });
    }
  });

  it('is all or nothing: a call that does not fit as a whole moves no chip', () => {
    const t = table(DEFAULT_PRESET, 1, $(100));
    // Each fits the bankroll alone; together they do not.
    const res = place(t, 'S1', [
      { bet: 'red', amount: $(60) },
      { bet: 'black', amount: $(60) },
    ]);
    expect(res).toEqual({ ok: false, reason: 'That is more than the bankroll.' });
    // Two chips on one bet in one call are one stake against the maximum.
    const doubled = place(table(DEFAULT_PRESET, 1, $(5000)), 'S1', [
      { bet: 'straight:17', amount: $(300) },
      { bet: 'straight:17', amount: $(300) },
    ]);
    expect(doubled).toMatchObject({ ok: false, reason: 'Straight up 17 takes at most $500.' });
  });

  it('refuses a seat nobody is sitting in, and one that does not exist', () => {
    expect(place(table(), 'S2', [{ bet: 'red', amount: $(10) }])).toEqual({ ok: false, reason: 'That seat is empty.' });
    expect(place(table(), 'S9' as SeatId, [{ bet: 'red', amount: $(10) }])).toEqual({ ok: false, reason: 'There is no such seat.' });
  });

  it('lets a bet go down under the minimum, so a player can build it up chip by chip', () => {
    let t = bet(table(), 'S1', { 'straight:17': $(1) });
    expect(launch(t, createRng('short'))).toMatchObject({ ok: false });
    for (let i = 0; i < 9; i++) t = bet(t, 'S1', { 'straight:17': $(1) });
    expect(launch(t, createRng('short'))).toMatchObject({ ok: true });
  });
});

describe('picking chips up', () => {
  it('takes back exactly what was placed, and nothing that was not', () => {
    let t = bet(table(), 'S1', { 'straight:17': $(10), red: $(25) });
    t = must(takeBack(t, 'S1', [{ bet: 'red', amount: $(15) }]));
    expect(freeStake(t, 'S1', 'red')).toBe($(10));
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(20));
    expect(takeBack(t, 'S1', [{ bet: 'red', amount: $(11) }])).toEqual({ ok: false, reason: 'Those chips are not on the layout.' });
    expect(takeBack(t, 'S1', [{ bet: 'black', amount: $(1) }])).toMatchObject({ ok: false });
    expect(takeBack(t, 'S1', [{ bet: 'red', amount: 50 }])).toEqual({ ok: false, reason: 'Chips come up in multiples of $1.' });
    t = must(takeBack(t, 'S1', [{ bet: 'straight:17', amount: $(10) }]));
    expect(stakesOf(t, 'S1').map((s) => s.bet)).toEqual(['red']);
  });

  it('picks a whole bet up, or every free bet a seat has', () => {
    let t = bet(table(), 'S1', { 'straight:17': $(10), red: $(25) });
    t = must(remove(t, 'S1', 'straight:17'));
    expect(stakesOf(t, 'S1')).toHaveLength(1);
    expect(remove(t, 'S1', 'black')).toEqual({ ok: false, reason: 'There is nothing on that bet.' });
    t = must(clearBets(t, 'S1'));
    expect(t.stakes).toEqual([]);
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL);
    expect(clearBets(t, 'S1')).toEqual({ ok: false, reason: 'There are no bets to take down.' });
  });
});

describe('re-betting and doubling', () => {
  it('tops a pattern back up, and never helps twice', () => {
    const pattern: Placement[] = [
      { bet: 'straight:17', amount: $(10) },
      { bet: 'red', amount: $(20) },
    ];
    let t = must(rebet(table(), 'S1', pattern));
    expect(seatPattern(t, 'S1')).toEqual(pattern);
    expect(rebet(t, 'S1', pattern)).toEqual({ ok: false, reason: 'Those bets are already down.' });
    // 17 black: the straight wins and stays up; red is swept. A rebet puts red back and leaves the straight alone.
    t = play(t, 17);
    expect(seatPattern(t, 'S1')).toEqual([{ bet: 'straight:17', amount: $(10) }]);
    const bankroll = seatOf(t, 'S1').bankroll;
    t = must(rebet(t, 'S1', pattern));
    expect(freeStake(t, 'S1', 'straight:17')).toBe($(10));
    expect(freeStake(t, 'S1', 'red')).toBe($(20));
    expect(seatOf(t, 'S1').bankroll).toBe(bankroll - $(20));
  });

  it('skips what no longer fits — a lowered maximum, a bet the layout lost, an empty bankroll — and keeps the rest in order', () => {
    const pattern: Placement[] = [
      { bet: 'straight:17', amount: $(400) },
      { bet: 'five:0-00-1-2-3', amount: $(10) },
      { bet: 'red', amount: $(50) },
      { bet: 'black', amount: $(50) },
    ];
    let t = table(DEFAULT_PRESET, 1, $(80));
    t = must(setRules(t, { ...t.rules, limits: { ...t.rules.limits, maxStraight: $(100) } }));
    const res = rebet(t, 'S1', pattern);
    expect(res).toMatchObject({ ok: true, note: 'Some of last spin’s bets no longer fit and were left off.' });
    // The $400 straight is over the new maximum; the five and red fit $80; black does not.
    expect(seatPattern((res as { table: TableState }).table, 'S1')).toEqual([
      { bet: 'five:0-00-1-2-3', amount: $(10) },
      { bet: 'red', amount: $(50) },
    ]);
    const european = table('european');
    expect(rebet(european, 'S1', [{ bet: 'five:0-00-1-2-3', amount: $(25) }])).toEqual({ ok: false, reason: 'Last spin’s bets no longer fit.' });
    expect(rebet(european, 'S1', [])).toEqual({ ok: false, reason: 'Nothing to re-bet.' });
  });

  it('doubles every free stake, all or nothing', () => {
    let t = bet(table(), 'S1', { 'straight:17': $(10), red: $(25) });
    t = must(doubleBets(t, 'S1'));
    expect(seatPattern(t, 'S1')).toEqual([
      { bet: 'straight:17', amount: $(20) },
      { bet: 'red', amount: $(50) },
    ]);
    const poor = bet(table(DEFAULT_PRESET, 1, $(100)), 'S1', { red: $(60) });
    expect(doubleBets(poor, 'S1')).toEqual({ ok: false, reason: 'That is more than the bankroll.' });
    const high = bet(table(DEFAULT_PRESET, 1, $(10_000)), 'S1', { 'straight:17': $(300), red: $(10) });
    expect(doubleBets(high, 'S1')).toEqual({ ok: false, reason: 'Straight up 17 takes at most $500.' });
    expect(doubleBets(table(), 'S1')).toEqual({ ok: false, reason: 'Nothing to double.' });
  });
});

/* ------------------------------------------------------------------ *
 * Minimums
 * ------------------------------------------------------------------ */

describe('the table minimum', () => {
  it('counts the inside bets together, however they are spread', () => {
    const nine = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`straight:${n}`, $(1)]));
    const t = bet(table(), 'S1', nine);
    expect(checkMinimums(t, 'S1')).toBe('Seat 1: the inside bets come to $9, $1 short of the $10 inside minimum.');
    expect(checkMinimums(bet(t, 'S1', { 'split:14-17': $(1) }), 'S1')).toBeNull();
  });

  it('holds each outside bet to the minimum on its own', () => {
    const t = bet(table(), 'S1', { red: $(10), 'dozen:2': $(5) });
    expect(checkMinimums(t, 'S1')).toBe('Seat 1: $5 on 2nd 12 is $5 short of the $10 outside minimum.');
  });

  it('refuses the release with the sentence, naming the seat, and draws nothing', () => {
    let t = table(DEFAULT_PRESET, 2);
    t = bet(t, 'S1', { red: $(10) });
    t = bet(t, 'S2', { 'straight:5': $(4) });
    const rng = createRng('minimums');
    expect(launch(t, rng)).toEqual({ ok: false, reason: 'Seat 2: the inside bets come to $4, $6 short of the $10 inside minimum.' });
    expect(rng.draws).toBe(0);
    expect(launchRefusal(t)).toBe('Seat 2: the inside bets come to $4, $6 short of the $10 inside minimum.');
  });

  it('refuses a layout with nothing on it', () => {
    const rng = createRng('empty');
    expect(launch(table(), rng)).toEqual({ ok: false, reason: 'There are no bets on the layout.' });
    expect(rng.draws).toBe(0);
  });
});

/* ------------------------------------------------------------------ *
 * The release and late bets
 * ------------------------------------------------------------------ */

describe('the release', () => {
  it('draws exactly two words: the pocket, then the physics seed', () => {
    const rng = createRng('two-draws');
    let t = bet(table(DEFAULT_PRESET, 1, $(1_000_000)), 'S1', { red: $(10) });
    for (let i = 0; i < 1000; i++) {
      const before = rng.draws;
      const launched = must(launch(t, rng));
      expect(rng.draws - before).toBe(2);
      expect(Number.isInteger(launched.spin!.physicsSeed)).toBe(true);
      expect(launched.spin!.physicsSeed).toBeGreaterThanOrEqual(0);
      expect(launched.spin!.physicsSeed).toBeLessThan(2 ** 32);
      t = abandonSpin(launched);
    }
  });

  it('spins the same pockets and seeds on the same seed', () => {
    const t = bet(table(), 'S1', { red: $(10) });
    const run = (seed: string) => {
      const rng = createRng(seed);
      return Array.from({ length: 50 }, () => must(launch(t, rng)).spin);
    };
    expect(run('alpha')).toEqual(run('alpha'));
    expect(run('alpha')).not.toEqual(run('beta'));
    expect(run('alpha').every((s) => wheelOf('AMERICAN').order.includes(s!.pocket))).toBe(true);
  });

  it('keeps the layout open while the ball is on the track, and locks it at "no more bets"', () => {
    let t = must(launchWith(bet(table(), 'S1', { red: $(10) }), 17, 1));
    expect(t.phase).toBe('SPINNING');
    expect(betsOpen(t)).toBe(true);
    t = bet(t, 'S1', { 'straight:17': $(10) });
    t = must(takeBack(t, 'S1', [{ bet: 'straight:17', amount: $(5) }]));
    t = bet(t, 'S1', { 'straight:17': $(5) });
    t = must(closeBets(t));
    expect(t.phase).toBe('CLOSED');
    expect(betsOpen(t)).toBe(false);
    expect(place(t, 'S1', [{ bet: 'black', amount: $(10) }])).toEqual({ ok: false, reason: 'No more bets.' });
    expect(clearBets(t, 'S1')).toEqual({ ok: false, reason: 'No more bets.' });
    const { table: settled } = settle(t);
    expect(seatOf(settled, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(20) + $(350));
  });

  it('closes the layout at the release when the table takes no late bets', () => {
    const rules = { ...defaultRules(), lateBets: false };
    const t = must(launchWith(bet(createTable(rules), 'S1', { red: $(10) }), 17, 1));
    expect(t.phase).toBe('CLOSED');
    expect(place(t, 'S1', [{ bet: 'black', amount: $(10) }])).toEqual({ ok: false, reason: 'No more bets.' });
    expect(closeBets(t)).toEqual({ ok: true, table: t, note: undefined });
  });

  it('hands back a late bet that leaves a seat under the minimum when the dealer waves off', () => {
    let t = must(launchWith(bet(table(DEFAULT_PRESET, 2), 'S1', { red: $(10) }), 17, 1));
    t = bet(t, 'S1', { black: $(5) });
    t = bet(t, 'S2', { 'straight:17': $(3) });
    const res = closeBets(t);
    expect(res).toMatchObject({
      ok: true,
      note: 'Seat 1: $5 on Black is under the $10 minimum and came back. Seat 2: $3 inside is under the $10 minimum and came back.',
    });
    const closed = must(res);
    expect(closed.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(10) }]);
    expect(seatOf(closed, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(10));
    expect(seatOf(closed, 'S2').bankroll).toBe(DEFAULT_BANKROLL);
  });

  it('will not spin into a pocket the wheel does not have', () => {
    const t = bet(table('european'), 'S1', { red: $(25) });
    expect(launchWith(t, DOUBLE_ZERO, 1)).toEqual({ ok: false, reason: 'There is no 00 on this wheel.' });
    expect(launchWith(bet(table(), 'S1', { red: $(10) }), TRIPLE_ZERO, 1)).toMatchObject({ ok: false });
    expect(launchWith(t, 5, -1)).toMatchObject({ ok: false });
    expect(launchWith(t, 5, 2 ** 32)).toMatchObject({ ok: false });
    expect(launchWith(t, 5, 0.5)).toMatchObject({ ok: false });
    expect(launchWith(must(launchWith(t, 5, 1)), 5, 1)).toEqual({ ok: false, reason: 'The ball is already in the wheel.' });
  });

  it('numbers the spin, and moves no money at the release', () => {
    const t = bet(table(), 'S1', { red: $(10) });
    const launched = must(launchWith(t, 5, 99));
    expect(launched.spin).toEqual({ n: 1, pocket: 5, physicsSeed: 99 });
    expect(players(launched)).toBe(players(t));
    expect(must(launchWith(play(t, 5), 6, 1)).spin!.n).toBe(2);
  });
});

/* ------------------------------------------------------------------ *
 * Settlement
 * ------------------------------------------------------------------ */

describe('settlement: every bet on every wheel', () => {
  const tables: Array<[WheelKind, TopLine]> = [
    ['AMERICAN', 'SANDS'],
    ['EUROPEAN', 'SANDS'],
    ['TRIPLE', 'SANDS'],
    ['TRIPLE', 'MGM'],
  ];

  for (const [wheel, topLine] of tables) {
    it(`pays every bet on the ${wheel.toLowerCase()} layout${wheel === 'TRIPLE' ? ` (${topLine} top line)` : ''} at its odds, on every pocket`, () => {
      const rules: TableRules = {
        wheel,
        zeroRule: 'NONE',
        topLine,
        lateBets: true,
        limits: { minChip: $(1), minInside: $(10), minOutside: $(10), maxStraight: $(500), maxEvenMoney: $(5000), maxDozenColumn: $(2500) },
      };
      const layout = layoutFor(wheel, topLine);
      const stake = $(10);
      const base = must(
        place(
          createTable(rules, { bankroll: $(100_000) }),
          'S1',
          layout.bets.map((b) => ({ bet: b.id, amount: stake })),
        ),
      );
      const before = seatOf(base, 'S1').bankroll;

      // Thousands of stakes are checked here, so the wrong ones are collected
      // and asserted once: an empty list, or every mistake by name.
      const wrong: string[] = [];
      for (const pocket of wheelOf(wheel).order) {
        const res = spinTo(base, pocket);
        expect(res.sequence).toHaveLength(layout.bets.length);
        let won = 0;
        const winners: string[] = [];
        for (const s of res.sequence) {
          const spec = layout.byId.get(s.bet)!;
          const wins = spec.pockets.includes(pocket);
          const want = wins
            ? { outcome: 'WIN', won: stake * RULE_SHEET_PAYS[spec.kind], returned: 0, remains: stake, net: stake * RULE_SHEET_PAYS[spec.kind] }
            : { outcome: 'LOSE', won: 0, returned: 0, remains: 0, net: -stake };
          const got = { outcome: s.outcome, won: s.won, returned: s.returned, remains: s.remains, net: s.net };
          if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${s.bet} on ${pocket}: ${JSON.stringify(got)}`);
          if (wins) {
            won += s.won;
            winners.push(s.bet);
          }
        }
        expect(seatOf(res.table, 'S1').bankroll).toBe(before + won);
        expect(res.table.stakes.map((s) => s.bet).sort()).toEqual(winners.sort());
        expect(res.table.stakes.every((s) => s.amount === stake && !s.prison)).toBe(true);
      }
      expect(wrong).toEqual([]);
    });
  }

  it('agrees with the catalogue on what every kind pays', () => {
    expect(PAYS).toEqual(RULE_SHEET_PAYS);
  });

  it('pays the double zero the way the rule sheet does: the five, the splits and trios that name it, and nothing outside', () => {
    const t = bet(table(DEFAULT_PRESET, 1, $(10_000)), 'S1', {
      'five:0-00-1-2-3': $(10),
      'split:0-00': $(10),
      'trio:0-00-2': $(10),
      'trio:0-1-2': $(10),
      'straight:00': $(10),
      red: $(10),
      black: $(10),
      'dozen:1': $(10),
      'column:3': $(10),
    });
    const res = spinTo(t, DOUBLE_ZERO);
    expect(outcomeOf(res, 'S1', 'five:0-00-1-2-3')).toMatchObject({ outcome: 'WIN', won: $(60) });
    expect(outcomeOf(res, 'S1', 'split:0-00')).toMatchObject({ outcome: 'WIN', won: $(170) });
    expect(outcomeOf(res, 'S1', 'trio:0-00-2')).toMatchObject({ outcome: 'WIN', won: $(110) });
    expect(outcomeOf(res, 'S1', 'straight:00')).toMatchObject({ outcome: 'WIN', won: $(350) });
    for (const id of ['trio:0-1-2', 'red', 'black', 'dozen:1', 'column:3']) expect(outcomeOf(res, 'S1', id)?.outcome, id).toBe('LOSE');
  });

  it('pays the Sands top line and the green box on the logo, and the MGM five-number line not at all', () => {
    const sands = spinTo(bet(table('strip-000'), 'S1', { 'top-line:0-00-000-1-2-3': $(15), green: $(15), 'trio:0-00-000': $(15) }), TRIPLE_ZERO);
    expect(outcomeOf(sands, 'S1', 'top-line:0-00-000-1-2-3')).toMatchObject({ outcome: 'WIN', won: $(75) });
    expect(outcomeOf(sands, 'S1', 'green')).toMatchObject({ outcome: 'WIN', won: $(165) });
    expect(outcomeOf(sands, 'S1', 'trio:0-00-000')).toMatchObject({ outcome: 'WIN', won: $(165) });
    const mgm = createTable({ ...presetRules('strip-000'), topLine: 'MGM' });
    const res = spinTo(bet(mgm, 'S1', { 'five:0-00-1-2-3': $(15) }), TRIPLE_ZERO);
    expect(outcomeOf(res, 'S1', 'five:0-00-1-2-3')?.outcome).toBe('LOSE');
  });

  it('pays the first four on the single-zero layout', () => {
    const res = spinTo(bet(table('european'), 'S1', { 'first-four:0-1-2-3': $(25) }), 3);
    expect(outcomeOf(res, 'S1', 'first-four:0-1-2-3')).toMatchObject({ outcome: 'WIN', won: $(200) });
  });
});

describe('the zero rules', () => {
  const OUTSIDE = { red: $(40), odd: $(40), low: $(40), 'dozen:1': $(40), 'column:1': $(40) };

  it('takes every outside bet in full on a green in Nevada', () => {
    for (const pocket of [0, DOUBLE_ZERO]) {
      const res = spinTo(bet(table(), 'S1', OUTSIDE), pocket);
      expect(res.sequence.every((s) => s.outcome === 'LOSE' && s.net === -$(40))).toBe(true);
    }
  });

  it('surrenders half of each even-money bet on 0 and on 00 in Atlantic City, and nothing of the dozens and columns', () => {
    for (const pocket of [0, DOUBLE_ZERO]) {
      const res = spinTo(bet(table('atlantic-city'), 'S1', OUTSIDE), pocket);
      for (const id of ['red', 'odd', 'low']) expect(outcomeOf(res, 'S1', id), id).toMatchObject({ outcome: 'HALF', returned: $(20), net: -$(20) });
      for (const id of ['dozen:1', 'column:1']) expect(outcomeOf(res, 'S1', id), id).toMatchObject({ outcome: 'LOSE', net: -$(40) });
      expect(res.table.stakes).toEqual([]);
    }
  });

  it('shares an even-money bet with the house on the 0 under la partage — to the cent', () => {
    const res = spinTo(bet(table('french'), 'S1', { red: $(105) }), 0);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'HALF', returned: $(52.5), net: -$(52.5) });
    expect(seatOf(res.table, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(52.5));
  });

  it('floors a half-back that falls between cents: rounding never favours the player', () => {
    const rules: TableRules = {
      ...presetRules('french'),
      limits: { minChip: 1, minInside: 1, minOutside: 1, maxStraight: $(100), maxEvenMoney: $(1000), maxDozenColumn: $(1000) },
    };
    const res = spinTo(bet(createTable(rules), 'S1', { red: 1001 }), 0);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'HALF', returned: 500, net: -501 });
  });

  it('gives half back under en prison to a seat that answers half', () => {
    const t = must(setPrisonChoice(bet(table('monte-carlo'), 'S1', { red: $(25), 'dozen:1': $(25) }), 'S1', 'HALF'));
    const res = spinTo(t, 0);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'HALF', returned: $(12.5) });
    expect(outcomeOf(res, 'S1', 'dozen:1')).toMatchObject({ outcome: 'LOSE' });
  });
});

describe('en prison', () => {
  /** A $25 red bet at the Monte Carlo table, imprisoned by a 0. */
  function imprisoned(): TableState {
    const res = spinTo(bet(table('monte-carlo'), 'S1', { red: $(25), 'dozen:1': $(25) }), 0);
    expect(outcomeOf(res, 'S1', 'red')).toEqual({ seat: 'S1', bet: 'red', amount: $(25), outcome: 'PRISON', won: 0, returned: 0, remains: $(25), net: 0 });
    expect(outcomeOf(res, 'S1', 'dozen:1')?.outcome).toBe('LOSE');
    return must(nextRound(res.table));
  }

  it('holds the whole stake on the layout under a marker, locked until the next spin', () => {
    const t = imprisoned();
    expect(t.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(25), prison: true }]);
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(50));
    expect(prisonStake(t, 'S1', 'red')).toBe($(25));
    expect(freeStake(t, 'S1', 'red')).toBe(0);
    expect(remove(t, 'S1', 'red')).toEqual({ ok: false, reason: 'That bet is en prison until the next spin.' });
    expect(clearBets(t, 'S1')).toEqual({ ok: false, reason: 'Only the bets en prison are down, and they stay until the next spin.' });
    expect(takeBack(t, 'S1', [{ bet: 'red', amount: $(25) }])).toMatchObject({ ok: false });
    expect(doubleBets(t, 'S1')).toEqual({ ok: false, reason: 'Nothing to double.' });
    // It is not a new bet: it needs no minimum and is enough on its own to spin for —
    // even after the minimum has been raised above it.
    expect(checkMinimums(t, 'S1')).toBeNull();
    expect(launchRefusal(t)).toBeNull();
    const raised = must(setRules(t, { ...t.rules, limits: { ...t.rules.limits, minOutside: $(50) } }));
    expect(prisonStake(raised, 'S1', 'red')).toBe($(25));
    expect(checkMinimums(raised, 'S1')).toBeNull();
    expect(launchRefusal(raised)).toBeNull();
    // A new bet on the same box is held to the minimum on its own.
    expect(checkMinimums(bet(raised, 'S1', { red: $(25) }), 'S1')).toBe('Seat 1: $25 on Red is $25 short of the $50 outside minimum.');
    expect(seatPattern(t, 'S1')).toEqual([]);
  });

  it('frees the stake without winnings when its bet wins, onto the layout as an ordinary bet', () => {
    const res = spinTo(imprisoned(), 1);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'FREED', won: 0, returned: 0, remains: $(25), net: 0 });
    const t = must(nextRound(res.table));
    expect(t.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(25) }]);
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(50));
    expect(seatOf(must(remove(t, 'S1', 'red')), 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(25));
  });

  it('loses the stake on any other result', () => {
    const res = spinTo(imprisoned(), 2);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'CONFISCATED', won: 0, remains: 0, net: -$(25) });
    expect(res.table.stakes).toEqual([]);
  });

  it('loses the stake on a second zero: single imprisonment', () => {
    const res = spinTo(imprisoned(), 0);
    expect(outcomeOf(res, 'S1', 'red')).toMatchObject({ outcome: 'CONFISCATED', net: -$(25) });
    expect(res.table.stakes).toEqual([]);
  });

  it('keeps a new bet on the same box apart from the prisoner, and joins them when both come back', () => {
    let t = bet(imprisoned(), 'S1', { red: $(25) });
    expect(stakesOf(t, 'S1')).toEqual([
      { seat: 'S1', bet: 'red', amount: $(25), prison: true },
      { seat: 'S1', bet: 'red', amount: $(25) },
    ]);
    // Clearing the layout picks up the new bet and leaves the prisoner under its marker.
    const cleared = must(clearBets(bet(t, 'S1', { black: $(25) }), 'S1'));
    expect(cleared.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(25), prison: true }]);
    expect(seatOf(cleared, 'S1').bankroll).toBe(seatOf(t, 'S1').bankroll + $(25));
    const res = spinTo(t, 3);
    expect(res.sequence.map((s) => s.outcome).sort()).toEqual(['FREED', 'WIN']);
    t = must(nextRound(res.table));
    expect(t.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(50) }]);
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(75) + $(25));
  });

  it('sends back whatever a freed stake takes over the maximum when it joins a winner', () => {
    let t = imprisoned();
    t = must(setRules(t, { ...t.rules, limits: { ...t.rules.limits, maxEvenMoney: $(40) } }));
    expect(prisonStake(t, 'S1', 'red')).toBe($(25));
    t = bet(t, 'S1', { red: $(25) });
    const res = spinTo(t, 3);
    expect(outcomeOf(res, 'S1', 'red')).toBeDefined();
    const freed = res.sequence.find((s) => s.outcome === 'FREED')!;
    expect(freed).toMatchObject({ returned: $(10), remains: $(15), net: 0 });
    expect(res.table.stakes).toEqual([{ seat: 'S1', bet: 'red', amount: $(40) }]);
    expect(players(res.table)).toBe(players(t) + $(25));
  });

  it('settles a prisoner at half when the table stops dealing en prison, or its player stands up', () => {
    const t = imprisoned();
    const partage = setRules(t, presetRules('french'));
    expect(partage).toMatchObject({ ok: true, note: 'The bets en prison were settled at half, as the French rule settles the last spin of a session.' });
    expect(seatOf(must(partage), 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(50) + $(12.5));
    expect(must(partage).stakes).toEqual([]);

    const two = must(setSeatOccupied(t, 'S2', true));
    const left = setSeatOccupied(two, 'S1', false);
    expect(left).toMatchObject({ ok: true, note: 'The bets en prison were settled at half.' });
    expect(seatOf(must(left), 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(50) + $(12.5));
    // Limits alone do not end a prison.
    expect(prisonStake(must(setRules(t, { ...t.rules, limits: { ...t.rules.limits, minInside: $(50) } })), 'S1', 'red')).toBe($(25));
  });
});

describe('winning bets stay up', () => {
  it('leaves a winner on the layout, pays only the winnings, and sweeps the losers', () => {
    const t = bet(table(), 'S1', { 'straight:17': $(10), 'split:17-20': $(10), red: $(20), black: $(20) });
    const after = play(t, 17);
    expect(after.stakes).toEqual([
      { seat: 'S1', bet: 'straight:17', amount: $(10) },
      { seat: 'S1', bet: 'split:17-20', amount: $(10) },
      { seat: 'S1', bet: 'black', amount: $(20) },
    ]);
    expect(seatOf(after, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(60) + $(350) + $(170) + $(20));
    // And it rides again: the next spin needs nothing new put down.
    expect(launchRefusal(after)).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * The dealer's order
 * ------------------------------------------------------------------ */

describe('the dealer’s order', () => {
  it('takes the losers outside then inside, pays the outside, then the inside with the straight-ups last', () => {
    let t = table(DEFAULT_PRESET, 2);
    t = bet(t, 'S1', {
      'straight:17': $(10),
      'split:17-20': $(10),
      red: $(10),
      black: $(10),
      'dozen:2': $(10),
      'column:2': $(10),
      'straight:5': $(10),
      'dozen:3': $(10),
      'five:0-00-1-2-3': $(10),
    });
    t = bet(t, 'S2', { odd: $(10), 'straight:17': $(10), 'six-line:13-14-15-16-17-18': $(10), even: $(10), 'straight:36': $(10) });
    const res = spinTo(t, 17);
    expect(res.sequence.map((s) => `${s.seat} ${s.bet}`)).toEqual([
      // Losers, outside, from the far end toward the wheel.
      'S1 dozen:3',
      'S1 red',
      'S2 even',
      // Losers, inside, from the foot of the layout toward the wheel.
      'S2 straight:36',
      'S1 straight:5',
      'S1 five:0-00-1-2-3',
      // Outside winners, far to near.
      'S1 column:2',
      'S1 dozen:2',
      'S2 odd',
      'S1 black',
      // Inside winners, lower odds first, straight-ups last, seat by seat.
      'S2 six-line:13-14-15-16-17-18',
      'S1 split:17-20',
      'S1 straight:17',
      'S2 straight:17',
    ]);
    const layout = layoutFor('AMERICAN');
    const steps = res.sequence.map((s) => dealerStep(s.outcome, layout.byId.get(s.bet)!.inside));
    expect(steps).toEqual([...steps].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)));
    expect(new Set(steps)).toEqual(new Set(ORDER));
  });

  it('lists each seat’s stakes in the same order, with a net that is their sum', () => {
    let t = table(DEFAULT_PRESET, 3);
    t = bet(t, 'S1', { red: $(10), 'straight:17': $(10) });
    t = bet(t, 'S3', { black: $(10) });
    const res = spinTo(t, 17);
    expect(res.settlements.map((s) => s.seat)).toEqual(['S1', 'S3']);
    expect(res.settlements[0].stakes.map((s) => s.bet)).toEqual(['red', 'straight:17']);
    expect(res.settlements[0].net).toBe(-$(10) + $(350));
    expect(res.settlements[1].net).toBe($(10));
  });

  it('files the zero rules’ outcomes with the sweep, and a freed prisoner with the payouts', () => {
    expect((['LOSE', 'HALF', 'PRISON', 'CONFISCATED'] as const).map((o) => dealerStep(o, false))).toEqual(Array(4).fill('SWEEP_OUTSIDE'));
    expect(dealerStep('FREED', false)).toBe('PAY_OUTSIDE');
    expect(dealerStep('WIN', true)).toBe('PAY_INSIDE');
  });
});

/* ------------------------------------------------------------------ *
 * The guard and the phases
 * ------------------------------------------------------------------ */

describe('settling once', () => {
  it('pays once, however many times it is asked', () => {
    const closed = must(closeBets(must(launchWith(bet(table(), 'S1', { 'straight:17': $(10) }), 17, 1))));
    const once = settle(closed);
    const twice = settle(once.table);
    expect(twice.settlements).toEqual([]);
    expect(twice.sequence).toEqual([]);
    expect(twice.record).toBeNull();
    expect(twice.table).toBe(once.table);
    expect(settle(closed).table.seats).toEqual(once.table.seats);
  });

  it('will not settle a ball still on the track, or a layout with no ball', () => {
    const spinning = must(launchWith(bet(table(), 'S1', { red: $(10) }), 17, 1));
    expect(settle(spinning).table).toBe(spinning);
    expect(settle(table()).settlements).toEqual([]);
  });

  it('opens the next spin only once the spin is paid, and lifts the dolly', () => {
    const closed = must(closeBets(must(launchWith(bet(table(), 'S1', { red: $(10) }), 17, 1))));
    expect(nextRound(closed)).toEqual({ ok: false, reason: 'The ball is still rolling.' });
    expect(nextRound(table())).toEqual({ ok: false, reason: 'The layout is already open.' });
    const settled = settle(closed).table;
    expect(settled.dolly).toBe(17);
    expect(settled.phase).toBe('SETTLED');
    expect(place(settled, 'S1', [{ bet: 'red', amount: $(10) }])).toEqual({ ok: false, reason: 'Wait for the dolly to come off the layout.' });
    const open = must(nextRound(settled));
    expect(open).toMatchObject({ phase: 'BETTING', dolly: null, spin: null, settled: false });
  });
});

describe('no spin', () => {
  it('puts the table back to betting with every stake where it was and nothing paid', () => {
    const t = bet(table(), 'S1', { red: $(10) });
    let spinning = must(launchWith(t, 17, 1));
    spinning = bet(spinning, 'S1', { 'straight:17': $(10) });
    const back = abandonSpin(spinning);
    expect(back).toMatchObject({ phase: 'BETTING', spin: null, settled: false, dolly: null });
    expect(back.stakes).toEqual(spinning.stakes);
    expect(seatOf(back, 'S1').bankroll).toBe(DEFAULT_BANKROLL - $(20));
    expect(abandonSpin(must(closeBets(spinning))).stakes).toEqual(spinning.stakes);
  });

  it('refunds nothing for a spin that was already paid', () => {
    const settled = spinTo(bet(table(), 'S1', { 'straight:17': $(10) }), 17).table;
    const back = abandonSpin(settled);
    expect(seatOf(back, 'S1').bankroll).toBe(seatOf(settled, 'S1').bankroll);
    expect(back.stakes).toEqual(settled.stakes);
    expect(back).toMatchObject({ phase: 'BETTING', dolly: null });
    const open = table();
    expect(abandonSpin(open)).toBe(open);
  });
});

describe('changing the rules', () => {
  it('waits for the spin to finish, and refuses rules it cannot deal', () => {
    const spinning = must(launchWith(bet(table(), 'S1', { red: $(10) }), 17, 1));
    expect(setRules(spinning, presetRules('european'))).toEqual({ ok: false, reason: 'Wait for the spin to finish.' });
    expect(setRules(table(), { ...defaultRules(), zeroRule: 'LA_PARTAGE' })).toEqual({
      ok: false,
      reason: 'La partage is dealt on the single-zero wheel only.',
    });
  });

  it('brings the chips on the same layout inside the new limits, the excess back to the bankroll', () => {
    const t = bet(table(DEFAULT_PRESET, 1, $(20_000)), 'S1', { 'straight:17': $(400), red: $(3000), 'dozen:1': $(17) });
    const res = setRules(t, { ...t.rules, limits: { ...t.rules.limits, minChip: $(5), minInside: $(10), minOutside: $(10), maxStraight: $(100) } });
    expect(res).toMatchObject({ ok: true, note: 'Some chips came down to fit the new limits.' });
    const next = must(res);
    expect(seatPattern(next, 'S1')).toEqual([
      { bet: 'straight:17', amount: $(100) },
      { bet: 'red', amount: $(3000) },
      { bet: 'dozen:1', amount: $(15) },
    ]);
    expect(players(next)).toBe(players(t));
    expect(setRules(t, t.rules)).toEqual({ ok: true, table: expect.anything(), note: undefined });
  });

  it('gives every chip back when the layout changes, and starts the reader board again with a new wheel', () => {
    let t = play(bet(table(), 'S1', { red: $(10), 'straight:00': $(10) }), 1);
    expect(t.history).toEqual([1]);
    const res = setRules(t, presetRules('european'));
    expect(res).toMatchObject({ ok: true, note: 'The layout changed, so every bet came back to its player.' });
    t = must(res);
    expect(t.stakes).toEqual([]);
    expect(seatOf(t, 'S1').bankroll).toBe(DEFAULT_BANKROLL + $(10) - $(10));
    expect(t.history).toEqual([]);
    expect(t.counts.every((c) => c === 0)).toBe(true);
    expect(t.spins).toBe(1);
    // The triple-zero table's other top line is a different layout on the same wheel.
    const sands = play(bet(table('strip-000'), 'S1', { red: $(15) }), 1);
    const mgm = must(setRules(sands, { ...sands.rules, topLine: 'MGM' }));
    expect(mgm.stakes).toEqual([]);
    expect(mgm.history).toEqual([1]);
  });
});

/* ------------------------------------------------------------------ *
 * Seats
 * ------------------------------------------------------------------ */

describe('seats', () => {
  it('seats five players with their own colours and bankrolls, one occupied by default', () => {
    const t = table();
    expect(t.seats.map((s) => s.id)).toEqual([...SEAT_IDS]);
    expect(t.seats.map((s) => s.occupied)).toEqual([true, false, false, false, false]);
    expect(new Set(t.seats.map((s) => s.colour)).size).toBe(5);
    expect(t.seats.every((s) => s.bankroll === DEFAULT_BANKROLL && s.boughtIn === DEFAULT_BANKROLL)).toBe(true);
    expect(t.counts).toHaveLength(POCKET_SLOTS);
    expect(createTable(defaultRules(), { seats: 9 }).seats.every((s) => s.occupied)).toBe(true);
  });

  it('keeps somebody at the table, and gives a leaving player their chips back', () => {
    expect(setSeatOccupied(table(), 'S1', false)).toEqual({ ok: false, reason: 'Somebody has to be at the table.' });
    let t = bet(table(DEFAULT_PRESET, 2), 'S2', { red: $(10) });
    t = must(setSeatOccupied(t, 'S2', false));
    expect(t.stakes).toEqual([]);
    expect(seatOf(t, 'S2')).toMatchObject({ occupied: false, bankroll: DEFAULT_BANKROLL });
  });

  it('never lets two seated players share a colour', () => {
    let t = table(DEFAULT_PRESET, 2);
    expect(setSeatColour(t, 'S2', 0)).toEqual({ ok: false, reason: 'Another player has that colour.' });
    t = must(setSeatColour(t, 'S2', 5));
    expect(seatOf(t, 'S2').colour).toBe(5);
    // A player who stands up leaves their colour free; if it is taken when they sit
    // back down, they get the first colour nobody is using.
    t = must(setSeatOccupied(t, 'S2', false));
    t = must(setSeatColour(t, 'S1', 5));
    t = must(setSeatOccupied(t, 'S2', true));
    expect(seatOf(t, 'S2').colour).toBe(0);
    expect(setSeatColour(t, 'S1', 6)).toEqual({ ok: false, reason: 'There is no such colour.' });
  });

  it('renames, buys in, and takes the en prison answer while bets are open', () => {
    let t = must(renameSeat(table(), 'S1', '   A very long player name indeed  '));
    expect(seatOf(t, 'S1').name).toBe('A very long play');
    expect(seatOf(must(renameSeat(t, 'S1', '  ')), 'S1').name).toBe('Seat 1');
    t = must(rebuy(t, 'S1', $(500)));
    expect(seatOf(t, 'S1')).toMatchObject({ bankroll: DEFAULT_BANKROLL + $(500), boughtIn: DEFAULT_BANKROLL + $(500) });
    expect(rebuy(t, 'S1', 0)).toMatchObject({ ok: false });
    t = must(setPrisonChoice(t, 'S1', 'HALF'));
    expect(seatOf(t, 'S1').prisonChoice).toBe('HALF');
    const closed = must(closeBets(must(launchWith(bet(t, 'S1', { red: $(10) }), 17, 1))));
    expect(setPrisonChoice(closed, 'S1', 'PRISON')).toEqual({ ok: false, reason: 'No more bets.' });
  });
});

/* ------------------------------------------------------------------ *
 * The books
 * ------------------------------------------------------------------ */

describe('the books', () => {
  it('keeps each seat’s statistics and the spin’s record', () => {
    let t = table(DEFAULT_PRESET, 2);
    t = bet(t, 'S1', { 'straight:17': $(10), red: $(10) });
    const res = spinTo(t, 17);
    const s = seatOf(res.table, 'S1').stats;
    expect(s).toMatchObject({ spins: 1, wagered: $(20), returned: $(20) + $(350) - $(10), biggestWin: $(340), winningSpins: 1, netHistory: [$(340)] });
    expect(s.expectedLoss).toBeCloseTo(($(20) * 2) / 38, 9);
    expect(seatOf(res.table, 'S2').stats.spins).toBe(0);
    expect(res.record).toEqual({ n: 1, pocket: 17, seats: [{ seat: 'S1', wagered: $(20), net: $(340), expectedLoss: s.expectedLoss }] });
    expect(res.table.records).toEqual([res.record]);
    expect(res.table.counts[17]).toBe(1);
    expect(res.table.history).toEqual([17]);
    expect(res.table.spins).toBe(1);
  });

  it('charges a free even-money stake for its whole life under en prison, and the prisoner nothing when it rides', () => {
    const a = $(25);
    const first = spinTo(bet(table('monte-carlo'), 'S1', { red: a }), 0);
    expect(first.record!.seats[0].expectedLoss).toBeCloseTo((a * 19) / 1369, 9);
    const second = spinTo(must(nextRound(first.table)), 2);
    expect(second.record!.seats[0]).toMatchObject({ wagered: a, net: -a, expectedLoss: 0 });
    const half = spinTo(must(setPrisonChoice(bet(table('monte-carlo'), 'S1', { red: a }), 'S1', 'HALF')), 5);
    expect(half.record!.seats[0].expectedLoss).toBeCloseTo(a / 74, 9);
  });

  it('corrects the expected loss when a prisoner is settled at half off the wheel', () => {
    const a = $(25);
    const jailed = must(nextRound(spinTo(bet(table('monte-carlo'), 'S1', { red: a }), 0).table));
    const before = seatOf(jailed, 'S1').stats;
    const after = seatOf(must(setRules(jailed, presetRules('french'))), 'S1').stats;
    expect(after.wagered - before.wagered).toBe(a);
    expect(after.returned - before.returned).toBe(a / 2);
    expect(after.expectedLoss - before.expectedLoss).toBeCloseTo(a / 2 - (a * 19) / 37, 9);
    // Over the bet's whole life that is exactly what half back costs: the green's share of half the stake.
    expect(after.expectedLoss).toBeCloseTo((a * 19) / 1369 + a / 2 - (a * 19) / 37, 9);
  });

  it('keeps its lists short enough to persist every spin', () => {
    let t = bet(table(DEFAULT_PRESET, 1, $(100_000)), 'S1', { red: $(10) });
    const order = wheelOf('AMERICAN').order;
    const spun: Pocket[] = [];
    for (let i = 0; i < RECORDS_LIMIT + 1; i++) {
      const pocket = order[(i * 7) % order.length];
      spun.push(pocket);
      t = play(t, pocket);
      const again = rebet(t, 'S1', [{ bet: 'red', amount: $(10) }]);
      if (again.ok) t = again.table;
    }
    expect(t.history).toEqual(spun.slice(-HISTORY_LIMIT));
    expect(t.records).toHaveLength(RECORDS_LIMIT);
    expect(t.records[RECORDS_LIMIT - 1].n).toBe(RECORDS_LIMIT + 1);
    expect(seatOf(t, 'S1').stats.netHistory).toHaveLength(NET_HISTORY_LIMIT);
    expect(t.counts.reduce((n, c) => n + c, 0)).toBe(RECORDS_LIMIT + 1);
    expect(t.spins).toBe(RECORDS_LIMIT + 1);
    const s = seatOf(t, 'S1').stats;
    expect(s.netHistory[s.netHistory.length - 1]).toBe(s.returned - s.wagered);
  });

  it('settles a stake on a bet the layout does not book by handing it back, never by paying it', () => {
    const stake = { seat: 'S1' as SeatId, bet: 'split:0-3', amount: $(10) };
    expect(settleStake(stake, undefined, 3, defaultRules(), 'PRISON')).toMatchObject({ won: 0, returned: $(10), remains: 0, net: 0 });
    const damaged = { ...bet(table(), 'S1', { red: $(10) }), stakes: [stake] };
    expect(launchRefusal(damaged)).toBe('There is a bet down that this layout does not book.');
  });
});

/* ------------------------------------------------------------------ *
 * Conservation
 * ------------------------------------------------------------------ */

describe('the money', () => {
  /*
   * The one assertion that catches a stake taken and not returned, or
   * returned twice, anywhere in the money path. Five seats bet at random on
   * every kind of bet the table books, en prison included, while the rules
   * change under them, seats stand up and sit down, the dealer calls "no
   * spin", and bets go down and come up while the ball is on the track.
   * After every spin, what the players hold plus what the house has taken is
   * exactly what they bought in with.
   */
  it('is conserved across thousands of spins of random bets at five seats, through every door', () => {
    const choose = createRng('conservation: choices');
    const wheelRng = createRng('conservation: wheel');
    let t = createTable(presetRules('monte-carlo'), { seats: 5, bankroll: $(5000) });
    let house = 0;
    let settledSpins = 0;
    const boughtIn = () => t.seats.reduce((n, s) => n + s.boughtIn, 0);
    const prisonTake = (seats: readonly SeatId[] | null) =>
      t.stakes.filter((s) => s.prison && (!seats || seats.includes(s.seat))).reduce((n, s) => n + s.amount - winnings(s.amount, 1, 2), 0);
    const randomPlacements = (): Placement[] => {
      const layout = layoutFor(t.rules.wheel, t.rules.topLine);
      return Array.from({ length: 1 + choose.int(4) }, () => ({
        bet: layout.bets[choose.int(layout.bets.length)].id,
        amount: t.rules.limits.minChip * (1 + choose.int(40)),
      }));
    };
    const attempt = (res: ActionResult) => {
      if (res.ok) t = res.table;
    };

    for (let i = 0; i < 3000; i++) {
      if (choose.int(30) === 0) {
        const next = presetRules(RULE_PRESETS[choose.int(RULE_PRESETS.length)].id);
        const moved = layoutFor(next.wheel, next.topLine) !== layoutFor(t.rules.wheel, t.rules.topLine);
        const take = moved || next.zeroRule !== 'EN_PRISON' ? prisonTake(null) : 0;
        const res = setRules(t, next);
        expect(res.ok).toBe(true);
        house += take;
        t = must(res);
      }
      if (choose.int(40) === 0) {
        const seat = SEAT_IDS[1 + choose.int(4)];
        const standing = seatOf(t, seat).occupied;
        const take = standing ? prisonTake([seat]) : 0;
        const res = setSeatOccupied(t, seat, !standing);
        if (res.ok) {
          house += take;
          t = res.table;
        }
      }
      for (const seat of t.seats.filter((s) => s.occupied)) {
        if (choose.int(10) === 0) attempt(setPrisonChoice(t, seat.id, choose.int(2) === 0 ? 'HALF' : 'PRISON'));
        if (seatOf(t, seat.id).bankroll < $(1000)) t = must(rebuy(t, seat.id, $(5000)));
        const move = choose.int(10);
        if (move < 6) attempt(place(t, seat.id, randomPlacements()));
        else if (move === 6) attempt(clearBets(t, seat.id));
        else if (move === 7) attempt(doubleBets(t, seat.id));
        else if (move === 8) attempt(rebet(t, seat.id, randomPlacements()));
        else {
          const pattern = seatPattern(t, seat.id);
          if (pattern.length > 0) {
            const p = pattern[choose.int(pattern.length)];
            attempt(takeBack(t, seat.id, [{ bet: p.bet, amount: t.rules.limits.minChip * (1 + choose.int(p.amount / t.rules.limits.minChip)) }]));
          }
        }
        if (checkMinimums(t, seat.id)) attempt(clearBets(t, seat.id));
      }

      const launched = launch(t, wheelRng);
      if (!launched.ok) continue;
      t = launched.table;
      if (t.phase === 'SPINNING' && choose.int(3) === 0) {
        const late = t.seats.filter((s) => s.occupied)[0];
        attempt(place(t, late.id, randomPlacements()));
      }
      if (choose.int(40) === 0) {
        t = abandonSpin(t);
        continue;
      }
      t = must(closeBets(t));
      const out = settle(t);
      house -= out.sequence.reduce((n, s) => n + s.net, 0);
      t = must(nextRound(out.table));
      settledSpins++;

      expect(players(t) + house, `spin ${i}`).toBe(boughtIn());
    }

    expect(settledSpins).toBeGreaterThan(2000);
    for (const seat of t.seats) {
      expect(seat.bankroll + onLayout(t, seat.id), seat.id).toBe(seat.boughtIn + seat.stats.returned - seat.stats.wagered);
    }
  });
});
