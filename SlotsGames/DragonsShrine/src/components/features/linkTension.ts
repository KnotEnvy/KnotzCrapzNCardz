/**
 * How close a link is to the two jackpots the board itself pays.
 *
 * The ladder above the reels and the rail under the link board both draw this,
 * and they have to agree: it is one fact, so it is worked out once.
 */

import { MAJOR_AT_CELLS } from '@/lib/engine/paytable';
import { CELLS } from '@/lib/engine/types';

/** The jackpots won by filling cells. MINI and MINOR arrive on orbs and cannot be approached. */
export const BOARD_JACKPOTS = [
  { id: 'MAJOR', at: MAJOR_AT_CELLS },
  { id: 'GRAND', at: CELLS },
] as const;

/** Orbs at which the approach starts to show. Three short of the MAJOR. */
export const TENSION_FROM = 15;

/** Whether a jackpot at `at` cells is within reach but not yet won. */
export function isTense(filled: number, at: number): boolean {
  return filled >= TENSION_FROM && filled < at;
}
