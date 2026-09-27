/**
 * The exact figures.
 *
 * Roulette is small enough to be solved on the back of a ticket. A spin is one
 * of 37, 38 or 39 equally likely pockets, and a bet is a list of the pockets
 * it wins on and a price; its return is one fraction. So no figure this game
 * prints is a simulation, a published number or an estimate — each one is a
 * ratio of two integers, kept as a ratio here and only turned into a decimal
 * at the moment it is printed.
 *
 * Three things are worked out here, and everything else prices itself from
 * them:
 *
 *   - **Every bet, on every wheel, under every zero rule.** A bet covering n
 *     pockets at p to 1 on a wheel of N returns n(p + 1) in N, which is why
 *     every bet on the double-zero wheel loses 2 in 38 — except the
 *     five-number line, which is one pocket short of being priced like the
 *     rest and loses 3 in 38.
 *
 *   - **The even-money bets and the zeros.** Surrender and la partage hand back
 *     half a stake on a green, which halves the edge. En prison is the one
 *     figure with a subtlety: the imprisoned stake rides a second spin, so it
 *     costs 19/1369 (1.388%) of each *initial* bet but 1/74 (1.351%) of each
 *     unit actually *wagered* — exactly la partage — and the published figures
 *     for it run from one to the other depending on which the writer divided
 *     by. Both are here, named apart.
 *
 *   - **What a layout costs.** A player's chips, priced stake by stake: the
 *     expected loss of the whole pattern, per spin and per hour at the sixty
 *     spins an hour a Strip table deals. This is also what the settlement
 *     charges each seat as its expected loss, so a player's luck — the net
 *     plus the expected loss — is measured against exactly the game the felt
 *     describes.
 *
 * The published figures (the Wizard of Odds, the regulators' rule sheets) are
 * a cross-check, never a source: `analysis.test.ts` holds every one of them
 * against the arithmetic here.
 */

import { callAvailable, callName, callPockets, callUnits, expandCall, isEvenMoney, layoutFor } from './bets';
import type { BetKind, BetSpec, CallBet, Placement, Pocket, PrisonChoice, TableRules, WheelKind, ZeroRule } from './types';
import { wheelOf } from './wheel';

/* ------------------------------------------------------------------ *
 * Ratios
 * ------------------------------------------------------------------ */

/**
 * A fraction of two integers, always in lowest terms with a positive
 * denominator. Every edge in the game is one of these; `value` is the only
 * way one becomes a float, and it happens at the edge of the program.
 */
export interface Ratio {
  readonly num: number;
  readonly den: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

export function ratio(num: number, den: number): Ratio {
  if (!Number.isInteger(num) || !Number.isInteger(den) || den === 0) {
    throw new Error(`${num}/${den} is not a ratio of integers`);
  }
  const sign = den < 0 ? -1 : 1;
  const g = gcd(num, den) || 1;
  return { num: (sign * num) / g, den: (sign * den) / g };
}

export const NOTHING: Ratio = { num: 0, den: 1 };

export function addRatio(a: Ratio, b: Ratio): Ratio {
  const g = gcd(a.den, b.den);
  return ratio(a.num * (b.den / g) + b.num * (a.den / g), (a.den / g) * b.den);
}

export function subRatio(a: Ratio, b: Ratio): Ratio {
  return addRatio(a, { num: -b.num, den: b.den });
}

export function mulRatio(a: Ratio, b: Ratio): Ratio {
  return ratio(a.num * b.num, a.den * b.den);
}

export function divRatio(a: Ratio, b: Ratio): Ratio {
  return ratio(a.num * b.den, a.den * b.num);
}

/** A ratio times a whole number: an edge applied to a stake in cents. */
export function scaleRatio(a: Ratio, k: number): Ratio {
  return ratio(a.num * k, a.den);
}

/** Negative, zero or positive, as `a` is below, equal to or above `b`. */
export function compareRatio(a: Ratio, b: Ratio): number {
  return Math.sign(a.num * b.den - b.num * a.den);
}

export function value(r: Ratio): number {
  return r.num / r.den;
}

export function percent(r: Ratio): number {
  return (100 * r.num) / r.den;
}

/** `5.26%`: how the felt, the rack card and the rules dialog print an edge. */
export function pctLabel(r: Ratio, digits = 2): string {
  return `${percent(r).toFixed(digits)}%`;
}

/* ------------------------------------------------------------------ *
 * The wheel
 * ------------------------------------------------------------------ */

/** "The normal pace of the game is 60 spins-per-hour" — a dealing school's figure for a Strip table. */
export const SPINS_PER_HOUR = 60;

/** How many pockets: 37, 38 or 39. */
export function pocketCount(wheel: WheelKind): number {
  return wheelOf(wheel).size;
}

/** How many greens: 1, 2 or 3. */
export function greenCount(wheel: WheelKind): number {
  return wheelOf(wheel).zeros.length;
}

/** The chance of any one pocket: 1 in N. What the reader board's tally is held against. */
export function pocketChance(wheel: WheelKind): Ratio {
  return ratio(1, pocketCount(wheel));
}

/**
 * The edge on every bet no exception touches: the greens' share of the wheel,
 * (N − 36) / N. 1/37, 2/38 and 3/39 — 2.70%, 5.26% and 7.69%.
 */
export function standardEdge(wheel: WheelKind): Ratio {
  const n = pocketCount(wheel);
  return ratio(n - 36, n);
}

/* ------------------------------------------------------------------ *
 * The zero rules
 * ------------------------------------------------------------------ */

/**
 * What a green does to an even-money stake: takes it, takes half of it, or
 * holds it for a spin. The zero rule and the seat's en prison answer decide it
 * between them; no other bet is ever touched.
 */
export type GreenTreatment = 'LOSE' | 'HALF' | 'PRISON';

export function greenTreatment(zeroRule: ZeroRule, choice: PrisonChoice): GreenTreatment {
  switch (zeroRule) {
    case 'NONE':
      return 'LOSE';
    case 'SURRENDER':
    case 'LA_PARTAGE':
      return 'HALF';
    case 'EN_PRISON':
      return choice === 'HALF' ? 'HALF' : 'PRISON';
  }
}

/** Whether a table's zero rule reaches a bet of this kind at all. Only the six even-money boxes. */
export function zeroRuleReaches(kind: BetKind, zeroRule: ZeroRule): boolean {
  return zeroRule !== 'NONE' && isEvenMoney(kind);
}

/**
 * Everything that can happen to one unit on an even-money box, and what it
 * costs, for one wheel and one way of treating the greens.
 *
 * Every probability is of the whole life of the bet, the prison spin
 * included, so `win + lose + half + freed` is always one. Under PRISON the
 * figures are the French regulation's single imprisonment — a second zero
 * loses the stake — and they are the Wizard of Odds' table exactly: on the
 * single-zero wheel 18/37 win, 18/1369 freed and 685/1369 lost.
 */
export interface EvenMoneyFigures {
  treatment: GreenTreatment;
  /** Wins outright on the first spin: 18 in N. */
  win: Ratio;
  /** Loses the whole stake, on the first spin or in prison. */
  lose: Ratio;
  /** A green under HALF: half the stake back. */
  half: Ratio;
  /** Imprisoned, and then freed: the stake back without winnings. */
  freed: Ratio;
  /** Expected loss per unit of the *initial* bet. 19/1369 = 1.388% under en prison. */
  perBet: Ratio;
  /** Expected units wagered per initial unit: 1, or 1 + Z/N when an imprisoned stake rides again. */
  action: Ratio;
  /** Expected loss per unit actually *wagered*. 1/74 = 1.351% under en prison: la partage exactly. */
  perAction: Ratio;
}

export function evenMoneyFigures(wheel: WheelKind, zeroRule: ZeroRule, choice: PrisonChoice = 'PRISON'): EvenMoneyFigures {
  const n = pocketCount(wheel);
  const z = greenCount(wheel);
  const treatment = greenTreatment(zeroRule, choice);
  const win = ratio(18, n);
  switch (treatment) {
    case 'LOSE': {
      const edge = ratio(z, n);
      return { treatment, win, lose: ratio(n - 18, n), half: NOTHING, freed: NOTHING, perBet: edge, action: ratio(1, 1), perAction: edge };
    }
    case 'HALF': {
      // 18 win a unit, 18 lose one, and Z lose half: a loss of Z/2 in N.
      const edge = ratio(z, 2 * n);
      return { treatment, win, lose: ratio(18, n), half: ratio(z, n), freed: NOTHING, perBet: edge, action: ratio(1, 1), perAction: edge };
    }
    case 'PRISON': {
      // A green (Z in N) imprisons the stake; the next spin frees it on the
      // 18 pockets it covers and takes it on the other N − 18, a second green
      // among them.
      const freed = ratio(18 * z, n * n);
      const lose = ratio(n * n - 18 * n - 18 * z, n * n);
      const perBet = subRatio(lose, win);
      const action = ratio(n + z, n);
      return { treatment, win, lose, half: NOTHING, freed, perBet, action, perAction: divRatio(perBet, action) };
    }
  }
}

/**
 * Half back against prison, side by side, for a table dealing en prison.
 *
 * Per initial bet, half back is the better answer (1/74 against 19/1369) —
 * which is why the French regulation's own halving rule makes a player who
 * plays correctly face la partage. Per unit wagered the two are identical:
 * the prison stake's second spin is extra action at the same rate.
 */
export function enPrisonComparison(wheel: WheelKind = 'EUROPEAN'): {
  half: EvenMoneyFigures;
  prison: EvenMoneyFigures;
  /** The answer that loses less per initial bet. */
  better: PrisonChoice;
} {
  const half = evenMoneyFigures(wheel, 'EN_PRISON', 'HALF');
  const prison = evenMoneyFigures(wheel, 'EN_PRISON', 'PRISON');
  return { half, prison, better: compareRatio(half.perBet, prison.perBet) <= 0 ? 'HALF' : 'PRISON' };
}

/* ------------------------------------------------------------------ *
 * One bet
 * ------------------------------------------------------------------ */

/** The chance a bet wins outright on one spin: the pockets it covers, in N. */
export function winChance(spec: BetSpec, wheel: WheelKind): Ratio {
  return ratio(spec.pockets.length, pocketCount(wheel));
}

/**
 * The house edge on one bet: expected loss per unit staked — per unit of
 * initial bet on an even-money box under en prison. A bet covering n pockets
 * at p to 1 loses (N − n(p + 1)) in N.
 */
export function betEdge(spec: BetSpec, rules: TableRules, choice: PrisonChoice = 'PRISON'): Ratio {
  if (zeroRuleReaches(spec.kind, rules.zeroRule)) return evenMoneyFigures(rules.wheel, rules.zeroRule, choice).perBet;
  const n = pocketCount(rules.wheel);
  return ratio(n - spec.pockets.length * (spec.pays + 1), n);
}

/** The same, per unit actually wagered. Different from `betEdge` only for an even-money bet under en prison. */
export function betEdgePerAction(spec: BetSpec, rules: TableRules, choice: PrisonChoice = 'PRISON'): Ratio {
  if (zeroRuleReaches(spec.kind, rules.zeroRule)) return evenMoneyFigures(rules.wheel, rules.zeroRule, choice).perAction;
  return betEdge(spec, rules, choice);
}

/**
 * The exact expected loss of one stake of `amount` cents, over the whole of
 * its life, as a ratio in cents.
 *
 * This is what the settlement charges a seat as its expected loss, so it has
 * to be exact for the actual stake rather than for a unit: a half-back is
 * floored to the cent, and on a table whose wheel chip is an odd number of
 * cents that makes a green cost a fraction of a cent more than half. Under
 * PRISON the figure includes the imprisoned spin, and the prison stake is
 * charged nothing when it rides — see `resolve.ts`.
 */
export function stakeExpectedLoss(spec: BetSpec, amount: number, rules: TableRules, choice: PrisonChoice = 'PRISON'): Ratio {
  const n = pocketCount(rules.wheel);
  const covers = spec.pockets.length;
  if (!zeroRuleReaches(spec.kind, rules.zeroRule)) {
    return ratio(amount * (n - covers * (spec.pays + 1)), n);
  }
  const z = greenCount(rules.wheel);
  const losers = n - covers - z; // the other colour, the other half, and so on
  switch (greenTreatment(rules.zeroRule, choice)) {
    case 'LOSE':
      return ratio(amount * (losers + z - covers), n);
    case 'HALF': {
      const kept = amount - Math.floor(amount / 2);
      return ratio(amount * (losers - covers) + z * kept, n);
    }
    case 'PRISON':
      // The first spin in N, plus the green's share of the prison spin in N².
      return ratio(n * amount * (losers - covers) + z * amount * (n - covers), n * n);
  }
}

/**
 * The expected loss of a stake already in prison, over the one spin that
 * decides it: freed on the pockets its bet covers, lost on every other.
 * (N − 18) / N of it on an even-money box — 19/37.
 */
export function prisonStakeExpectedLoss(spec: BetSpec, amount: number, wheel: WheelKind): Ratio {
  const n = pocketCount(wheel);
  return ratio(amount * (n - spec.pockets.length), n);
}

/* ------------------------------------------------------------------ *
 * A layout
 * ------------------------------------------------------------------ */

export interface LayoutCost {
  /** Cents on the layout. */
  staked: number;
  /** Expected loss per spin, in cents. */
  expectedLoss: Ratio;
  /** Expected loss per unit staked; null for an empty layout. */
  edge: Ratio | null;
}

/**
 * What a pattern of chips costs, per spin. Bets the table does not book are
 * left out rather than priced, because there is nothing to price.
 */
export function layoutExpectedLoss(placements: readonly Placement[], rules: TableRules, choice: PrisonChoice = 'PRISON'): LayoutCost {
  const layout = layoutFor(rules.wheel, rules.topLine);
  let staked = 0;
  let expectedLoss = NOTHING;
  for (const p of placements) {
    const spec = layout.byId.get(p.bet);
    if (!spec || !Number.isInteger(p.amount) || p.amount <= 0) continue;
    staked += p.amount;
    expectedLoss = addRatio(expectedLoss, stakeExpectedLoss(spec, p.amount, rules, choice));
  }
  return { staked, expectedLoss, edge: staked > 0 ? divRatio(expectedLoss, ratio(staked, 1)) : null };
}

/** The same pattern, bet every spin for an hour: expected loss in cents per hour. */
export function costPerHour(
  placements: readonly Placement[],
  rules: TableRules,
  choice: PrisonChoice = 'PRISON',
  spinsPerHour = SPINS_PER_HOUR,
): Ratio {
  return scaleRatio(layoutExpectedLoss(placements, rules, choice).expectedLoss, spinsPerHour);
}

/* ------------------------------------------------------------------ *
 * A table
 * ------------------------------------------------------------------ */

/** Paytable order: inside from one number to six, then the outside boxes. */
export const KIND_ORDER: readonly BetKind[] = [
  'STRAIGHT',
  'SPLIT',
  'STREET',
  'TRIO',
  'CORNER',
  'FIRST_FOUR',
  'FIVE',
  'TOP_LINE',
  'SIX_LINE',
  'COLUMN',
  'DOZEN',
  'RED',
  'BLACK',
  'ODD',
  'EVEN',
  'LOW',
  'HIGH',
  'GREEN',
];

/** What a paytable calls each kind. */
export const KIND_LABEL: Readonly<Record<BetKind, string>> = {
  STRAIGHT: 'Straight up',
  SPLIT: 'Split',
  STREET: 'Street',
  TRIO: 'Trio',
  CORNER: 'Corner',
  FIRST_FOUR: 'First four',
  FIVE: 'Five number',
  TOP_LINE: 'Top line',
  SIX_LINE: 'Six line',
  COLUMN: 'Column',
  DOZEN: 'Dozen',
  RED: 'Red',
  BLACK: 'Black',
  ODD: 'Odd',
  EVEN: 'Even',
  LOW: '1 to 18',
  HIGH: '19 to 36',
  GREEN: 'Green',
};

/** One line of the table's paytable. */
export interface KindFigures {
  kind: BetKind;
  label: string;
  /** "X to 1". */
  pays: number;
  /** Pockets each bet of this kind covers. */
  covers: number;
  /** How many bets of this kind the layout books. */
  count: number;
  /** The chance one of them wins outright. */
  chance: Ratio;
  /** Per unit staked (per initial bet under en prison). */
  edge: Ratio;
  /** Per unit wagered. */
  perAction: Ratio;
}

/** The whole paytable of a table, one line per kind it books, priced under its rules. */
export function kindFigures(rules: TableRules, choice: PrisonChoice = 'PRISON'): KindFigures[] {
  const layout = layoutFor(rules.wheel, rules.topLine);
  const out: KindFigures[] = [];
  for (const kind of KIND_ORDER) {
    const bets = layout.bets.filter((b) => b.kind === kind);
    if (bets.length === 0) continue;
    const spec = bets[0];
    out.push({
      kind,
      label: KIND_LABEL[kind],
      pays: spec.pays,
      covers: spec.pockets.length,
      count: bets.length,
      chance: winChance(spec, rules.wheel),
      edge: betEdge(spec, rules, choice),
      perAction: betEdgePerAction(spec, rules, choice),
    });
  }
  return out;
}

export interface Headline {
  /** The wheel's own edge: every bet no exception touches. */
  standard: Ratio;
  /** The cheapest bets on the table, and what they cost per unit. */
  best: { edge: Ratio; kinds: BetKind[] };
  /** The dearest. The same as `best` on a table where every bet costs the same. */
  worst: { edge: Ratio; kinds: BetKind[] };
}

/**
 * The two numbers a player should know before sitting down: the best bet on
 * the table and the worst. On the double-zero table that is everything at
 * 5.26% and the five-number line at 7.89%; on the salon's single-zero table
 * it is the even-money boxes at 1.35% and everything else at 2.70%.
 */
export function tableHeadline(rules: TableRules, choice: PrisonChoice = 'PRISON'): Headline {
  const kinds = kindFigures(rules, choice);
  let best = kinds[0].edge;
  let worst = kinds[0].edge;
  for (const k of kinds) {
    if (compareRatio(k.edge, best) < 0) best = k.edge;
    if (compareRatio(k.edge, worst) > 0) worst = k.edge;
  }
  const at = (edge: Ratio) => kinds.filter((k) => compareRatio(k.edge, edge) === 0).map((k) => k.kind);
  return { standard: standardEdge(rules.wheel), best: { edge: best, kinds: at(best) }, worst: { edge: worst, kinds: at(worst) } };
}

/* ------------------------------------------------------------------ *
 * Call bets
 * ------------------------------------------------------------------ */

export interface CallFigures {
  name: string;
  /** Chips the call takes. */
  units: number;
  /** Every pocket it covers, in wheel order. */
  pockets: Pocket[];
  /**
   * What the whole call returns, in chips and stake included, when each
   * covered pocket comes up: Voisins returns 24 on 0, 2 and 3 and 18 on its
   * other fourteen numbers. Every other pocket returns nothing.
   */
  returns: Array<{ pocket: Pocket; units: number }>;
  /** Per chip. Always the wheel's own edge: a call bet is only a bundle of ordinary bets. */
  edge: Ratio;
}

/**
 * A call bet, priced. Throws for a call the table cannot take, as
 * `expandCall` does; ask `callAvailable` first.
 */
export function callFigures(wheel: WheelKind, call: CallBet): CallFigures {
  if (!callAvailable(wheel, call)) throw new Error(`${callName(call)} is not booked on this table`);
  const layout = layoutFor(wheel);
  const placements = expandCall(wheel, call, 1);
  const units = callUnits(wheel, call);
  const pockets = callPockets(wheel, call);
  const returns = pockets.map((pocket) => {
    let back = 0;
    for (const p of placements) {
      const spec = layout.byId.get(p.bet)!;
      if (spec.pockets.includes(pocket)) back += p.amount * (spec.pays + 1);
    }
    return { pocket, units: back };
  });
  const n = pocketCount(wheel);
  const total = returns.reduce((sum, r) => sum + r.units, 0);
  return { name: callName(call), units, pockets, returns, edge: ratio(n * units - total, n * units) };
}
