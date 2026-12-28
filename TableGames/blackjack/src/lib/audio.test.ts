/**
 * Where a sound comes from, and that no two cards sound alike.
 *
 * There is no Web Audio in node, so this stands up the handful of nodes the
 * mixer asks for and reads back what it wired. The stub has a stereo panner or
 * does not, because the interesting failure is the browser that lacks one: a
 * voice that throws there takes the whole round down with it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEALER_PAN, dealPans, seatPan } from './settleClock';

const param = () => ({
  value: 0,
  setValueAtTime(v: number) {
    this.value = v;
  },
  exponentialRampToValueAtTime() {},
});

/** Every node made, so a test can ask what happened. */
interface Rig {
  panners: number[];
  filters: number[];
  started: number;
}

async function mixer(withPanner: boolean) {
  const rig: Rig = { panners: [], filters: [], started: 0 };
  const node = (extra: object = {}) => ({ connect() {}, ...extra });
  const source = () => node({ start: () => void rig.started++, stop() {}, frequency: param() });

  class FakeContext {
    state = 'running';
    currentTime = 0;
    sampleRate = 100;
    destination = node();
    createWaveShaper = () => node();
    createGain = () => node({ gain: param() });
    createBuffer = (_: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
    createBufferSource = source;
    createOscillator = source;
    createBiquadFilter = () => {
      const frequency = param();
      queueMicrotask(() => rig.filters.push(frequency.value));
      return node({ frequency, Q: param() });
    };
    createStereoPanner = withPanner
      ? () => {
          const pan = param();
          queueMicrotask(() => rig.panners.push(pan.value));
          return node({ pan });
        }
      : undefined;
  }

  vi.stubGlobal('window', { AudioContext: FakeContext });
  vi.resetModules();
  const audio = await import('./audio');
  audio.initAudio();
  return { audio, rig, flush: () => new Promise((r) => setTimeout(r)) };
}

beforeEach(() => vi.unstubAllGlobals());

describe('the stereo field', () => {
  it('puts the seats left, centre and right, and the dealer in the middle', () => {
    expect([0, 1, 2].map(seatPan)).toEqual([-0.55, 0, 0.55]);
    expect(DEALER_PAN).toBe(0);
    expect(seatPan(-1)).toBe(0);
  });

  it('deals across the table in the order the engine does', () => {
    expect(dealPans([0, 1, 2], 2)).toEqual([-0.55, 0, 0.55, 0, -0.55, 0, 0.55, 0]);
    // An empty middle seat is skipped, and a no-hole-card dealer takes one.
    expect(dealPans([0, 2], 1)).toEqual([-0.55, 0.55, 0, -0.55, 0.55]);
  });

  it('pans every layer of a voice, and clamps it', async () => {
    const { audio, rig, flush } = await mixer(true);
    audio.sndCard(0, 0.5, -0.55);
    audio.sndSweep(0, 0.55);
    audio.sndChip(0, 1, 4);
    await flush();
    expect(rig.panners).toEqual([-0.55, -0.55, 0.55, 1, 1]);
  });

  it('leaves the dealer and the stings on the bus', async () => {
    const { audio, rig, flush } = await mixer(true);
    audio.sndCard();
    audio.sndWin();
    audio.sndBlackjack();
    audio.sndLose();
    await flush();
    expect(rig.started).toBeGreaterThan(0);
    expect(rig.panners).toEqual([]);
  });

  it('plays in mono where there is no panner', async () => {
    const { audio, rig } = await mixer(false);
    expect(() => {
      audio.sndCard(0, 0.5, -0.55);
      audio.sndChip(0, 3, 0.55);
      audio.sndPush(0, 0.55);
      audio.sndSweep(0, -0.55);
    }).not.toThrow();
    expect(rig.started).toBeGreaterThan(0);
  });
});

describe('consecutive cards', () => {
  it('never land twice on the same pitch, and never stray far from it', async () => {
    const { audio, rig, flush } = await mixer(true);
    for (let i = 0; i < 200; i++) audio.sndCard(0, 0.5);
    await flush();
    // The slide is the first of a card's two layers.
    const cents = rig.filters.filter((_, i) => i % 2 === 0).map((f) => 1200 * Math.log2(f / 3500));
    expect(cents).toHaveLength(200);
    for (let i = 0; i < cents.length; i++) {
      expect(Math.abs(cents[i])).toBeLessThanOrEqual(70.001);
      if (i > 0) expect(Math.abs(cents[i] - cents[i - 1])).toBeGreaterThan(34);
    }
  });
});
