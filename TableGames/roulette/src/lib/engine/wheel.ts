/**
 * The three wheels: their pockets, in order, and what colour each one is.
 *
 * The orders are quoted from regulator text rather than typed from memory —
 * N.J.A.C. 13:69E-1.7(b), "the numbers shall be arranged clockwise around the
 * wheel in the following order", and Pennsylvania's 58 Pa. Code §617a.1 gives
 * the same two lists. The triple-zero wheel is the single-zero order with 000
 * and 00 inserted clockwise after the 0, so the logo pocket sits *between* the
 * two other greens; a Singapore regulator's rule sheet for the game confirms
 * it through its neighbour-bet examples.
 *
 * Everything here is clockwise, seen from above. The physics and the 3D wheel
 * both read `order` and nothing else, so the wheel you watch and the wheel the
 * engine pays on cannot disagree about which number sits where.
 */

import { DOUBLE_ZERO, TRIPLE_ZERO, ZERO, type Pocket, type PocketColour, type WheelKind } from './types';

export interface Wheel {
  kind: WheelKind;
  /** Pockets in clockwise order, starting from 0. */
  order: readonly Pocket[];
  /** The green pockets, in the order the layout prints them: 0, 00, 000. */
  zeros: readonly Pocket[];
  /** Every pocket the wheel has, ascending: 0..36 then 00 then 000. */
  pockets: readonly Pocket[];
  /** How many pockets: 37, 38 or 39. */
  size: number;
}

const SINGLE_ORDER: readonly Pocket[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7,
  28, 12, 35, 3, 26,
];

const DOUBLE_ORDER: readonly Pocket[] = [
  0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, DOUBLE_ZERO, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6,
  21, 33, 16, 4, 23, 35, 14, 2,
];

const TRIPLE_ORDER: readonly Pocket[] = [0, TRIPLE_ZERO, DOUBLE_ZERO, ...SINGLE_ORDER.slice(1)];

function build(kind: WheelKind, order: readonly Pocket[], zeros: readonly Pocket[]): Wheel {
  return {
    kind,
    order,
    zeros,
    pockets: [...order].sort((a, b) => a - b),
    size: order.length,
  };
}

export const WHEELS: Readonly<Record<WheelKind, Wheel>> = {
  AMERICAN: build('AMERICAN', DOUBLE_ORDER, [ZERO, DOUBLE_ZERO]),
  EUROPEAN: build('EUROPEAN', SINGLE_ORDER, [ZERO]),
  TRIPLE: build('TRIPLE', TRIPLE_ORDER, [ZERO, DOUBLE_ZERO, TRIPLE_ZERO]),
};

export function wheelOf(kind: WheelKind): Wheel {
  return WHEELS[kind];
}

/* ------------------------------------------------------------------ *
 * Colours and properties
 * ------------------------------------------------------------------ */

/**
 * The red numbers. The rule of thumb — odd numbers are red from 1 to 10 and
 * from 19 to 28, even numbers from 11 to 18 and from 29 to 36 — is what makes
 * 10, 11, 28 and 29 all black, and is where a hand-typed list goes wrong.
 */
export const RED_NUMBERS: ReadonlySet<Pocket> = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function isZero(p: Pocket): boolean {
  return p === ZERO || p === DOUBLE_ZERO || p === TRIPLE_ZERO;
}

export function colourOf(p: Pocket): PocketColour {
  if (isZero(p)) return 'GREEN';
  return RED_NUMBERS.has(p) ? 'RED' : 'BLACK';
}

/** '0', '00', '000', or the number. The only place a pocket becomes text. */
export function pocketLabel(p: Pocket): string {
  if (p === DOUBLE_ZERO) return '00';
  if (p === TRIPLE_ZERO) return '000';
  return String(p);
}

/** The inverse of `pocketLabel`; null for anything that is not a pocket. */
export function parsePocket(label: string): Pocket | null {
  if (label === '00') return DOUBLE_ZERO;
  if (label === '000') return TRIPLE_ZERO;
  if (!/^\d{1,2}$/.test(label)) return null;
  const n = Number(label);
  return n >= 0 && n <= 36 ? n : null;
}

/**
 * The order bet ids and pocket lists are written in: the zeros first, as the
 * layout prints them (0, 00, 000), then the numbers ascending.
 */
export function pocketSortKey(p: Pocket): number {
  if (p === ZERO) return -3;
  if (p === DOUBLE_ZERO) return -2;
  if (p === TRIPLE_ZERO) return -1;
  return p;
}

export function sortPockets(pockets: Iterable<Pocket>): Pocket[] {
  return [...pockets].sort((a, b) => pocketSortKey(a) - pocketSortKey(b));
}

/** "17, black" — what the dealer calls, and what a screen reader hears. */
export function pocketCall(p: Pocket): string {
  const colour = colourOf(p);
  return `${pocketLabel(p)}, ${colour === 'GREEN' ? 'green' : colour === 'RED' ? 'red' : 'black'}`;
}

/* ------------------------------------------------------------------ *
 * Positions on the wheel
 * ------------------------------------------------------------------ */

/** The pocket's index in the wheel's clockwise order. */
export function wheelIndex(wheel: Wheel, p: Pocket): number {
  const i = wheel.order.indexOf(p);
  if (i < 0) throw new Error(`Pocket ${pocketLabel(p)} is not on the ${wheel.kind.toLowerCase()} wheel`);
  return i;
}

/**
 * A pocket and `each` of its neighbours on either side, in wheel order
 * (anticlockwise-most first). "17 and the neighbours" on a single-zero wheel
 * is `neighbours(wheel, 17, 2)` → 2, 25, 17, 34, 6.
 */
export function neighbours(wheel: Wheel, p: Pocket, each: number): Pocket[] {
  const i = wheelIndex(wheel, p);
  const n = wheel.size;
  const out: Pocket[] = [];
  for (let k = -each; k <= each; k++) out.push(wheel.order[(((i + k) % n) + n) % n]);
  return out;
}
