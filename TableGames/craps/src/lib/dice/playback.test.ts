import { expect, it, vi } from 'vitest';
import { createPlayback } from './playback';
import type { DicePose, RollAnimation } from './simulate';

const die: DicePose = { p: [0, 0.62, 0], q: [0, 0, 0, 1] };
const throwData: RollAnimation = {
  frames: Array.from({ length: 13 }, () => ({ a: die, b: die })),
  roll: { d1: 2, d2: 2, total: 4 },
  restIndex: 12,
  impacts: [
    { frame: 1, surface: 'DIE_TO_DIE', force: 0.8, xNorm: 0.3 },
    { frame: 4, surface: 'PYRAMID_WALL', force: 0.7, xNorm: -0.7 },
    { frame: 5, surface: 'SIDE_RAIL', force: 0.3, xNorm: -1 },
    { frame: 10, surface: 'FELT', force: 0.2, xNorm: -0.8 },
  ],
};

it('keeps the 60 Hz clock, impact order and final hold through a renderer switch', () => {
  const impact = vi.fn();
  const settle = vi.fn();
  const playback = createPlayback(throwData, impact, settle);
  expect(playback.sample(1000)).toBe(throwData.frames[0]);
  expect(playback.sample(1050)).toBe(throwData.frames[3]);
  expect(impact).toHaveBeenCalledTimes(1);

  // The SVG renderer takes over part way through a throw and misses two frames.
  expect(playback.sample(1100)).toBe(throwData.frames[6]);
  expect(playback.sample(1100)).toBe(throwData.frames[6]);
  expect(impact).toHaveBeenCalledTimes(3);
  expect(playback.sample(1200)).toBe(playback.rest);
  expect(impact.mock.calls.map(([hit]) => hit)).toEqual(throwData.impacts);
  expect(playback.sample(1459)).toBe(throwData.frames[12]);
  expect(settle).not.toHaveBeenCalled();
  playback.sample(1460);
  playback.sample(1600);
  expect(settle).toHaveBeenCalledTimes(1);
});

it('skips stale contacts after a pause without skipping the resting faces', () => {
  const impact = vi.fn();
  const settle = vi.fn();
  const playback = createPlayback(throwData, impact, settle);
  playback.sample(0);
  expect(playback.sample(900)).toBe(playback.rest);
  expect(impact.mock.calls).toEqual([[throwData.impacts[3]]]);
  expect(settle).not.toHaveBeenCalled();
  playback.sample(1160);
  expect(settle).toHaveBeenCalledOnce();
});
