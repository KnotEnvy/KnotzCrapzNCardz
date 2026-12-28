/**
 * The store's seam: the spin driver and the persistence around it.
 *
 * The engine is tested on its own; what can only go wrong here is the pacing
 * — a timer firing into the wrong phase, a late bet taken after "no more
 * bets", a reload that voids or double-pays a spin, money that stops adding
 * up once the driver is in the loop. So these drive the real store, with fake
 * timers standing in for the dealer's clock and a stub storage for the page's.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetRules } from '@/lib/engine/rules';
import type { TableState } from '@/lib/engine/types';

const saved = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
    removeItem: (k: string) => void saved.delete(k),
  });
  vi.stubGlobal('window', {
    innerWidth: 1440,
    innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
  });
});

async function store() {
  const mod = await import('./useGame');
  return mod.useGame;
}

/** Every seat's wealth against what it bought in and what its record says it won. */
function balanced(table: TableState): boolean {
  return table.seats.every((seat) => {
    const onLayout = table.stakes.filter((s) => s.seat === seat.id).reduce((n, s) => n + s.amount, 0);
    const net = seat.bankroll + onLayout - seat.boughtIn;
    const recorded = table.records.reduce((n, r) => n + (r.seats.find((x) => x.seat === seat.id)?.net ?? 0), 0);
    return net === recorded;
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  const g = await store();
  g.getState().newSession();
  g.getState().applyRules(presetRules('strip-00'), 'strip-00');
  g.setState((s) => ({ prefs: { ...s.prefs, chip: 500, speed: 'FAST', sound: false, armed: 'S1' } }));
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe('the spin driver', () => {
  it.each(['NORMAL', 'FAST'] as const)('lights only a revealed pocket through idle and clears on the next %s spin', async (speed) => {
    const g = await store();
    const { winningPocket } = await import('./useGame');
    g.getState().setPref('speed', speed);
    expect(winningPocket(g.getState())).toBeNull();
    g.getState().addBet('red');
    g.getState().addBet('red');
    g.getState().spin();
    expect(winningPocket(g.getState())).toBeNull();
    if (speed === 'NORMAL') vi.advanceTimersToNextTimer();
    expect(g.getState().stage).toBe('CLOSED');
    expect(winningPocket(g.getState())).toBeNull();
    vi.advanceTimersToNextTimer();
    const showing = g.getState().showing!;
    expect(showing.beat).toBe('RESULT');
    expect(winningPocket(g.getState())).toBe(showing.pocket);
    expect(winningPocket({ ...g.getState(), showing: null })).toBeNull();
    vi.advanceTimersByTime(20_000);
    expect(g.getState().stage).toBe('IDLE');
    expect(winningPocket(g.getState())).toBe(showing.pocket);
    g.getState().sameBets();
    g.getState().spin();
    expect(g.getState().stage).not.toBe('IDLE');
    expect(winningPocket(g.getState())).toBeNull();
    vi.advanceTimersByTime(30_000);
  });

  it('books each Finale as the exact highlighted straights and undoes the call as one', async () => {
    const g = await store();
    const { layoutOf } = await import('@/lib/engine/table');
    const { callBets, lightSets } = await import('@/components/table/hit');
    const rules = presetRules('european');
    g.getState().applyRules(rules, 'european');
    for (let digit = 0; digit <= 9; digit++) {
      const call = { kind: 'FINALE', digit } as const;
      const numbers = [digit, digit + 10, digit + 20, digit + 30].filter((p) => p <= 36);
      const light = lightSets(layoutOf(g.getState().table), callBets(call, rules));
      expect([...light.full]).toEqual(numbers);
      expect(light.faint.size).toBe(0);
      g.getState().addCall(call);
      expect(g.getState().table.stakes.map(({ bet, amount }) => [bet, amount])).toEqual(
        numbers.map((p) => [`straight:${p}`, g.getState().prefs.chip]),
      );
      g.getState().undo();
      expect(g.getState().table.stakes).toHaveLength(0);
    }
  });

  it('takes a FAST spin from the release to an open layout, and the money adds up', async () => {
    const g = await store();
    g.getState().addBet('red');
    g.getState().addBet('red');
    g.getState().addBet('straight:17');
    g.getState().addBet('straight:17');
    g.getState().spin();
    expect(g.getState().stage).not.toBe('IDLE');
    vi.advanceTimersByTime(10_000);
    const { table, stage, showing } = g.getState();
    expect(stage).toBe('IDLE');
    expect(showing).toBeNull();
    expect(table.phase).toBe('BETTING');
    expect(table.spins).toBe(1);
    expect(balanced(table)).toBe(true);
  });

  it('walks the dealer’s beats in order once the ball rests', async () => {
    const g = await store();
    g.getState().addBet('black');
    g.getState().addBet('black');
    g.getState().spin();
    const seen: string[] = [];
    for (let t = 0; t < 10_000; t += 20) {
      vi.advanceTimersByTime(20);
      const beat = g.getState().showing?.beat;
      if (beat && seen.at(-1) !== beat) seen.push(beat);
    }
    expect(seen).toEqual(['RESULT', 'DOLLY', 'SWEPT_OUTSIDE', 'SWEPT_INSIDE', 'PAID_OUTSIDE', 'PAID_INSIDE', 'LIFT']);
  });

  it('takes late bets while the ball circles and refuses them after "no more bets"', async () => {
    const g = await store();
    g.setState((s) => ({ prefs: { ...s.prefs, speed: 'NORMAL', closeUp: 'NEVER' } }));
    g.getState().addBet('red');
    g.getState().addBet('red');
    g.getState().spin();
    expect(g.getState().stage).toBe('FLIGHT');
    g.getState().addBet('even');
    g.getState().addBet('even');
    expect(g.getState().table.stakes.some((s) => s.bet === 'even')).toBe(true);
    vi.advanceTimersByTime(9_000); // past "no more bets" (about 5 s), before the ball rests
    expect(g.getState().stage).toBe('CLOSED');
    const before = g.getState().table.stakes.length;
    g.getState().addBet('odd');
    expect(g.getState().table.stakes.length).toBe(before);
    vi.advanceTimersByTime(20_000);
    expect(g.getState().stage).toBe('IDLE');
    expect(balanced(g.getState().table)).toBe(true);
  });

  it('turns a refused spin into a sentence, not a state change', async () => {
    const g = await store();
    g.getState().addBet('straight:17'); // $5 inside at a $10 table
    g.getState().spin();
    expect(g.getState().stage).toBe('IDLE');
    expect(g.getState().table.phase).toBe('BETTING');
    expect(g.getState().toasts.at(-1)?.text).toMatch(/inside minimum/);
  });

  it('undoes a double in one step', async () => {
    const g = await store();
    g.getState().addBet('red');
    g.getState().addBet('red');
    g.getState().double();
    expect(g.getState().table.stakes.find((s) => s.bet === 'red')?.amount).toBe(2000);
    g.getState().undo();
    expect(g.getState().table.stakes.find((s) => s.bet === 'red')?.amount).toBe(1000);
  });

  it('puts back the layout as it stood at "no more bets" with Same bets', async () => {
    const g = await store();
    g.getState().addBet('red');
    g.getState().addBet('red');
    g.getState().spin();
    vi.advanceTimersByTime(10_000);
    g.getState().clear();
    g.getState().sameBets();
    expect(g.getState().table.stakes.find((s) => s.bet === 'red')?.amount).toBe(1000);
  });
});

describe('persistence', () => {
  it('never saves whether the stats drawer is open', async () => {
    const g = await store();
    g.getState().setPref('panelOpen', true);
    const blob = JSON.parse(saved.get('knotz-roulette')!);
    expect(blob.state.prefs.panelOpen).toBeUndefined();
  });

  it('finishes a spin saved in flight on the pocket it had drawn, rather than voiding it', async () => {
    const g = await store();
    const { createTable, launchWith, place } = await import('@/lib/engine/table');
    let t = createTable(presetRules('strip-00'));
    const placed = place(t, 'S1', [{ bet: 'red', amount: 1000 }]);
    if (!placed.ok) throw new Error(placed.reason);
    const launched = launchWith(placed.table, 1, 7);
    if (!launched.ok) throw new Error(launched.reason);
    t = launched.table;
    saved.set('knotz-roulette', JSON.stringify({ state: { table: t, prefs: g.getState().prefs }, version: 1 }));
    await g.persist.rehydrate();
    const table = g.getState().table;
    expect(table.phase).toBe('BETTING');
    expect(table.history.at(-1)).toBe(1);
    // 1 is red: the stake stays up and $10 was paid, once.
    expect(table.seats[0].bankroll).toBe(100_000 - 1000 + 1000);
    expect(balanced(table)).toBe(true);
  });
});
