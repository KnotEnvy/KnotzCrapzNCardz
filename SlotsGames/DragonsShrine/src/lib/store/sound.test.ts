/**
 * What the store asks the audio module for, and where it asks for it to be.
 *
 * The module is replaced with a recorder: these are about the call sites. How a
 * panned voice is built is `audio.test.ts`.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Call = [verb: 'play' | 'stop', name: string, pan?: number];
const calls = vi.hoisted(() => [] as unknown[]) as Call[];

vi.mock('@/lib/audio', async (real) => ({
  ...(await real<typeof import('@/lib/audio')>()),
  playSound: (name: string, opts?: { pan?: number }) => calls.push(['play', name, opts?.pan]),
  stopLoop: (name: string) => calls.push(['stop', name]),
}));

import { reelPan } from '@/lib/audio';
import { totalBetAt, betPerLineAt } from '@/lib/engine/config';
import { createRng } from '@/lib/engine/rng';
import { spin } from '@/lib/engine/spin';
import type { SpinResult, SymbolId } from '@/lib/engine/types';
import { useSlots } from './useSlots';

function seedWhere(test: (r: SpinResult) => boolean): string {
  const stake = { betPerLine: betPerLineAt(1), totalBet: totalBetAt(1) };
  for (let i = 0; i < 40_000; i++) {
    const seed = `snd-${i}`;
    if (test(spin({ rng: createRng(seed), stake, mode: 'BASE' }))) return seed;
  }
  throw new Error('no seed found');
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  useSlots.getState().newSession('teardown');
  vi.useRealTimers();
});

function play(seed: string, ms: number): void {
  useSlots.getState().newSession(seed);
  calls.length = 0;
  useSlots.getState().spin();
  vi.advanceTimersByTime(ms);
}

it('walks the reel stops across the cabinet, left to right', () => {
  play(seedWhere((r) => r.anticipation.length === 0 && r.totalWin === 0), 3000);
  const stops = calls.filter(([, name]) => name === 'reelStop').map(([, , pan]) => pan);
  expect(stops).toEqual([-0.62, -0.31, 0, 0.31, 0.62]);
});

it('puts a pearl and an orb where they landed', () => {
  const has = (r: SpinResult, symbol: SymbolId) => r.grid.some((column) => column.includes(symbol));
  play(seedWhere((r) => has(r, 'SCATTER') && has(r, 'ORB') && r.anticipation.length === 0), 3000);
  const { grid } = useSlots.getState().result!;
  for (const [symbol, sound] of [['SCATTER', 'scatterLand'], ['ORB', 'orbLand']] as const) {
    const where = grid.flatMap((column, reel) => (column.includes(symbol) ? [reelPan(reel)] : []));
    expect(where.length).toBeGreaterThan(0);
    expect(calls.filter(([, name]) => name === sound).map(([, , pan]) => pan)).toEqual(where);
  }
});

it('ends the anticipation on the reel that resolves it, and not between two that tease', () => {
  play(seedWhere((r) => r.anticipation.length === 2), 6000);
  const about = calls.filter(([, name]) => name === 'anticipation' || name === 'reelStopTease');
  expect(about.map(([verb, name]) => `${verb} ${name}`)).toEqual([
    'play anticipation',
    'play reelStopTease',
    'play anticipation',
    'stop anticipation',
    'play reelStopTease',
  ]);
});
