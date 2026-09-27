/**
 * The bet catalogue: every wager each layout books, what it covers, and what
 * it pays.
 *
 * A roulette layout is a finite list of places a chip can go, and this module
 * writes that list out in full for each wheel — every straight, split, street,
 * trio, corner, six line and outside box — so nothing downstream ever decides
 * for itself whether "0-2-3" is a bet. The engine pays from it, the felt draws
 * its hit zones from it, the analysis prices it, and a bet that is not in the
 * catalogue cannot be placed.
 *
 * The zero bets are the part a purist checks, and they are settled against
 * regulator text rather than memory (N.J.A.C. 13:69F-5.1 for the double-zero
 * layout; the Sands Roulette rule sheet approved by Singapore's GRA for the
 * triple-zero one):
 *
 *   - Double zero: 0 sits against the 1 and the "1st 12" box, 00 against the
 *     3, and the line between them meets the middle of the 2. So the splits
 *     are 0-00, 0-1, 0-2, 00-2 and 00-3; the trios 0-1-2, 0-00-2 and 00-2-3;
 *     and 0-00-1-2-3 at 6 to 1 is the only bet above a trio. There is no
 *     first four and no 0-2-3 trio.
 *   - Single zero: the 0 spans all three rows, so 0-1, 0-2 and 0-3 are
 *     splits, 0-1-2 and 0-2-3 are trios, and 0-1-2-3 is the first four at
 *     8 to 1. There is no five-number bet.
 *   - Triple zero: 0 and 00 exactly as on the double-zero layout, and the
 *     logo box beyond them touching only those two — so 000-0 and 000-00 are
 *     splits and 0-00-000 is a trio. The top line is the rule sheets' one
 *     disagreement; see `TopLine` in types.ts.
 *
 * Every other number is on the same grid on every layout: twelve streets of
 * three, 1-2-3 nearest the wheel, with the 1 on the row beside the dozens.
 */

import {
  DOUBLE_ZERO,
  EVEN_MONEY_KINDS,
  TRIPLE_ZERO,
  ZERO,
  type BetId,
  type BetKind,
  type BetSpec,
  type CallBet,
  type Placement,
  type Pocket,
  type TopLine,
  type WheelKind,
} from './types';
import { neighbours, pocketLabel, RED_NUMBERS, sortPockets, wheelOf } from './wheel';

/* ------------------------------------------------------------------ *
 * What each kind pays
 * ------------------------------------------------------------------ */

/**
 * "X to 1" for every kind. These are the regulatory *minimum* payouts
 * (N.J.A.C. 13:69F-5.2), and no Strip table pays more; the house edge on every
 * one of them comes from the zeros alone.
 */
export const PAYS: Readonly<Record<BetKind, number>> = {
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

const INSIDE_KINDS: ReadonlySet<BetKind> = new Set<BetKind>([
  'STRAIGHT',
  'SPLIT',
  'STREET',
  'TRIO',
  'CORNER',
  'FIRST_FOUR',
  'FIVE',
  'TOP_LINE',
  'SIX_LINE',
]);

export function isInside(kind: BetKind): boolean {
  return INSIDE_KINDS.has(kind);
}

export function isEvenMoney(kind: BetKind): boolean {
  return EVEN_MONEY_KINDS.includes(kind);
}

/** The winnings on a winning stake: stake × X. Every payout here is a whole ratio. */
export function winningsOn(spec: BetSpec, stake: number): number {
  return stake * spec.pays;
}

/* ------------------------------------------------------------------ *
 * Ids and names
 * ------------------------------------------------------------------ */

const ID_PREFIX: Readonly<Record<BetKind, string>> = {
  STRAIGHT: 'straight',
  SPLIT: 'split',
  STREET: 'street',
  TRIO: 'trio',
  CORNER: 'corner',
  FIRST_FOUR: 'first-four',
  FIVE: 'five',
  TOP_LINE: 'top-line',
  SIX_LINE: 'six-line',
  COLUMN: 'column',
  DOZEN: 'dozen',
  RED: 'red',
  BLACK: 'black',
  ODD: 'odd',
  EVEN: 'even',
  LOW: 'low',
  HIGH: 'high',
  GREEN: 'green',
};

/** The id of an inside bet on these pockets. Order does not matter; the id sorts them. */
export function insideBetId(kind: BetKind, pockets: Iterable<Pocket>): BetId {
  return `${ID_PREFIX[kind]}:${sortPockets(pockets).map(pocketLabel).join('-')}`;
}

const ORDINAL = ['1st', '2nd', '3rd'];

/* ------------------------------------------------------------------ *
 * The grid
 * ------------------------------------------------------------------ */

/**
 * Where a number from 1 to 36 sits on the layout.
 *
 * `street` runs 0..11 away from the wheel (1-2-3 is street 0, 34-35-36 street
 * 11). `row` runs 0..2 across the table: row 0 carries 1, 4, 7 … 34 — the
 * first column, beside the dozens — and row 2 carries 3, 6 … 36. The felt
 * turns these into coordinates; the engine never needs them.
 */
export function gridOf(n: number): { street: number; row: number } {
  if (!Number.isInteger(n) || n < 1 || n > 36) throw new Error(`${n} is not on the grid`);
  return { street: Math.floor((n - 1) / 3), row: (n - 1) % 3 };
}

/** The number at a grid position. */
export function numberAt(street: number, row: number): number {
  return street * 3 + row + 1;
}

/* ------------------------------------------------------------------ *
 * The catalogue
 * ------------------------------------------------------------------ */

export interface Layout {
  wheel: WheelKind;
  topLine: TopLine;
  /** Every bet the layout books, inside first, in a stable order. */
  bets: readonly BetSpec[];
  byId: ReadonlyMap<BetId, BetSpec>;
}

function inside(kind: BetKind, pockets: Pocket[], name?: string): BetSpec {
  const sorted = sortPockets(pockets);
  const labels = sorted.map(pocketLabel);
  const fallback: Record<string, string> = {
    STRAIGHT: `Straight up ${labels[0]}`,
    SPLIT: `Split ${labels.join('-')}`,
    STREET: `Street ${labels[0]}-${labels[labels.length - 1]}`,
    TRIO: `Trio ${labels.join('-')}`,
    CORNER: `Corner ${labels.join('-')}`,
    SIX_LINE: `Six line ${labels[0]}-${labels[labels.length - 1]}`,
  };
  return {
    id: insideBetId(kind, sorted),
    kind,
    pockets: sorted,
    pays: PAYS[kind],
    inside: true,
    name: name ?? fallback[kind] ?? kind,
  };
}

function outside(kind: BetKind, id: BetId, pockets: Pocket[], name: string): BetSpec {
  return { id, kind, pockets: sortPockets(pockets), pays: PAYS[kind], inside: false, name };
}

const ONE_TO_36 = Array.from({ length: 36 }, (_, i) => i + 1);

/** Every bet on the 1-36 grid, which every layout shares. */
function gridBets(): BetSpec[] {
  const out: BetSpec[] = [];
  for (const n of ONE_TO_36) out.push(inside('STRAIGHT', [n]));
  // Splits: along a row (n, n+3) and across a street (n, n+1).
  for (const n of ONE_TO_36) {
    const { street, row } = gridOf(n);
    if (row < 2) out.push(inside('SPLIT', [n, n + 1]));
    if (street < 11) out.push(inside('SPLIT', [n, n + 3]));
  }
  for (let s = 0; s < 12; s++) out.push(inside('STREET', [numberAt(s, 0), numberAt(s, 1), numberAt(s, 2)]));
  for (let s = 0; s < 11; s++) {
    for (let r = 0; r < 2; r++) {
      const n = numberAt(s, r);
      out.push(inside('CORNER', [n, n + 1, n + 3, n + 4]));
    }
  }
  for (let s = 0; s < 11; s++) {
    const first = numberAt(s, 0);
    out.push(inside('SIX_LINE', [first, first + 1, first + 2, first + 3, first + 4, first + 5]));
  }
  return out;
}

/** The bets that involve a green, by layout. */
function zeroBets(wheel: WheelKind, topLine: TopLine): BetSpec[] {
  const Z = ZERO;
  const ZZ = DOUBLE_ZERO;
  const ZZZ = TRIPLE_ZERO;
  if (wheel === 'EUROPEAN') {
    return [
      inside('STRAIGHT', [Z]),
      inside('SPLIT', [Z, 1]),
      inside('SPLIT', [Z, 2]),
      inside('SPLIT', [Z, 3]),
      inside('TRIO', [Z, 1, 2]),
      inside('TRIO', [Z, 2, 3]),
      inside('FIRST_FOUR', [Z, 1, 2, 3], 'First four'),
    ];
  }
  const doubleZero = [
    inside('STRAIGHT', [Z]),
    inside('STRAIGHT', [ZZ]),
    inside('SPLIT', [Z, ZZ]),
    inside('SPLIT', [Z, 1]),
    inside('SPLIT', [Z, 2]),
    inside('SPLIT', [ZZ, 2]),
    inside('SPLIT', [ZZ, 3]),
    inside('TRIO', [Z, 1, 2]),
    inside('TRIO', [Z, ZZ, 2]),
    inside('TRIO', [ZZ, 2, 3]),
  ];
  if (wheel === 'AMERICAN') return [...doubleZero, inside('FIVE', [Z, ZZ, 1, 2, 3], 'Five number')];
  return [
    ...doubleZero,
    inside('STRAIGHT', [ZZZ]),
    inside('SPLIT', [Z, ZZZ]),
    inside('SPLIT', [ZZ, ZZZ]),
    inside('TRIO', [Z, ZZ, ZZZ]),
    topLine === 'SANDS'
      ? inside('TOP_LINE', [Z, ZZ, ZZZ, 1, 2, 3], 'Top line')
      : inside('FIVE', [Z, ZZ, 1, 2, 3], 'Five number'),
  ];
}

function outsideBets(wheel: WheelKind): BetSpec[] {
  const out: BetSpec[] = [];
  for (let c = 1; c <= 3; c++) {
    out.push(outside('COLUMN', `column:${c}`, ONE_TO_36.filter((n) => gridOf(n).row === c - 1), `${ORDINAL[c - 1]} column`));
  }
  for (let d = 1; d <= 3; d++) {
    out.push(outside('DOZEN', `dozen:${d}`, ONE_TO_36.slice((d - 1) * 12, d * 12), `${ORDINAL[d - 1]} 12`));
  }
  out.push(outside('LOW', 'low', ONE_TO_36.slice(0, 18), '1 to 18'));
  out.push(outside('EVEN', 'even', ONE_TO_36.filter((n) => n % 2 === 0), 'Even'));
  out.push(outside('RED', 'red', ONE_TO_36.filter((n) => RED_NUMBERS.has(n)), 'Red'));
  out.push(outside('BLACK', 'black', ONE_TO_36.filter((n) => !RED_NUMBERS.has(n)), 'Black'));
  out.push(outside('ODD', 'odd', ONE_TO_36.filter((n) => n % 2 === 1), 'Odd'));
  out.push(outside('HIGH', 'high', ONE_TO_36.slice(18), '19 to 36'));
  if (wheel === 'TRIPLE') out.push(outside('GREEN', 'green', [ZERO, DOUBLE_ZERO, TRIPLE_ZERO], 'Green'));
  return out;
}

const cache = new Map<string, Layout>();

/**
 * The full catalogue for a wheel. Memoised: the same layout object comes back
 * for the same wheel and top line, so it is safe to call from a render.
 */
export function layoutFor(wheel: WheelKind, topLine: TopLine = 'SANDS'): Layout {
  const key = `${wheel}:${wheel === 'TRIPLE' ? topLine : '-'}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const bets = [...zeroBets(wheel, topLine), ...gridBets(), ...outsideBets(wheel)];
  const layout: Layout = { wheel, topLine, bets, byId: new Map(bets.map((b) => [b.id, b])) };
  cache.set(key, layout);
  return layout;
}

export function betById(layout: Layout, id: BetId): BetSpec | undefined {
  return layout.byId.get(id);
}

/** Every bet on the layout that the pocket wins. */
export function winningBets(layout: Layout, pocket: Pocket): BetSpec[] {
  return layout.bets.filter((b) => b.pockets.includes(pocket));
}

/* ------------------------------------------------------------------ *
 * Call bets
 * ------------------------------------------------------------------ */

type Chip = { kind: BetKind; pockets: Pocket[]; units: number };

/**
 * The French announced bets, chip by chip, from the regulator-approved
 * racetrack rule sheet (GRA Singapore, Roulette With Racetrack, App. D-G) and
 * cross-checked against the Bavarian state casinos' card.
 *
 * Voisins is nine chips — two on the 0-2-3 trio and two on the 25-26-28-29
 * corner — Tiers six, Orphelins five (17 is covered twice, by two splits),
 * and Jeu Zéro four. They are defined on the single-zero wheel only: the
 * sectors they name are arcs of that wheel.
 */
const FRENCH: Readonly<Record<'VOISINS' | 'TIERS' | 'ORPHELINS' | 'JEU_ZERO', readonly Chip[]>> = {
  VOISINS: [
    { kind: 'TRIO', pockets: [0, 2, 3], units: 2 },
    { kind: 'SPLIT', pockets: [4, 7], units: 1 },
    { kind: 'SPLIT', pockets: [12, 15], units: 1 },
    { kind: 'SPLIT', pockets: [18, 21], units: 1 },
    { kind: 'SPLIT', pockets: [19, 22], units: 1 },
    { kind: 'CORNER', pockets: [25, 26, 28, 29], units: 2 },
    { kind: 'SPLIT', pockets: [32, 35], units: 1 },
  ],
  TIERS: [
    { kind: 'SPLIT', pockets: [5, 8], units: 1 },
    { kind: 'SPLIT', pockets: [10, 11], units: 1 },
    { kind: 'SPLIT', pockets: [13, 16], units: 1 },
    { kind: 'SPLIT', pockets: [23, 24], units: 1 },
    { kind: 'SPLIT', pockets: [27, 30], units: 1 },
    { kind: 'SPLIT', pockets: [33, 36], units: 1 },
  ],
  ORPHELINS: [
    { kind: 'STRAIGHT', pockets: [1], units: 1 },
    { kind: 'SPLIT', pockets: [6, 9], units: 1 },
    { kind: 'SPLIT', pockets: [14, 17], units: 1 },
    { kind: 'SPLIT', pockets: [17, 20], units: 1 },
    { kind: 'SPLIT', pockets: [31, 34], units: 1 },
  ],
  JEU_ZERO: [
    { kind: 'SPLIT', pockets: [0, 3], units: 1 },
    { kind: 'SPLIT', pockets: [12, 15], units: 1 },
    { kind: 'STRAIGHT', pockets: [26], units: 1 },
    { kind: 'SPLIT', pockets: [32, 35], units: 1 },
  ],
};

/** The most neighbours either side a table takes: four, as the Bavarian card allows. */
export const MAX_NEIGHBOURS = 4;

/** Whether the table can take this call at all. */
export function callAvailable(wheel: WheelKind, call: CallBet): boolean {
  switch (call.kind) {
    case 'VOISINS':
    case 'TIERS':
    case 'ORPHELINS':
    case 'JEU_ZERO':
      return wheel === 'EUROPEAN';
    case 'NEIGHBOURS':
      return (
        Number.isInteger(call.each) &&
        call.each >= 1 &&
        call.each <= MAX_NEIGHBOURS &&
        wheelOf(wheel).order.includes(call.pocket)
      );
    case 'FINALE':
      return Number.isInteger(call.digit) && call.digit >= 0 && call.digit <= 9;
  }
}

function callChips(wheel: WheelKind, call: CallBet): Chip[] {
  switch (call.kind) {
    case 'VOISINS':
    case 'TIERS':
    case 'ORPHELINS':
    case 'JEU_ZERO':
      return FRENCH[call.kind].map((c) => ({ ...c, pockets: [...c.pockets] }));
    case 'NEIGHBOURS':
      return neighbours(wheelOf(wheel), call.pocket, call.each).map((p) => ({ kind: 'STRAIGHT', pockets: [p], units: 1 }));
    case 'FINALE': {
      const numbers = ONE_TO_36.filter((n) => n % 10 === call.digit);
      if (call.digit === 0) numbers.unshift(ZERO);
      return numbers.map((p) => ({ kind: 'STRAIGHT', pockets: [p], units: 1 }));
    }
  }
}

/**
 * A call bet as the placements a croupier would make, with `unit` cents per
 * chip. Chips that land on the same bet are merged — Voisins' two trio chips
 * are one placement of two units. Throws if the table cannot take the call;
 * ask `callAvailable` first.
 */
export function expandCall(wheel: WheelKind, call: CallBet, unit: number): Placement[] {
  if (!callAvailable(wheel, call)) throw new Error(`${callName(call)} is not booked on this table`);
  const byBet = new Map<BetId, number>();
  for (const chip of callChips(wheel, call)) {
    const id = insideBetId(chip.kind, chip.pockets);
    byBet.set(id, (byBet.get(id) ?? 0) + chip.units * unit);
  }
  return [...byBet].map(([bet, amount]) => ({ bet, amount }));
}

/** How many chips the call takes: nine for Voisins, five for 17 and two neighbours. */
export function callUnits(wheel: WheelKind, call: CallBet): number {
  return callChips(wheel, call).reduce((n, c) => n + c.units, 0);
}

/** Every pocket the call covers, in wheel order where that is meaningful. */
export function callPockets(wheel: WheelKind, call: CallBet): Pocket[] {
  const seen = new Set<Pocket>();
  for (const chip of callChips(wheel, call)) for (const p of chip.pockets) seen.add(p);
  const order = wheelOf(wheel).order;
  return [...seen].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

export function callName(call: CallBet): string {
  switch (call.kind) {
    case 'VOISINS':
      return 'Voisins du zéro';
    case 'TIERS':
      return 'Tiers du cylindre';
    case 'ORPHELINS':
      return 'Orphelins';
    case 'JEU_ZERO':
      return 'Jeu zéro';
    case 'NEIGHBOURS':
      return `${pocketLabel(call.pocket)} and ${call.each} neighbour${call.each === 1 ? '' : 's'}`;
    case 'FINALE':
      return `Finale ${call.digit}`;
  }
}
