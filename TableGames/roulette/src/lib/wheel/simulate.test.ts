/**
 * The ball's contract.
 *
 * The RNG picks the pocket; the physics must land there, every time, on every
 * wheel, in either direction, from whatever state the previous spin left the
 * rotor and the ball in — and look like a wheel while it does. Each spin here
 * is read back frame by frame by `auditSpin` (continuity, the surfaces, the
 * rotor's law, the timeline, the events); the tests below add the properties
 * an audit of one spin cannot see: that one flight relabels to every pocket,
 * that a seed replays exactly, and that the figures over a couple of hundred
 * spins are a legal, watchable spin's.
 *
 * The thousands-of-spins version of the same measurements is
 * `simulate.sim.test.ts`, under `pnpm run test:stats`.
 */

import { describe, expect, it, vi } from 'vitest';
import { WHEEL_KINDS, type Pocket, type WheelKind } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';
import { auditSpin } from './audit';
import { WHEEL, pocketPitch, restBand } from './geometry';
import {
  FPS,
  IDLE_OMEGA,
  RIGHT_HANDED,
  TUNE,
  assemble,
  idleLaw,
  mulberry32,
  pocketUnderBall,
  rawSpin,
  restFor,
  restingFrame,
  rotorAngle,
  rotorState,
  simulateSpin,
  type BallRest,
  type RotorLaw,
  type SpinAnimation,
  type SpinDir,
  type SpinEventKind,
  type SpinFrame,
} from './simulate';

const TAU = 2 * Math.PI;
/** Where the dealer's hand is, for these tests: any angle will do. */
const HAND = Math.PI / 2;

/** a − b wrapped into (−π, π]. */
const angleGap = (a: number, b: number) => {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? d - TAU : d;
};
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

/**
 * A session at the wheel: each spin starts from the rotor and the resting
 * ball the last one left, a settlement's worth of drift later.
 */
function session(kind: WheelKind, seed: number) {
  const rand = mulberry32(seed);
  let law: RotorLaw = idleLaw({ angle: rand() * TAU, omega: IDLE_OMEGA });
  let clock = 1 + rand() * 5;
  let rest: BallRest | null = null;
  return {
    spin(pocket: Pocket, dir: SpinDir): { anim: SpinAnimation; before: SpinFrame | null } {
      const rotorNow = rotorState(law, clock);
      const before = rest ? restingFrame(law, rest, clock) : null;
      const anim = simulateSpin(pocket, kind, { dir, releaseAngle: HAND, rotorNow, ballRest: rest }, Math.floor(rand() * 2 ** 32));
      law = anim.rotor;
      rest = anim.rest;
      clock = anim.times.rest + 2 + rand() * 8;
      return { anim, before };
    },
    fast(pocket: Pocket) {
      rest = restFor(pocket, kind, Math.floor(rand() * 2 ** 32));
      clock += 1 + rand() * 3;
    },
  };
}

describe('simulateSpin', () => {
  // The whole contract of the relabelling trick in one loop: every pocket on
  // every wheel, in both directions, each spin starting from where the last
  // one left the rotor and the ball. Landing on every pocket rather than
  // repeating one catches a relabel that only misbehaves for some offsets.
  it('lands on every pocket of every wheel, in both directions, and keeps every rule on the way', () => {
    const bad: string[] = [];
    let spins = 0;
    for (const kind of WHEEL_KINDS) {
      const { order } = wheelOf(kind);
      const table = session(kind, 20260926 + order.length);
      for (const dir of [RIGHT_HANDED, 1] as SpinDir[]) {
        for (const pocket of order) {
          const { anim, before } = table.spin(pocket, dir);
          spins++;
          const where = `${kind} ${dir > 0 ? 'anticlockwise' : 'clockwise'} ${pocket}`;
          const landed = pocketUnderBall(anim.frames[anim.restIndex], kind);
          if (landed !== pocket || anim.rest.pocket !== pocket) bad.push(`${where}: landed on ${landed}`);
          for (const p of auditSpin(anim).problems) bad.push(`${where}: ${p}`);
          // The ball is picked up from exactly where it was drawn resting, on exactly the rotor that was drawn.
          const f = anim.frames[0];
          if (before && (!anim.pickedUp || f.r !== before.r || f.theta !== before.theta || f.y !== before.y || f.rotor !== before.rotor)) {
            bad.push(`${where}: the ball or the rotor moved at SPIN`);
          }
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(spins).toBe(2 * (37 + 38 + 39));
  });

  it('picks the ball up from a pocket it was put in without a flight', () => {
    for (const kind of WHEEL_KINDS) {
      const { order } = wheelOf(kind);
      const table = session(kind, 77);
      const bad: string[] = [];
      for (let i = 0; i < 12; i++) {
        table.fast(order[(i * 7) % order.length]);
        const { anim, before } = table.spin(order[(i * 5) % order.length], (i % 2 ? 1 : -1) as SpinDir);
        bad.push(...auditSpin(anim).problems);
        if (JSON.stringify(anim.frames[0]) !== JSON.stringify(before)) bad.push(`${kind} ${i}: moved at SPIN`);
      }
      expect(bad).toEqual([]);
    }
  });

  it('relabels one flight to every pocket without touching the ball before it reaches the rotor', () => {
    for (const kind of WHEEL_KINDS) {
      const n = wheelOf(kind).size;
      const dq = pocketPitch(n);
      const raw = rawSpin(mulberry32(77), n, -1, 1.5);
      const opts = {
        rotorNow: { angle: 0.3, omega: 0.5 },
        ballRest: restFor(wheelOf(kind).order[3], kind, 9),
      };
      const reference = assemble(raw, wheelOf(kind).order[0], kind, opts);
      const offsets = new Set<number>();
      for (const pocket of wheelOf(kind).order) {
        const anim = assemble(raw, pocket, kind, opts);
        expect(pocketUnderBall(anim.frames[anim.restIndex], kind)).toBe(pocket);
        expect(anim.hitIndex).toBe(reference.hitIndex);
        expect(anim.frames.length).toBe(reference.frames.length);
        offsets.add(anim.stats.offset);
        // Before the drop the ball's flight is the same flight, bit for bit;
        // only the rotor under it is pushed differently, and not before the push.
        // After it the ball is where it was on the rotor, a whole number of pockets along.
        let before = 0;
        let rotorBeforePush = 0;
        let after = 0;
        let residue = 0;
        anim.frames.forEach((f, i) => {
          const g = reference.frames[i];
          if (i < anim.hitIndex) {
            before = Math.max(before, Math.abs(f.r - g.r) + Math.abs(f.theta - g.theta) + Math.abs(f.y - g.y));
            if (i <= anim.index.push) rotorBeforePush = Math.max(rotorBeforePush, Math.abs(f.rotor - g.rotor));
          } else {
            after = Math.max(after, Math.abs(f.r - g.r) + Math.abs(f.y - g.y));
            const d = (f.theta - f.rotor - (g.theta - g.rotor)) / dq;
            residue = Math.max(residue, Math.abs(d - Math.round(d)));
          }
        });
        expect({ before, rotorBeforePush, after, small: residue < 1e-9 }).toEqual({ before: 0, rotorBeforePush: 0, after: 0, small: true });
      }
      // One flight, every relabel used once.
      expect(offsets.size).toBe(n);
    }
  });

  it('spins the ball against the rotor: a right-handed dealer sends the ball clockwise and the rotor anticlockwise', () => {
    for (const dir of [RIGHT_HANDED, 1] as SpinDir[]) {
      const anim = simulateSpin(3, 'AMERICAN', { dir, releaseAngle: 0, rotorNow: { angle: 0, omega: IDLE_OMEGA } }, 11);
      const { release, leaveTrack, rest } = anim.index;
      expect(anim.rotor.sign).toBe(-dir);
      // Every frame on the track moves the ball its own way, and every frame from the release on turns the rotor the other.
      let ballAgainst = 0;
      let rotorAgainst = 0;
      for (let k = release + 1; k <= rest; k++) {
        if (k <= leaveTrack && Math.sign(anim.frames[k].theta - anim.frames[k - 1].theta) !== dir) ballAgainst++;
        if (Math.sign(anim.frames[k].rotor - anim.frames[k - 1].rotor) !== -dir) rotorAgainst++;
      }
      expect([ballAgainst, rotorAgainst]).toEqual([0, 0]);
    }
    expect(RIGHT_HANDED).toBe(-1);
  });

  it('replays exactly from its seed, and a different seed is a different spin', () => {
    const opts = { dir: RIGHT_HANDED, releaseAngle: HAND, rotorNow: { angle: 1, omega: 0.6 }, ballRest: restFor(17, 'AMERICAN', 3) };
    const a = simulateSpin(17, 'AMERICAN', opts, 123456789);
    const b = simulateSpin(17, 'AMERICAN', opts, 123456789);
    const c = simulateSpin(17, 'AMERICAN', opts, 123456790);
    expect(b).toEqual(a);
    expect(c.frames).not.toEqual(a.frames);
    expect(c.pocket).toBe(17);
  });

  it('draws no randomness of its own: the outcome and the seed are the only inputs', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      simulateSpin(0, 'EUROPEAN', { dir: 1, releaseAngle: 0, rotorNow: { angle: 0, omega: IDLE_OMEGA } }, 42);
      restFor(0, 'EUROPEAN', 42);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it('shows the ball at the release point when nobody knows where it was', () => {
    const anim = simulateSpin(5, 'EUROPEAN', { dir: 1, releaseAngle: 2, rotorNow: { angle: 0, omega: IDLE_OMEGA } }, 8);
    expect(anim.pickedUp).toBe(false);
    expect(anim.times.push).toBe(0);
    expect(anim.index.release).toBe(Math.round(TUNE.pushTime * FPS));
    expect(anim.events.some((e) => e.kind === 'pickup')).toBe(false);
    for (let k = 0; k <= anim.index.release; k++) {
      const f = anim.frames[k];
      expect(f.r).toBe(WHEEL.rTrack);
      expect(Math.abs(f.theta - 2)).toBeLessThanOrEqual(TUNE.launchJitter);
      expect(f.theta).toBe(anim.frames[anim.index.release].theta);
    }
    expect(auditSpin(anim).problems).toEqual([]);
  });

  it('takes the push and pickup it is given, on whole frames', () => {
    const ballRest = restFor(12, 'TRIPLE', 1);
    const anim = simulateSpin(12, 'TRIPLE', { dir: -1, releaseAngle: 0, rotorNow: { angle: 0, omega: -0.4 }, ballRest, pushTime: 1.0, pickupTime: 0.5 }, 5);
    expect(anim.index.push).toBe(30);
    expect(anim.index.release).toBe(90);
    expect(anim.times.release).toBeCloseTo(1.5, 12);
    expect(auditSpin(anim).problems).toEqual([]);

    const instant = simulateSpin(12, 'TRIPLE', { dir: 1, releaseAngle: 0, rotorNow: { angle: 0, omega: 0.4 }, pushTime: 0 }, 5);
    expect(instant.index.release).toBe(0);
    expect(auditSpin(instant).problems).toEqual([]);
  });

  it('refuses a pocket the wheel does not have, and inputs that are not numbers', () => {
    const rotorNow = { angle: 0, omega: IDLE_OMEGA };
    expect(() => simulateSpin(37, 'EUROPEAN', { dir: 1, releaseAngle: 0, rotorNow }, 1)).toThrow(/not on the european wheel/);
    expect(() => simulateSpin(0, 'EUROPEAN', { dir: 1, releaseAngle: Number.NaN, rotorNow }, 1)).toThrow(RangeError);
    expect(() => simulateSpin(0, 'EUROPEAN', { dir: 1, releaseAngle: 0, rotorNow: { angle: Infinity, omega: 0 } }, 1)).toThrow(RangeError);
    expect(() => simulateSpin(0, 'EUROPEAN', { dir: 0 as SpinDir, releaseAngle: 0, rotorNow }, 1)).toThrow(RangeError);
  });
});

describe('the spin a player watches', () => {
  // Two hundred spins from a fresh wheel each time, both directions.
  const spins: SpinAnimation[] = [];
  const rand = mulberry32(8675309);
  for (let i = 0; i < 200; i++) {
    const kind = WHEEL_KINDS[i % 3];
    const { order } = wheelOf(kind);
    spins.push(
      simulateSpin(
        order[Math.floor(rand() * order.length)],
        kind,
        { dir: (i % 2 ? 1 : -1) as SpinDir, releaseAngle: rand() * TAU, rotorNow: { angle: rand() * TAU, omega: (rand() - 0.5) * 2 }, ballRest: i % 4 ? restFor(0, kind, i) : null },
        Math.floor(rand() * 2 ** 32),
      ),
    );
  }

  it('is legal and about ten seconds long: four laps or more, "no more bets" in its window, over well before fourteen', () => {
    const flight = spins.map((a) => a.times.rest - a.times.release);
    expect(Math.min(...spins.map((a) => a.stats.laps))).toBeGreaterThanOrEqual(4);
    expect(mean(flight)).toBeGreaterThan(8.5);
    expect(mean(flight)).toBeLessThan(12);
    expect(Math.max(...flight)).toBeLessThan(14);
    for (const a of spins) {
      expect(a.times.noMoreBets).toBeGreaterThanOrEqual(a.times.release + 2);
      expect(a.times.noMoreBets).toBeLessThanOrEqual(a.times.leaveTrack - 1);
      // About three seconds before the ball leaves the track: two laps at its speed then.
      expect(a.times.leaveTrack - a.times.noMoreBets).toBeCloseTo(TUNE.noMoreBetsLead, 9);
    }
  });

  it('always ends by the ball running out of energy, never by a backstop', () => {
    expect(spins.filter((a) => a.stats.forcedSettle).length).toBe(0);
    expect(spins.flatMap((a) => auditSpin(a).problems)).toEqual([]);
  });

  it('scatters on the rotor as a real ball does: a handful of pockets, mostly forward, usually off a diamond', () => {
    const travelled = spins.map((a) => a.stats.pocketsTravelled);
    expect(mean(travelled.map(Math.abs))).toBeGreaterThan(3);
    expect(mean(travelled.map(Math.abs))).toBeLessThan(12);
    expect(travelled.filter((p) => p < 0).length / spins.length).toBeLessThan(0.1);
    expect(spins.filter((a) => a.stats.diamondHits > 0).length / spins.length).toBeGreaterThan(0.5);
  });

  it('gives the mixer something to play: a clack, a drop, a rattle and a rest on every spin', () => {
    const heard: SpinEventKind[] = ['release', 'noMoreBets', 'leaveTrack', 'diamond', 'drop', 'fret', 'floor', 'rest'];
    const bad: string[] = [];
    spins.forEach((a, i) => {
      const kinds = new Set(a.events.map((e) => e.kind));
      for (const k of heard) if (!kinds.has(k)) bad.push(`${i}: no ${k}`);
      const drop = a.events.find((e) => e.kind === 'drop');
      if (!drop || !(drop.level > 0) || drop.t !== a.times.hit) bad.push(`${i}: the drop is wrong`);
      if (a.events[a.events.length - 1].kind !== 'rest') bad.push(`${i}: something happens after the rest`);
    });
    expect(bad).toEqual([]);
  });

  it('is quick enough to run on the click', () => {
    // The median resists a neighbouring process stealing the CPU for one
    // spin; a real regression moves every spin, not one of them.
    const times: number[] = [];
    const r = mulberry32(5150);
    for (let i = 0; i < 21; i++) {
      const t0 = performance.now();
      simulateSpin(0, 'AMERICAN', { dir: -1, releaseAngle: 0, rotorNow: { angle: 0, omega: IDLE_OMEGA }, ballRest: restFor(0, 'AMERICAN', 1) }, Math.floor(r() * 2 ** 32));
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[10]).toBeLessThan(30);
  });
});

describe('the ball between spins', () => {
  it('puts a ball without a flight in its pocket, off-centre but never against a fret', () => {
    for (const kind of WHEEL_KINDS) {
      const { order } = wheelOf(kind);
      const n = order.length;
      const law = idleLaw({ angle: 0.7, omega: -IDLE_OMEGA });
      const bad: string[] = [];
      let widest = 0;
      order.forEach((pocket, i) => {
        const rest = restFor(pocket, kind, 1000 + i);
        if (rest.index !== i || rest.pocket !== pocket || Math.abs(rest.psi) > Math.PI) bad.push(`${pocket}: wrong rest`);
        widest = Math.max(widest, Math.abs(angleGap(rest.psi, -i * pocketPitch(n))) / pocketPitch(n));
        for (const t of [0, 3.3, 40]) if (pocketUnderBall(restingFrame(law, rest, t), kind) !== pocket) bad.push(`${pocket}: reads wrong at ${t}`);
      });
      expect(bad).toEqual([]);
      expect(widest).toBeLessThan(restBand(n));
      expect(restFor(order[5], kind, 1)).toEqual(restFor(order[5], kind, 1));
      expect(restFor(order[5], kind, 1).psi).not.toBe(restFor(order[5], kind, 2).psi);
    }
  });

  it('rides the rotor after it rests, carrying on from the last frame', () => {
    const anim = simulateSpin(26, 'EUROPEAN', { dir: -1, releaseAngle: 1, rotorNow: { angle: 0, omega: IDLE_OMEGA } }, 314159);
    const last = anim.frames[anim.restIndex];
    const next = restingFrame(anim.rotor, anim.rest, anim.restIndex / FPS);
    expect(next.rotor).toBe(last.rotor);
    expect(Math.abs(angleGap(next.theta, last.theta))).toBeLessThan(1e-9);
    // Ten seconds on, the rotor has turned and the ball has turned with it.
    const later = restingFrame(anim.rotor, anim.rest, anim.times.rest + 10);
    expect(later.rotor).toBe(rotorAngle(anim.rotor, anim.times.rest + 10));
    expect(pocketUnderBall(later, 'EUROPEAN')).toBe(26);
    expect(Math.abs(later.rotor - last.rotor)).toBeGreaterThan(1);
  });
});
