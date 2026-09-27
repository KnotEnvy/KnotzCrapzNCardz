/**
 * Money.
 *
 * Every amount in the engine is an integer number of cents, and this file is
 * the only place that knows it. Roulette's paytable is all whole-number
 * ratios — thirty-five to one down to even money — so a winning bet never
 * pays a fraction. Cents are here anyway, for two reasons:
 *
 *   - Surrender and la partage hand back *half* of an even-money stake when a
 *     green comes up, and half of an odd number of dollars is fifty cents. A
 *     table that dealt in whole dollars would have to decide who keeps the
 *     odd half-dollar; this one simply pays it.
 *
 *   - The measurement suite spins millions of times and then compares an edge
 *     in the third decimal place with an exact fraction. Accumulated binary
 *     rounding over millions of float additions is the same order of
 *     magnitude as the thing being measured.
 *
 * Rounding never favours the player: a half-back that lands between cents —
 * possible only on a table whose wheel chip is an odd number of cents — is
 * floored, exactly as a dealer short-pays to the nearest chip.
 */

/** Dollars in, cents out. For chip denominations and rule defaults. */
export function dollars(n: number): number {
  return Math.round(n * 100);
}

/** `$12.50`, or `$12` when the cents are zero. Negative values carry a minus. */
export function fmt(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  const body =
    rem === 0
      ? whole.toLocaleString('en-US')
      : (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}$${body}`;
}

/** `+$12.50` / `-$8` / `even`. What a settlement chip says. */
export function fmtSigned(cents: number): string {
  if (cents === 0) return 'even';
  return cents > 0 ? `+${fmt(cents)}` : fmt(cents);
}

/**
 * What a wager of `stake` returns at `num:den`, as winnings only.
 *
 * Floored, never rounded: a $5 straight-up at 35:1 is $175 exactly, and half
 * of a $5 even-money stake (1:2) is $2.50 exactly, but half of a 5¢ stake is
 * 2¢ and not 2.5¢.
 */
export function winnings(stake: number, num: number, den: number): number {
  return Math.floor((stake * num) / den);
}
