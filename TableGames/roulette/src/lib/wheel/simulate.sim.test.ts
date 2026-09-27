/**
 * The ball, measured.
 *
 * Thousands of spins on each wheel, played the way a session plays them: the
 * rotor carried from one spin to the next, the ball picked up from the pocket
 * it last rested in, the direction alternated as a European-trained dealer
 * does, and every so often a spin that is not animated at all (FAST), after
 * which the ball has to be picked up from where `restFor` put it. Every spin
 * is audited frame by frame, and the flight's figures — how long, how many
 * laps, how far the ball scatters on the rotor — are printed and held to a
 * real casino wheel's.
 *
 * The outcome's fairness is not measured here: the pocket is the session
 * RNG's, drawn before the physics runs, and the engine's own stats suite
 * tests that draw. What this measures is that the physics lands where it is
 * told to, every time, and looks like a wheel while it does.
 *
 *     pnpm run test:stats
 */

import { describe, expect, it } from 'vitest';
import type { Pocket, WheelKind } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';
import { auditSpin } from './audit';
import {
  IDLE_OMEGA,
  RIGHT_HANDED,
  idleLaw,
  mulberry32,
  restFor,
  rotorState,
  simulateSpin,
  spinDecel,
  type BallRest,
  type RotorLaw,
  type SpinAnimation,
  type SpinDir,
} from './simulate';

const TAU = 2 * Math.PI;

interface Tally {
  spins: number;
  problems: string[];
  metrics: Record<string, number[]>;
  leaveSectors: number[];
  backward: number;
  withDiamond: number;
  vertical: number;
  horizontal: number;
  maxStep: { r: number; theta: number; y: number; rotor: number };
  ms: number[];
}

function play(kind: WheelKind, spins: number, seed: number): Tally {
  const wheel = wheelOf(kind);
  const rand = mulberry32(seed);
  const tally: Tally = {
    spins: 0,
    problems: [],
    metrics: {},
    leaveSectors: new Array(16).fill(0),
    backward: 0,
    withDiamond: 0,
    vertical: 0,
    horizontal: 0,
    maxStep: { r: 0, theta: 0, y: 0, rotor: 0 },
    ms: [],
  };
  const push = (name: string, v: number) => (tally.metrics[name] ??= []).push(v);

  let law: RotorLaw = idleLaw({ angle: rand() * TAU, omega: IDLE_OMEGA });
  let clock = 2 + rand() * 4;
  let rest: BallRest | null = null;
  let dir: SpinDir = RIGHT_HANDED;

  for (let i = 0; i < spins; i++) {
    // Every pocket in turn, so each is landed on the same number of times.
    const pocket: Pocket = wheel.order[i % wheel.size];
    const physicsSeed = Math.floor(rand() * 2 ** 32);
    if (i % 25 === 24) {
      // A FAST spin: no flight, the ball appears in its pocket and the rotor drifts on.
      rest = restFor(pocket, kind, physicsSeed);
      clock += 2 + rand() * 3;
      continue;
    }
    const rotorNow = rotorState(law, clock);
    const t0 = performance.now();
    const anim: SpinAnimation = simulateSpin(pocket, kind, { dir, releaseAngle: Math.PI / 2, rotorNow, ballRest: rest }, physicsSeed);
    tally.ms.push(performance.now() - t0);
    tally.spins++;

    if (anim.frames[0].rotor !== rotorNow.angle) tally.problems.push(`spin ${i}: the rotor jumped at SPIN`);
    const audit = auditSpin(anim);
    for (const p of audit.problems) tally.problems.push(`${kind} spin ${i} (pocket ${pocket}, seed ${physicsSeed}): ${p}`);
    for (const k of ['r', 'theta', 'y', 'rotor'] as const) tally.maxStep[k] = Math.max(tally.maxStep[k], audit.maxStep[k]);

    const { times, stats } = anim;
    push('release → leaves track (s)', times.leaveTrack - times.release);
    push('laps on the track', stats.laps);
    push('release → no more bets (s)', times.noMoreBets - times.release);
    push('laps after no more bets', audit.lapsAfterNoMoreBets);
    push('leaves track → drop (s)', times.hit - times.leaveTrack);
    push('drop → rest (s)', times.rest - times.hit);
    push('release → rest (s)', times.rest - times.release);
    push('SPIN → rest (s)', times.rest);
    push('highest the ball goes (m)', audit.maxY);
    push('diamond hits', stats.diamondHits);
    push('fret hits', stats.fretHits);
    push('floor bounces', stats.floorHits);
    push('pockets travelled on the rotor', Math.abs(stats.pocketsTravelled));
    push('speed rel. rotor at the drop (m/s)', stats.relativeSpeed);
    push('rotor launch speed (rad/s)', anim.rotor.omegaLaunch);
    push('rotor spin decel (rad/s²)', spinDecel(anim.rotor));
    if (stats.pocketsTravelled < 0) tally.backward++;
    if (stats.diamondHits > 0) tally.withDiamond++;
    for (const e of anim.events) {
      if (e.kind === 'diamond') {
        if (e.diamond?.vertical) tally.vertical++;
        else tally.horizontal++;
      }
    }
    tally.leaveSectors[Math.min(15, Math.floor((audit.leaveAngle / TAU) * 16))]++;

    // The next spin starts where this one leaves the wheel, a settlement later.
    law = anim.rotor;
    rest = anim.rest;
    clock = times.rest + 3 + rand() * 7;
    dir = -dir as SpinDir;
  }
  return tally;
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];

function report(kind: WheelKind, t: Tally): void {
  const lines = [`\n${kind}: ${t.spins} spins`];
  for (const [name, a] of Object.entries(t.metrics)) {
    const f = (x: number) => x.toFixed(name.includes('decel') ? 3 : 2).padStart(7);
    lines.push(`  ${name.padEnd(36)} mean ${f(mean(a))}  p5 ${f(pct(a, 0.05))}  p50 ${f(pct(a, 0.5))}  p95 ${f(pct(a, 0.95))}  min ${f(Math.min(...a))}  max ${f(Math.max(...a))}`);
  }
  const expected = t.spins / 16;
  const chi2 = t.leaveSectors.reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
  lines.push(`  diamonds vertical/horizontal ${t.vertical}/${t.horizontal}; spins with a diamond ${((100 * t.withDiamond) / t.spins).toFixed(1)}%; ends behind its contact point ${((100 * t.backward) / t.spins).toFixed(1)}%`);
  lines.push(`  leave-track angle in 16 sectors: χ² ${chi2.toFixed(1)} (df 15; p = 0.01 at 30.6)`);
  lines.push(`  largest per-frame step: r ${(t.maxStep.r * 1000).toFixed(1)} mm, θ ${t.maxStep.theta.toFixed(3)} rad, y ${(t.maxStep.y * 1000).toFixed(1)} mm, rotor ${t.maxStep.rotor.toFixed(3)} rad`);
  lines.push(`  ms per spin: median ${pct(t.ms, 0.5).toFixed(2)}, p95 ${pct(t.ms, 0.95).toFixed(2)}`);
  console.log(lines.join('\n'));
}

describe('the ball over thousands of spins', () => {
  const plan: Array<[WheelKind, number, number]> = [
    ['AMERICAN', 1900, 20260926],
    ['EUROPEAN', 1100, 1937],
    ['TRIPLE', 1100, 2016],
  ];

  for (const [kind, spins, seed] of plan) {
    it(`lands, keeps to the wheel and plays like one on the ${kind.toLowerCase()} wheel`, () => {
      const t = play(kind, spins, seed);
      report(kind, t);

      // Every spin keeps every rule the audit knows; the first few failures are printed if not.
      expect(t.problems.slice(0, 10)).toEqual([]);

      const m = t.metrics;
      // Legal and watchable: at least four laps, about ten seconds from release to rest, never more than fourteen.
      expect(Math.min(...m['laps on the track'])).toBeGreaterThanOrEqual(4);
      expect(mean(m['release → rest (s)'])).toBeGreaterThan(8.5);
      expect(mean(m['release → rest (s)'])).toBeLessThan(12);
      expect(Math.max(...m['release → rest (s)'])).toBeLessThan(14);
      // "No more bets" a lap or two before the drop, as Thorp heard it called.
      expect(mean(m['laps after no more bets'])).toBeGreaterThan(1);
      expect(mean(m['laps after no more bets'])).toBeLessThan(3);

      // The flight looks like a wheel's: the ball leaves the track anywhere,
      // scatters a handful of pockets, mostly forward, and usually meets a diamond.
      const expected = t.spins / 16;
      const chi2 = t.leaveSectors.reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
      expect(chi2).toBeLessThan(30.6);
      const scatter = mean(m['pockets travelled on the rotor']);
      expect(scatter).toBeGreaterThan(3);
      expect(scatter).toBeLessThan(12);
      expect(t.backward / t.spins).toBeLessThan(0.1);
      expect(t.withDiamond / t.spins).toBeGreaterThan(0.5);

      // The push stays in a real dealer's range.
      expect(Math.min(...m['rotor launch speed (rad/s)'])).toBeGreaterThan(1);
      expect(Math.max(...m['rotor launch speed (rad/s)'])).toBeLessThan(4.5);
    });
  }
});
