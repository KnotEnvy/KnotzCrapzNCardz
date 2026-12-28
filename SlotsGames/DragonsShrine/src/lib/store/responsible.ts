/**
 * The responsible-play rules, as arithmetic.
 *
 * Everything here is pure and reads figures the store already holds, so that
 * the questions a regulator would ask -- when exactly does a loss limit bite,
 * what is counted in a reality check -- have one answer each, written down in
 * one place, that a test can ask without running a machine.
 *
 * Nothing here pays, debits or starts anything. The store acts on the answers.
 */

import {
  AUTOPLAY_MAX,
  DEFAULT_REALITY_CHECK_MINUTES,
  REALITY_CHECK_MINUTES,
} from '@/lib/engine/config';
import type { SessionStats } from '@/lib/engine/types';
import type {
  AutoplayLimits,
  AutoplayRun,
  RealityCheck,
  RealityCheckMinutes,
  SlotsState,
} from './contract';

/** Cents up or down over everything `stats` covers. */
export function netOf(stats: Pick<SessionStats, 'won' | 'wagered'>): number {
  return stats.won - stats.wagered;
}

/* ------------------------------------------------------------------ *
 * Autoplay
 * ------------------------------------------------------------------ */

/**
 * What a run does when nobody says otherwise.
 *
 * 15 stakes is where a win becomes BIG, which is where autoplay has always
 * handed control back.
 */
export const DEFAULT_LIMITS: AutoplayLimits = {
  lossMultiple: null,
  singleWinMultiple: 15,
  stopOnFeature: true,
};

/** A limit in whole cents. Zero and below would stop a run before it began, so they are off. */
function toCents(multiple: number | null, totalBet: number): number | null {
  if (multiple === null || !(multiple > 0)) return null;
  return Math.round(multiple * totalBet);
}

/** Open a run, or null if `count` is not a number of spins. */
export function openRun(
  count: number,
  limits: Partial<AutoplayLimits>,
  totalBet: number,
  stats: SessionStats,
): AutoplayRun | null {
  if (!(count >= 1)) return null;
  const total = Math.min(Math.floor(count), AUTOPLAY_MAX);
  const l = { ...DEFAULT_LIMITS, ...limits };
  return {
    left: total,
    total,
    lossLimit: toCents(l.lossMultiple, totalBet),
    singleWinLimit: toCents(l.singleWinMultiple, totalBet),
    stopOnFeature: l.stopOnFeature,
    startNet: netOf(stats),
    wonBefore: stats.won,
  };
}

export type AutoplayStop = 'LOSS_LIMIT' | 'SINGLE_WIN' | 'FEATURE' | 'COUNT' | 'REALITY_CHECK';

/**
 * Whether a run is over, asked once each time a paid spin has fully settled.
 *
 * The loss limit is tested first because it is the promise. It is tested on
 * settled money, so the last spin can carry a run past it by less than one
 * stake -- it is never tested and then ignored.
 */
export function runStop(run: AutoplayRun, stats: SessionStats): AutoplayStop | null {
  if (run.lossLimit !== null && netOf(stats) - run.startNet <= -run.lossLimit) return 'LOSS_LIMIT';
  if (run.singleWinLimit !== null && stats.won - run.wonBefore >= run.singleWinLimit) {
    return 'SINGLE_WIN';
  }
  if (run.left <= 0) return 'COUNT';
  return null;
}

/** The line the marquee carries afterwards. */
export function stopNotice(stop: AutoplayStop, run: AutoplayRun): string {
  switch (stop) {
    case 'LOSS_LIMIT':
      return 'Autoplay stopped — loss limit reached';
    case 'SINGLE_WIN':
      return 'Autoplay stopped — single-win limit reached';
    case 'FEATURE':
      return 'Autoplay stopped — feature triggered';
    case 'REALITY_CHECK':
      return 'Autoplay stopped — reality check';
    case 'COUNT':
      return `Autoplay finished — ${run.total} ${run.total === 1 ? 'spin' : 'spins'} played`;
  }
}

/* ------------------------------------------------------------------ *
 * The reality check
 * ------------------------------------------------------------------ */

/** The player's interval, with anything unrecognised read as the default. */
export function checkMinutes(value: unknown): RealityCheckMinutes {
  return (
    REALITY_CHECK_MINUTES.find((m) => m === value) ?? DEFAULT_REALITY_CHECK_MINUTES
  );
}

/** Milliseconds actually spent at the machine, attract screen excluded. */
export function sessionElapsedMs(
  s: Pick<SlotsState, 'startedAt' | 'sessionPausedAt'>,
  now: number,
): number {
  return Math.max(0, (s.sessionPausedAt ?? now) - s.startedAt);
}

/** Whether the interval has run out. Never while the clock is stopped. */
export function realityCheckDue(
  s: Pick<SlotsState, 'startedAt' | 'sessionPausedAt' | 'realityCheckFrom' | 'prefs'>,
  now: number,
): boolean {
  const minutes = checkMinutes(s.prefs.realityCheckMinutes);
  if (minutes === 0 || s.sessionPausedAt !== null) return false;
  return sessionElapsedMs(s, now) - s.realityCheckFrom >= minutes * 60_000;
}

/** The accounting, over exactly the period the clock covers. */
export function takeRealityCheck(
  s: Pick<SlotsState, 'startedAt' | 'sessionPausedAt' | 'sessionBase' | 'stats'>,
  now: number,
): RealityCheck {
  const wagered = s.stats.wagered - s.sessionBase.wagered;
  const won = s.stats.won - s.sessionBase.won;
  return {
    elapsedMs: sessionElapsedMs(s, now),
    spins: s.stats.spins - s.sessionBase.spins,
    wagered,
    won,
    net: won - wagered,
  };
}
