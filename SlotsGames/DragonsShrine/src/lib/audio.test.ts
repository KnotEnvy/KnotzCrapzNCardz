/**
 * Placement, against a graph that only remembers how it was wired.
 *
 * Nothing here says how anything sounds or how loud it is -- a shim measures
 * the shim, as tools/measure-audio.md puts it. What it can say is whether a
 * voice goes through a panner at all, what gain follows it, and that a context
 * without one still plays.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAudioForMeasurement, playSound, reelPan } from './audio';

interface Panner {
  pan: { value: number };
  to: { gain: { value: number } } | null;
}

function fakeContext(panners: Panner[] | null) {
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  let started = 0;
  const node = () => ({
    gain: param(),
    frequency: param(),
    detune: param(),
    Q: param(),
    playbackRate: param(),
    // Chainable, as the real one is.
    connect: <T,>(to: T) => to,
    disconnect() {},
    start: () => void started++,
    stop() {},
  });
  class Context {
    state = 'running';
    currentTime = 0;
    sampleRate = 8000;
    destination = {};
    createGain = node;
    createOscillator = node;
    createBiquadFilter = node;
    createBufferSource = node;
    createWaveShaper = node;
    createBuffer = (_: number, n: number) => ({
      sampleRate: 8000,
      duration: n / 8000,
      getChannelData: () => new Float32Array(n),
    });
    createStereoPanner = panners
      ? () => {
          const p: Panner & { connect(to: Panner['to']): void } = {
            pan: { value: 0 },
            to: null,
            connect(to) {
              p.to = to;
            },
          };
          panners.push(p);
          return p;
        }
      : undefined;
  }
  vi.stubGlobal('window', { AudioContext: Context });
  return { voices: () => started };
}

beforeEach(() => __resetAudioForMeasurement());
afterEach(() => {
  __resetAudioForMeasurement();
  vi.unstubAllGlobals();
});

describe('placement', () => {
  it('spreads the five reels evenly and symmetrically', () => {
    expect([0, 1, 2, 3, 4].map(reelPan)).toEqual([-0.62, -0.31, 0, 0.31, 0.62]);
    expect(reelPan(9)).toBe(0);
  });

  it('never lets either channel past the level the voice was calibrated at', () => {
    const panners: Panner[] = [];
    fakeContext(panners);
    for (const pan of [-1, -0.62, -0.31, 0, 0.31, 0.62, 1, 5]) playSound('reelStop', { pan });

    expect(panners).toHaveLength(8);
    for (const p of panners) {
      // The equal-power law a StereoPannerNode applies to a mono input.
      const x = ((p.pan.value + 1) / 2) * (Math.PI / 2);
      const louder = Math.max(Math.cos(x), Math.sin(x)) * p.to!.gain.value;
      expect(louder).toBeCloseTo(1, 10);
    }
    expect(panners.at(-1)!.pan.value).toBe(1);
  });

  it('leaves a voice nobody placed exactly as it was', () => {
    const panners: Panner[] = [];
    fakeContext(panners);
    playSound('reelStop');
    playSound('reelStop', { pan: NaN });
    expect(panners).toHaveLength(0);
  });

  it('still plays where there is no panner', () => {
    const { voices } = fakeContext(null);
    expect(() => playSound('orbLand', { pan: -0.62 })).not.toThrow();
    expect(voices()).toBeGreaterThan(0);
  });
});
