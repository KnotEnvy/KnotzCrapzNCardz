/**
 * What the felt reacts to.
 *
 * `deriveFx` is the only part of the effects layer with a decision in it, and
 * getting one wrong is silent: the table simply does not react, or lights a
 * circle that lost. Nothing else would notice.
 *
 * Every settlement here comes out of the real engine from a stacked shoe, so
 * these are the ones the game produces rather than ones written to match.
 */

import { describe, expect, it } from 'vitest';
import { deriveFx, MAX_FLIGHTS, NO_FX, sweepFor, type TableFx } from './Fx';
import { COMPACT, FULL, insuranceSpot, payPoint, sideSpot } from './layout';
import { dollars } from '@/lib/engine/money';
import { settle } from '@/lib/engine/resolve';
import { createRng } from '@/lib/engine/rng';
import { defaultRules } from '@/lib/engine/rules';
import { enabledSideBets } from '@/lib/engine/sidebets';
import {
  closeOffers,
  createTable,
  deal,
  dealerPlayOut,
  double,
  hit,
  setBet,
  setSideBet,
  split,
  stand,
  surrender,
  takeEvenMoney,
  takeInsurance,
  type ActionResult,
} from '@/lib/engine/table';
import type { Card, Rank, SideBetKind, Suit, TableRules, TableState } from '@/lib/engine/types';
import { seatSettleDelay, seatSweepDelay } from '@/lib/settleClock';

const g = FULL;
const tray = { x: g.tray.x, y: g.tray.y };

const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const FACES: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };

/** `'Ts 6h'` into cards, in the order they leave the shoe. */
function cards(spec: string): Card[] {
  return spec.split(' ').map((c, i) => ({
    rank: FACES[c[0]] ?? (Number(c[0]) as Rank),
    suit: SUITS[c[1]],
    id: 900_000 + i,
  }));
}

function must(res: ActionResult): TableState {
  if (!res.ok) throw new Error(res.reason);
  return res.table;
}

type Move = (t: TableState) => ActionResult;

/** One round, dealt from `order`, played with `moves`, and settled. */
function round(
  order: string,
  moves: Move[] = [],
  opts: { seats?: number; rules?: Partial<TableRules>; side?: SideBetKind[]; bet?: number } = {},
) {
  const rng = createRng('fx');
  const { seats = 1, bet = dollars(10), side = [] } = opts;
  let t = createTable({ ...defaultRules(), ...opts.rules }, rng, { seats });
  const front = cards(order);
  t = { ...t, shoe: { ...t.shoe, cards: [...front, ...t.shoe.cards], size: t.shoe.size + front.length } };
  for (const seat of t.seats.filter((s) => s.occupied)) {
    t = must(setBet(t, seat.id, bet));
    for (const kind of side) t = must(setSideBet(t, seat.id, kind, dollars(5)));
  }
  t = must(deal(t, rng));
  for (const move of moves) t = must(move(t));
  const { table, settlements } = settle(dealerPlayOut(t));
  expect(settlements.length).toBeGreaterThan(0);
  return { table, settlements, fx: deriveFx(table, settlements, g) };
}

const tones = (fx: TableFx) => fx.flashes.map((f) => f.tone);
const flight = (fx: TableFx, key: string) => fx.flights.find((f) => f.key === key);

/* ------------------------------------------------------------------ */

describe('one hand', () => {
  it('says nothing until there is a settlement', () => {
    const fresh = createTable(defaultRules(), createRng('fx'), { seats: 1 });
    expect(deriveFx(fresh, [], g)).toEqual({ ...NO_FX, round: fresh.round });
  });

  it('pays a winner from the tray, beside the bet, and leaves the bet alone', () => {
    // Twenty against nineteen.
    const { fx } = round('Ts Th Ks 9h', [stand]);
    expect(tones(fx)).toEqual(['win']);
    expect(fx.flights).toHaveLength(1);
    expect(fx.flights[0]).toMatchObject({ kind: 'pay', from: tray, to: payPoint(g, 0), cents: dollars(10), rests: true });
    expect(sweepFor(fx, 0)).toBeNull();
    // An ordinary win is not a celebration.
    expect(fx.bursts).toHaveLength(0);
    expect(fx.wash).toBe(false);
  });

  it('rakes a loser into the tray and clears the circle', () => {
    const { fx } = round('Ts Th 9s Kh', [stand]);
    expect(tones(fx)).toEqual(['lose']);
    expect(fx.flights).toHaveLength(1);
    expect(fx.flights[0]).toMatchObject({ kind: 'rake', from: g.seats[0], to: tray, cents: dollars(10), rests: false });
    expect(sweepFor(fx, 0)).toMatchObject({ stays: 0 });
  });

  it('is silent on a push', () => {
    const { settlements, fx } = round('Ts Th 9s 9h', [stand]);
    expect(settlements[0].net).toBe(0);
    expect(fx).toEqual({ ...NO_FX, round: fx.round });
  });

  it('rakes the double as well as the bet', () => {
    // Eleven, doubled into thirteen, against twenty.
    const { fx } = round('6s Th 5s Kh 2d', [double]);
    expect(flight(fx, '0-rake')?.cents).toBe(dollars(20));
  });

  it('gives back half of a surrender', () => {
    const { fx } = round('Ts Th 6s 7h', [surrender], { rules: { surrender: 'LATE' } });
    expect(tones(fx)).toEqual(['lose']);
    expect(flight(fx, '0-rake')?.cents).toBe(dollars(5));
    expect(sweepFor(fx, 0)?.stays).toBe(dollars(5));
  });
});

describe('a natural', () => {
  it('gets the gold, the burst and the wash', () => {
    const { fx } = round('As 9h Ks 8h');
    expect(tones(fx)).toEqual(['blackjack']);
    expect(flight(fx, '0-pay')?.cents).toBe(dollars(15));
    expect(fx.bursts).toHaveLength(1);
    expect(fx.wash).toBe(true);
  });

  it('gets nothing when the dealer has one too', () => {
    const { fx } = round('As Kh Ks Ah');
    expect(fx).toEqual({ ...NO_FX, round: fx.round });
  });

  it('is not what a split ace makes with a ten', () => {
    // Ace-king on a split pays even money. It must not be cheered as a natural.
    const { table, fx } = round('As 9h Ad 8h Ks Qs', [split]);
    expect(table.seats[0].hands).toHaveLength(2);
    expect(tones(fx)).toEqual(['win']);
    expect(fx.bursts).toHaveLength(0);
    expect(fx.wash).toBe(false);
  });

  it('is not what three cards to twenty-one make', () => {
    const { fx } = round('7s 9h 7d 8h 7c', [hit]);
    expect(tones(fx)).toEqual(['win']);
    expect(fx.wash).toBe(false);
  });

  it('looks the same at even money whatever the hole card was', () => {
    // One of these settles as a push and a winning insurance bet, the other as
    // a blackjack and a losing one. The player was paid ten dollars both times.
    const play = (hole: string) => round(`As Ah Ks ${hole}`, [(t) => takeEvenMoney(t, 'A'), closeOffers]).fx;
    const [dealerHas, dealerHasNot] = [play('Kh'), play('8h')];
    expect(dealerHas).toEqual(dealerHasNot);
    expect(tones(dealerHas)).toEqual(['blackjack']);
    expect(dealerHas.flights.map((f) => [f.kind, f.cents])).toEqual([['pay', dollars(10)]]);
  });
});

describe('insurance', () => {
  it('moves its own chips and leaves the circle to the hand', () => {
    const insured: Move[] = [(t) => takeInsurance(t, 'A', dollars(5)), closeOffers];

    // The dealer has it: the hand loses and insurance pays two to one.
    const paid = round('Ts Ah 9s Kh', insured).fx;
    expect(tones(paid)).toEqual(['lose']);
    expect(flight(paid, '0-insurance')).toMatchObject({ kind: 'pay', from: tray, to: insuranceSpot(g, 0), cents: dollars(10) });

    // The dealer does not: the hand wins and insurance is taken.
    const lost = round('Ts Ah 9s 7h', [...insured, stand]).fx;
    expect(tones(lost)).toEqual(['win']);
    expect(flight(lost, '0-insurance')).toMatchObject({ kind: 'rake', from: insuranceSpot(g, 0), cents: dollars(5) });
  });
});

describe('a split', () => {
  it('takes the hand that lost, pays the one that won, and leaves the survivor', () => {
    // Eighteen and a twelve that busts, against a seventeen: one won, one lost.
    const { settlements, fx } = round('8s Th 8d 7h Ts 4s Kd', [split, stand, hit]);
    expect(settlements.filter((s) => s.kind === 'MAIN').map((s) => Math.sign(s.net))).toEqual([1, -1]);
    expect(fx.flashes).toHaveLength(0);
    expect(sweepFor(fx, 0)).toMatchObject({ stays: dollars(10) });
    expect(fx.flights.map((f) => [f.kind, f.cents])).toEqual([['rake', dollars(10)], ['pay', dollars(10)]]);
  });
});

describe('side bets', () => {
  const side: SideBetKind[] = ['PERFECT_PAIRS', 'TWENTY_ONE_PLUS_THREE'];

  it('lights the box that paid and not the one that lost', () => {
    // A mixed pair that makes no poker hand, on a main bet that loses.
    const { table, settlements, fx } = round('8s Th 8d Kh', [stand], { side });
    const kinds = enabledSideBets(table.rules.sideBets);
    const net = (k: SideBetKind) => settlements.find((s) => s.sideKind === k)!.net;
    expect(net('PERFECT_PAIRS')).toBeGreaterThan(0);
    expect(net('TWENTY_ONE_PLUS_THREE')).toBeLessThan(0);

    const at = sideSpot(g, 0, kinds.indexOf('PERFECT_PAIRS'), kinds.length);
    expect(fx.sides).toEqual([{ key: '0-PERFECT_PAIRS', at, delay: 0 }]);
    expect(flight(fx, '0-PERFECT_PAIRS')).toMatchObject({ kind: 'pay', to: at, cents: net('PERFECT_PAIRS') });
    expect(flight(fx, '0-TWENTY_ONE_PLUS_THREE')).toMatchObject({ kind: 'rake', to: tray });
    // The circle still tells the truth about the hand.
    expect(tones(fx)).toEqual(['lose']);
  });
});

describe('a full table', () => {
  // Seat one wins, seat two loses, seat three pushes. Dealer has nineteen.
  const three = () => round('Ts Tc 9s Th Kd 8c Td 9h', [stand, stand, stand], { seats: 3 });

  it('answers for each seat on its own beat, left to right', () => {
    const { fx } = three();
    expect(fx.flashes.map((f) => [f.seat, f.tone, f.delay])).toEqual([
      [0, 'win', seatSettleDelay(0)],
      [1, 'lose', seatSettleDelay(1)],
    ]);
    expect(seatSettleDelay(1)).toBeGreaterThan(seatSettleDelay(0));
  });

  it('takes the chips on the same beat the raked chip leaves', () => {
    // If these ever differ the felt shows a chip vanish and then, separately, a
    // chip arrive. The mixer plays its sweep off the same number.
    const { fx } = three();
    expect(sweepFor(fx, 1)?.delay).toBe(seatSweepDelay(1));
    expect(flight(fx, '1-rake')?.delay).toBe(seatSweepDelay(1));
  });

  it('never drops a main bet to make room for a side bet', () => {
    const all: SideBetKind[] = ['PERFECT_PAIRS', 'TWENTY_ONE_PLUS_THREE', 'LUCKY_LADIES', 'ROYAL_MATCH', 'BUST_IT', 'SUPER_SEVENS'];
    const on = Object.fromEntries(all.map((k) => [k, true])) as Record<SideBetKind, boolean>;
    const { fx } = round('Ts Tc 9s Th Kd 8c Td 9h', [stand, stand, stand], { seats: 3, side: all, rules: { sideBets: on } });
    expect(fx.flights).toHaveLength(MAX_FLIGHTS);
    expect(flight(fx, '0-pay')).toBeDefined();
    expect(flight(fx, '1-rake')).toBeDefined();
    expect(new Set(fx.flights.map((f) => f.key)).size).toBe(MAX_FLIGHTS);
  });

  it('lands on the shallow table’s circles when that is the table', () => {
    const { table, settlements } = three();
    const fx = deriveFx(table, settlements, COMPACT);
    expect(flight(fx, '0-pay')?.to).toEqual(payPoint(COMPACT, 0));
    expect(flight(fx, '1-rake')?.from).toEqual(COMPACT.seats[1]);
  });
});
