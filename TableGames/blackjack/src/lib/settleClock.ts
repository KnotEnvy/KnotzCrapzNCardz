/**
 * When a round settles, and from where.
 *
 * The dealer taking a losing bet is three things at once: the chips leave the
 * circle, a chip crosses the felt, and the mixer plays the sweep. Two of those
 * are drawn by the table and one is scheduled by the store, so the beat they
 * share lives in neither. If each had its own number the felt would show a
 * chip vanish and then, separately, make a noise about it.
 *
 * Plain arithmetic on a seat's position. No React, no store, no audio graph.
 */

/** Between one seat being settled and the next, so three seats are three events. */
const SEAT_STEP_MS = 90;

/** Between a circle lighting up and the dealer's hand reaching its chips. */
const SWEEP_LEAD_MS = 80;

/**
 * When the dealer settles a seat, counted from the moment the round is paid.
 *
 * Not scaled by the dealing speed. This staggers three seats apart from each
 * other rather than pacing the round, and at fast the whole settlement is
 * under a second: a stagger scaled down with it would put every seat on the
 * same frame, which is the one thing it exists to prevent.
 */
export function seatSettleDelay(index: number): number {
  return index * SEAT_STEP_MS;
}

/** When chips move at a seat: a loser raked away, or a winner paid. */
export function seatSweepDelay(index: number): number {
  return seatSettleDelay(index) + SWEEP_LEAD_MS;
}

/** The dealer stands in the middle of the table. */
export const DEALER_PAN = 0;

/** Where each seat is heard from, left to right as they are drawn. */
const SEAT_PANS: readonly number[] = [-0.55, 0, 0.55];

/** A seat's place in the stereo field, in [-1, 1]. An unknown seat is centred. */
export function seatPan(index: number): number {
  return SEAT_PANS[index] ?? DEALER_PAN;
}

/**
 * Where each card of the opening deal is heard from, in dealing order.
 *
 * One to each seat in the round, one to the dealer, then the same again. A
 * dealer who takes no hole card stops one short, which is audible at the table
 * and so is audible here.
 */
export function dealPans(seatsIn: readonly number[], dealerCards: number): number[] {
  const seats = seatsIn.map(seatPan);
  return [...seats, DEALER_PAN, ...seats, ...(dealerCards > 1 ? [DEALER_PAN] : [])];
}
