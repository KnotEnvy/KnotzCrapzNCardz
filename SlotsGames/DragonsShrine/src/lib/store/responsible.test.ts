/**
 * Limits, reality checks and recovery, under a fake clock.
 *
 * The rule from `store.test.ts` applies here too: nothing stubs the maths, and
 * seeds are found by replaying the engine rather than written down. What each
 * test asks is whether the store agrees with an independent reading of the same
 * spins -- "on which spin should fifty stakes of losses stop this run?" is
 * worked out here from the engine's own results, and then the store is run.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTOPLAY_COUNTS,
  AUTOPLAY_GAP,
  AUTOPLAY_MAX,
  DEFAULT_BET_INDEX,
  STARTING_BANKROLL,
  TIMING,
  betPerLineAt,
  totalBetAt,
} from '@/lib/engine/config';
import { finishHold } from '@/lib/engine/holdwin';
import { createRng } from '@/lib/engine/rng';
import { spin as engineSpin } from '@/lib/engine/spin';
import type { FeatureId, SpinResult } from '@/lib/engine/types';
import type { SlotsState } from './contract';
import { checkMinutes, openRun, runStop } from './responsible';
import { __runtime, useSlots } from './useSlots';

const STAKE = {
  betPerLine: betPerLineAt(DEFAULT_BET_INDEX),
  totalBet: totalBetAt(DEFAULT_BET_INDEX),
};
const MINUTE = 60_000;

const state = (): SlotsState => useSlots.getState();

function scout(seed: string, n: number): SpinResult[] {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => engineSpin({ rng, stake: STAKE, mode: 'BASE' }));
}

function findSeed(what: string, test: (rows: SpinResult[]) => boolean, spins: number): string {
  for (let i = 0; i < 40_000; i++) {
    const seed = `rp-${what}-${i}`;
    if (test(scout(seed, spins))) return seed;
  }
  throw new Error(`no seed found for ${what}`);
}

const firstTriggers = (feature: FeatureId) => (rows: SpinResult[]) =>
  rows[0].trigger?.feature === feature;

/** The spin, 1-based, that first takes the running net to `-limit` or below. */
function lossStop(rows: SpinResult[], limit: number): number {
  let net = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].trigger) return -1;
    net += rows[i].totalWin - STAKE.totalBet;
    if (net <= -limit) return i + 1;
  }
  return -1;
}

/** Twenty stakes down inside sixty spins, with nothing else to stop the run first. */
const LOSS = 20 * STAKE.totalBet;
const SEED_LOSS = findSeed('loss', (rows) => lossStop(rows, LOSS) > 0, 60);
const LOSS_AT = lossStop(scout(SEED_LOSS, 60), LOSS);

/** A 15x-30x win that is not the first spin, on a run with no features before it or just after. */
const WIN = 15 * STAKE.totalBet;
const isStop = (r: SpinResult) => r.totalWin >= WIN;
const SEED_WIN = findSeed(
  'win',
  (rows) => {
    const at = rows.findIndex(isStop);
    return (
      at >= 2 &&
      at < 9 &&
      rows[at].totalWin < 2 * WIN &&
      !rows.some((r) => r.trigger) &&
      rows.filter(isStop).length === 1
    );
  },
  14,
);
const WIN_AT = scout(SEED_WIN, 14).findIndex(isStop) + 1;

const SEED_LINK = findSeed('link', firstTriggers('HOLD_AND_WIN'), 1);
const SEED_SHRINE = findSeed('shrine', firstTriggers('FREE_SPINS'), 1);
const SEED_PAYS = findSeed('pays', ([r]) => r.totalWin > 0 && !r.trigger, 1);
const SEED_CARDS = findSeed('cards', ([r]) => r.totalWin > 0 && r.totalWin < WIN && !r.trigger, 1);

function busy(): boolean {
  return (
    state().phase !== 'IDLE' || __runtime.hasTimeline || __runtime.hasAutoTimer || __runtime.hasMeter
  );
}

function settle(limitMs = 1_200_000): void {
  for (let t = 0; t < limitMs; t += 25) {
    if (!busy()) return;
    vi.advanceTimersByTime(25);
  }
  throw new Error(`never settled; stuck in ${state().phase}`);
}

function until(met: () => boolean, limitMs = 600_000): void {
  for (let t = 0; t < limitMs; t += 10) {
    if (met()) return;
    vi.advanceTimersByTime(10);
  }
  throw new Error(`condition never met; phase is ${state().phase}`);
}

function expectBooksBalance(): void {
  const s = state();
  expect(s.bankroll).toBe(STARTING_BANKROLL - s.stats.wagered + s.stats.won);
  expect(Number.isInteger(s.bankroll)).toBe(true);
}

/** At rest, with nothing on the clock that could move it. */
function expectAtRest(): void {
  const s = state();
  expect(s.phase).toBe('IDLE');
  expect(s.free).toBeNull();
  expect(s.hold).toBeNull();
  expect(s.gamble).toBeNull();
  expect(s.orbs).toEqual([]);
  expect(s.autoplay).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  useSlots.setState((s) => ({
    prefs: { ...s.prefs, turbo: true, quickWins: false, realityCheckMinutes: 0 },
    sessionPausedAt: null,
  }));
  state().newSession('rp-default');
});

afterEach(() => {
  state().newSession('teardown');
  vi.clearAllTimers();
  vi.useRealTimers();
});

/* ================================================================== *
 * Autoplay
 * ================================================================== */

describe('the loss limit', () => {
  it('stops on the exact spin that reaches it, and takes no further stake', () => {
    state().newSession(SEED_LOSS);
    state().startAutoplay(100, { lossMultiple: 20, singleWinMultiple: null });
    settle();

    expect(state().autoplay).toBeNull();
    expect(state().stats.spins).toBe(LOSS_AT);
    expect(state().stats.won - state().stats.wagered).toBeLessThanOrEqual(-LOSS);
    expect(state().stats.won - state().stats.wagered).toBeGreaterThan(-LOSS - STAKE.totalBet);
    expect(state().notice).toBe('Autoplay stopped — loss limit reached');
    expectBooksBalance();

    const held = state().bankroll;
    vi.advanceTimersByTime(AUTOPLAY_GAP * 50);
    expect(state().stats.spins).toBe(LOSS_AT);
    expect(state().bankroll).toBe(held);
  });

  it('counts the run, not what the session had already won or lost', () => {
    state().newSession(SEED_LOSS);
    // Down by far more than the limit before the run begins.
    useSlots.setState((s) => ({
      bankroll: s.bankroll - 50 * STAKE.totalBet,
      stats: { ...s.stats, wagered: s.stats.wagered + 50 * STAKE.totalBet },
    }));
    state().startAutoplay(100, { lossMultiple: 20, singleWinMultiple: null });
    settle();
    expect(state().stats.spins).toBe(LOSS_AT);
    expectBooksBalance();
  });

  it('is exact to the cent', () => {
    const stats = { ...state().stats, wagered: 5000, won: 4000 };
    const run = openRun(10, { lossMultiple: 20 }, 100, stats)!;
    expect(run.lossLimit).toBe(2000);
    expect(runStop(run, { ...stats, wagered: 6999 })).toBeNull();
    expect(runStop(run, { ...stats, wagered: 7000 })).toBe('LOSS_LIMIT');
    expect(runStop(run, { ...stats, wagered: 7001 })).toBe('LOSS_LIMIT');
  });
});

describe('the single-win limit', () => {
  it('stops on the exact spin that reaches it, and says so', () => {
    state().newSession(SEED_WIN);
    state().startAutoplay(14, { singleWinMultiple: 15 });
    settle();
    expect(state().stats.spins).toBe(WIN_AT);
    expect(state().result!.totalWin).toBeGreaterThanOrEqual(WIN);
    expect(state().notice).toBe('Autoplay stopped — single-win limit reached');
    expectBooksBalance();
  });

  it.each([
    ['off', null],
    ['set above it', 30],
  ])('plays through the same win when it is %s', (_, singleWinMultiple) => {
    state().newSession(SEED_WIN);
    state().startAutoplay(14, { singleWinMultiple });
    settle();
    expect(state().stats.spins).toBe(14);
    expect(state().notice).toBe('Autoplay finished — 14 spins played');
    expectBooksBalance();
  });

  it('is exact to the cent', () => {
    const { stats } = state();
    const run = openRun(10, { singleWinMultiple: 15 }, 100, stats)!;
    expect(runStop(run, { ...stats, won: 1499 })).toBeNull();
    expect(runStop(run, { ...stats, won: 1500 })).toBe('SINGLE_WIN');
  });
});

describe('autoplay and features', () => {
  it('stops for one by default', () => {
    state().newSession(SEED_LINK);
    state().startAutoplay(10);
    until(() => state().hold !== null);
    expect(state().autoplay).toBeNull();
    settle();
    expect(state().stats.spins).toBe(1);
    expect(state().notice).toBe('Autoplay stopped — feature triggered');
  });

  it('carries on afterwards only when asked to', () => {
    state().newSession(SEED_LINK);
    state().startAutoplay(2, { stopOnFeature: false, singleWinMultiple: null });
    until(() => state().hold !== null);
    expect(state().autoplay).not.toBeNull();
    settle();
    expect(state().stats.spins).toBe(2);
    expectBooksBalance();
  });

  it('counts what a feature paid as the win of the spin that lit it', () => {
    state().newSession(SEED_LINK);
    // Six orbs are worth at least six stakes; no line win of that spin is.
    state().startAutoplay(10, { stopOnFeature: false, singleWinMultiple: 5 });
    settle();
    expect(state().stats.spins).toBe(1);
    expect(state().notice).toBe('Autoplay stopped — single-win limit reached');
  });
});

describe('the length of a run', () => {
  it('is always finite', () => {
    expect(AUTOPLAY_COUNTS.every((n) => Number.isFinite(n) && n <= AUTOPLAY_MAX)).toBe(true);
    state().startAutoplay(Infinity);
    expect(state().autoplay!.total).toBe(AUTOPLAY_MAX);
  });

  it.each([0, -5, NaN])('refuses %s spins', (n) => {
    state().startAutoplay(n);
    expect(state().autoplay).toBeNull();
    expect(state().stats.spins).toBe(0);
  });

  it('drops the notice when the next spin starts', () => {
    state().newSession(SEED_WIN);
    state().startAutoplay(1);
    settle();
    expect(state().notice).not.toBeNull();
    state().spin();
    expect(state().notice).toBeNull();
  });
});

/* ================================================================== *
 * The reality check
 * ================================================================== */

describe('the reality check', () => {
  beforeEach(() => useSlots.setState((s) => ({ prefs: { ...s.prefs, realityCheckMinutes: 15 } })));

  it('ends an autoplay run and holds every way of staking until it is answered', () => {
    state().newSession(SEED_WIN);
    vi.advanceTimersByTime(15 * MINUTE - 1000);
    state().startAutoplay(100, { singleWinMultiple: null });
    settle();

    const check = state().realityCheck!;
    const { spins, wagered, won } = state().stats;
    expect(spins).toBeLessThan(100);
    expect(check.elapsedMs).toBeGreaterThanOrEqual(15 * MINUTE);
    expect(check).toMatchObject({ spins, wagered, won, net: won - wagered });
    expect(state().autoplay).toBeNull();
    expect(state().notice).toBe('Autoplay stopped — reality check');

    const held = state().bankroll;
    state().spin();
    state().startAutoplay(10);
    state().buyFeature('FREE_SPINS');
    state().startGamble();
    vi.advanceTimersByTime(5 * MINUTE);
    expect(state().stats.spins).toBe(spins);
    expect(state().bankroll).toBe(held);
    expect(state().phase).toBe('IDLE');

    state().acknowledgeRealityCheck();
    expect(state().realityCheck).toBeNull();
    state().spin();
    expect(state().stats.spins).toBe(spins + 1);
    settle();
    expectBooksBalance();
  });

  it('opens in place of the spin that was asked for when it is due', () => {
    vi.advanceTimersByTime(15 * MINUTE);
    state().spin();
    expect(state().stats.spins).toBe(0);
    expect(state().realityCheck).not.toBeNull();
  });

  it('opens on a machine nobody is touching, but not before its time', () => {
    vi.advanceTimersByTime(15 * MINUTE - 1);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();
    vi.advanceTimersByTime(1);
    state().pollRealityCheck();
    expect(state().realityCheck).toEqual({
      elapsedMs: 15 * MINUTE,
      spins: 0,
      wagered: 0,
      won: 0,
      net: 0,
    });
  });

  it('waits for a spin in flight and for a feature to finish', () => {
    state().newSession(SEED_LINK);
    vi.advanceTimersByTime(15 * MINUTE - 100);
    state().spin();
    vi.advanceTimersByTime(200);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();
    until(() => state().hold !== null);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();
    settle();
    expect(state().realityCheck).not.toBeNull();
    expect(state().realityCheck!.won).toBe(state().stats.won);
  });

  it('starts the next interval from the answer, not from the question', () => {
    vi.advanceTimersByTime(15 * MINUTE);
    state().pollRealityCheck();
    vi.advanceTimersByTime(10 * MINUTE);
    state().acknowledgeRealityCheck();
    vi.advanceTimersByTime(15 * MINUTE - 1);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();
    vi.advanceTimersByTime(1);
    state().pollRealityCheck();
    expect(state().realityCheck!.elapsedMs).toBe(40 * MINUTE);
  });

  it('stops the clock for a break, and picks up where it left off', () => {
    vi.advanceTimersByTime(15 * MINUTE);
    state().pollRealityCheck();
    state().takeBreak();
    expect(state().realityCheck).toBeNull();
    expect(state().notice).toBeNull();

    vi.advanceTimersByTime(3 * 60 * MINUTE);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();

    state().resumeSession();
    vi.advanceTimersByTime(15 * MINUTE);
    state().pollRealityCheck();
    expect(state().realityCheck!.elapsedMs).toBe(30 * MINUTE);
  });

  it('never opens when it is off', () => {
    state().setPref('realityCheckMinutes', 0);
    vi.advanceTimersByTime(24 * 60 * MINUTE);
    state().pollRealityCheck();
    expect(state().realityCheck).toBeNull();
  });

  it('is saved with the preferences, and is thirty minutes until somebody says otherwise', () => {
    const { partialize, merge } = useSlots.persist.getOptions();
    state().setPref('realityCheckMinutes', 60);
    const saved = partialize!(state()) as { prefs: SlotsState['prefs'] };
    expect(saved.prefs.realityCheckMinutes).toBe(60);
    expect(merge!(saved, state()).prefs.realityCheckMinutes).toBe(60);
    expect(merge!({ prefs: { turbo: true } }, state()).prefs.realityCheckMinutes).toBe(30);
    expect(checkMinutes(7)).toBe(30);
  });

  it('quotes this visit only, not the saved lifetime figures', () => {
    const { merge } = useSlots.persist.getOptions();
    const old = { ...state().stats, spins: 900, wagered: 90_000, won: 70_000 };
    const merged = merge!({ bankroll: 5000, stats: old }, state());
    useSlots.setState({ stats: merged.stats, sessionBase: merged.sessionBase });
    state().spin();
    settle();
    vi.advanceTimersByTime(15 * MINUTE);
    state().pollRealityCheck();
    expect(state().realityCheck).toMatchObject({ spins: 1, wagered: STAKE.totalBet });
  });
});

/* ================================================================== *
 * Recovery
 * ================================================================== */

describe('recovering from a failed screen', () => {
  it('banks the orbs of a link exactly once, at the figure the engine gives', () => {
    state().newSession(SEED_LINK);
    state().spin();
    until(() => state().phase === 'HOLD' && state().hold!.respinsPlayed >= 2);

    const owed = finishHold(state().hold!);
    const before = state().bankroll;
    const report = state().recoverFromError();

    expect(owed.total).toBeGreaterThan(0);
    expect(report).toEqual({ source: 'HOLD_AND_WIN', amount: owed.total, unplayedSpins: 0 });
    expect(state().bankroll).toBe(before + owed.total);
    expect(Object.values(state().stats.jackpots).reduce((a, b) => a + b, 0)).toBe(
      owed.jackpots.length,
    );
    expectAtRest();
    expectBooksBalance();

    // Twice is once, and nothing left on a clock pays it again.
    expect(state().recoverFromError()).toEqual(report);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(state().bankroll).toBe(before + owed.total);
  });

  it('honours the orbs of a link that had been lit but not yet opened', () => {
    state().newSession(SEED_LINK);
    state().spin();
    const { result, bankroll } = state();
    const orbs = result!.orbs.reduce((sum, o) => sum + o.amount, 0);
    const report = state().recoverFromError();
    expect(report).toMatchObject({ source: 'HOLD_AND_WIN', amount: orbs });
    expect(state().bankroll).toBe(bankroll + result!.totalWin + orbs);
    expect(state().stats.featureTriggers.HOLD_AND_WIN).toBe(1);
    expectAtRest();
    expectBooksBalance();
  });

  it('keeps everything free spins had won, and says how many went unplayed', () => {
    state().newSession(SEED_SHRINE);
    state().spin();
    until(() => state().phase === 'FREE_SPINS' && (state().free?.played ?? 0) >= 3);
    until(() => state().reels.some((r) => r === 'SPINNING'));

    // One is in the air. The engine has answered it, so it counts as played.
    const { free, result, stats, bankroll } = state();
    const report = state().recoverFromError()!;

    expect(report.source).toBe('FREE_SPINS');
    expect(report.amount).toBe(free!.won + result!.totalWin);
    expect(report.unplayedSpins).toBeGreaterThan(0);
    expect(state().bankroll).toBe(bankroll + result!.totalWin);
    expect(state().stats.freeSpins).toBe(stats.freeSpins + 1);
    expectAtRest();
    expectBooksBalance();
  });

  it('does not pay a free spin twice when it fails between the spin and its credit', () => {
    state().newSession(SEED_SHRINE);
    state().spin();
    // Folded into the session, still being presented, not yet banked.
    until(
      () => state().free !== null && state().free!.won > state().stats.won - state().history.at(-1)!.win,
    );
    const { won } = state().free!;
    const report = state().recoverFromError()!;
    expect(report.amount).toBe(won);
    expectAtRest();
    expectBooksBalance();
  });

  it('settles a base spin whether its reels are turning or its win is counting', () => {
    for (const when of ['SPINNING', 'PRESENTING'] as const) {
      state().newSession(SEED_PAYS);
      state().setPref('quickWins', true);
      state().spin();
      until(() => state().phase === when);
      const owed = state().result!.totalWin;
      expect(state().recoverFromError()).toMatchObject({ source: 'SPIN', amount: owed });
      expect(state().bankroll).toBe(STARTING_BANKROLL - STAKE.totalBet + owed);
      expect(state().grid).toEqual(state().result!.grid);
      expectAtRest();
      expectBooksBalance();
    }
  });

  it('pays nothing more once a win is already in the bankroll', () => {
    state().newSession(SEED_LINK);
    state().spin();
    until(() => state().phase === 'FEATURE_OUTRO');
    const { bankroll, featureCard } = state();
    expect(state().recoverFromError()).toMatchObject({
      source: 'HOLD_AND_WIN',
      amount: featureCard!.total,
    });
    expect(state().bankroll).toBe(bankroll);
    expectAtRest();
    expectBooksBalance();
  });

  it('returns a pot from the cards, and lets a card already turned stand', () => {
    for (const turned of [false, true]) {
      state().newSession(SEED_CARDS);
      state().spin();
      settle();
      const { bankroll, win } = state();
      state().startGamble();
      if (turned) {
        state().chooseGamble('RED');
        vi.advanceTimersByTime(TIMING.gambleFlip / 10);
      }
      const report = state().recoverFromError()!;
      expect(report.source).toBe('GAMBLE');
      expect(turned ? [0, win * 2] : [win]).toContain(report.amount);
      expect(state().bankroll).toBe(bankroll - win + report.amount);
      expectAtRest();
      expectBooksBalance();
    }
  });

  it('stops an autoplay run, and has nothing to say about an idle machine', () => {
    expect(state().recoverFromError()).toBeNull();
    state().startAutoplay(50, { singleWinMultiple: null });
    until(() => __runtime.hasAutoTimer);
    state().recoverFromError();
    expectAtRest();
    vi.advanceTimersByTime(MINUTE);
    expect(state().stats.spins).toBe(1);
  });

  it('leaves a machine that plays on normally', () => {
    state().newSession(SEED_LINK);
    state().spin();
    until(() => state().phase === 'HOLD');
    state().recoverFromError();
    for (let i = 0; i < 5; i++) {
      state().spin();
      settle();
    }
    expect(state().stats.spins).toBe(6);
    expect(state().recovery).toBeNull();
    expectBooksBalance();
  });
});
