/**
 * The settlement, as a dealer paces it.
 *
 * Once the ball rests, a roulette dealer works in a fixed order (N.J.A.C.
 * 13:69F-5.3, and every dealing school's cycle): call the number, put the
 * dolly on it, take the losers off — outside first, then inside — pay the
 * outside winners, pay the inside winners with the straight-ups last, then
 * lift the dolly and open the layout. The store's timers, the felt's effects
 * and the mixer's voices all read their moments from here, so the chip that
 * leaves the felt, the sound of it leaving and the engine settling it cannot
 * drift into three separate events.
 *
 * Every beat is measured in milliseconds **from the moment the ball comes to
 * rest**; the flight before that belongs to the physics, whose animation
 * carries its own times (the release, "no more bets", the drop, the rest).
 *
 * The beats are scaled by the dealing speed. The staggers inside a beat are
 * not: at FAST the whole settlement lasts about a second, and a stagger scaled
 * down with it would put every stack on the same frame, which is the one thing
 * a stagger exists to prevent. Three-card-poker reached the same rule for its
 * seats and wrote down why.
 */

export type Speed = 'RELAXED' | 'NORMAL' | 'FAST';

export const SPEED_SCALE: Readonly<Record<Speed, number>> = { RELAXED: 1.5, NORMAL: 1, FAST: 0.35 };

/** Every beat of a settlement, in ms after the ball rests. */
export interface Beats {
  /** The result plate sweeps in over the close-up and the call is announced. */
  result: number;
  /** The close-up starts to release. Equal to `dolly` when there is no close-up. */
  closeUpOut: number;
  /** The dolly drops onto the winning number; the cell lights; the marquee takes the number. */
  dolly: number;
  /** A straight-up hit's burst, a beat after the dolly lands. */
  burst: number;
  /** Losing outside boxes are cleared first, as a dealer works from the foot of the layout. */
  sweepOutside: number;
  /** Then the losing inside stacks leave the grid, staggered by `sweepStagger`. */
  sweepInside: number;
  /** Winning outside boxes flash and are paid, far to near, staggered by `payOutsideStagger`. */
  payOutside: number;
  /** Winning inside stacks glow and are paid, staggered by `payInsideStagger`. */
  payInside: number;
  /** The seats' nets appear on their plates. */
  seatNets: number;
  /** The dolly lifts and the layout opens: the engine's `nextRound`. */
  clear: number;
}

/** At NORMAL, with the wheel in close-up when the ball drops. */
const WITH_CLOSE_UP: Beats = {
  result: 350,
  closeUpOut: 900,
  dolly: 1500,
  burst: 1600,
  sweepOutside: 1950,
  sweepInside: 2200,
  payOutside: 2550,
  payInside: 2950,
  seatNets: 3100,
  clear: 5100,
};

/**
 * Without the close-up the result has nowhere to be shown but the layout, so
 * the dolly comes down sooner — a dealer does not wait for a camera.
 */
const AT_THE_TABLE: Beats = {
  result: 250,
  closeUpOut: 400,
  dolly: 400,
  burst: 500,
  sweepOutside: 850,
  sweepInside: 1100,
  payOutside: 1450,
  payInside: 1850,
  seatNets: 2000,
  clear: 4000,
};

/** The settlement's beats for this speed, with or without the close-up. */
export function settlementBeats(speed: Speed, closeUp: boolean): Beats {
  const base = closeUp ? WITH_CLOSE_UP : AT_THE_TABLE;
  const k = SPEED_SCALE[speed];
  const out = {} as Beats;
  for (const key of Object.keys(base) as Array<keyof Beats>) out[key] = Math.round(base[key] * k);
  return out;
}

/**
 * Losing inside stacks go column by column from the foot of the layout toward
 * the wheel, the way a dealer's hand clears it: `column` is the street index,
 * 0 (1-2-3, nearest the wheel) to 11; the zeros count as column -1.
 */
export function sweepStagger(column: number): number {
  return (11 - column) * 12;
}

/** Outside winners are paid far to near: `index` 0 is the box furthest from the wheel. */
export function payOutsideStagger(index: number): number {
  return index * 60;
}

/** Inside winners are paid column by column from the foot, straight-ups last within a column. */
export function payInsideStagger(column: number, straightUp: boolean): number {
  return (11 - column) * 40 + (straightUp ? 20 : 0);
}

/** How long a ball that is not animated (FAST, or reduced motion) takes to "land". */
export function unanimatedFlight(speed: Speed): number {
  return Math.round(700 * SPEED_SCALE[speed]);
}
