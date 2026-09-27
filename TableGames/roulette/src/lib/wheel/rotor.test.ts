/**
 * The rotor's law.
 *
 * A rotor is on screen all session, so the thing that must never happen is a
 * visible discontinuity: a jump in its angle, a lurch in its speed after the
 * release, a stop or a reversal while it drifts. These tests take laws the
 * way the physics makes them — idling either way, pushed from any angle to
 * any target — and walk each one through every joint.
 *
 * The loops gather what they find and assert once, so a failure names every
 * law that broke rather than the first, and the suite stays quick.
 */

import { describe, expect, it } from 'vitest';
import {
  IDLE_OMEGA,
  SETTLE_DECEL,
  idleLaw,
  rotorAngle,
  rotorOmega,
  rotorState,
  solvePush,
  spinDecel,
  type RotorLaw,
} from './rotor';
import { mulberry32 } from './simulate';

const TAU = 2 * Math.PI;

/** A law as the physics would solve it, from a seeded draw of everything it depends on. */
function drawLaw(rand: () => number): RotorLaw {
  const sign = rand() < 0.5 ? 1 : -1;
  const idle = (rand() < 0.5 ? 1 : -1) * (0.2 + rand() * 1.6);
  const tPush = rand() < 0.3 ? 0 : 0.8;
  const tRelease = tPush + 0.6;
  return solvePush({
    sign,
    now: { angle: (rand() - 0.5) * 200, omega: idle },
    tPush,
    tRelease,
    tHit: tRelease + 8 + rand() * 1.5,
    angleAtHit: rand() * TAU * 10 - 30,
    omegaHit: 1.3 + rand() * 0.7,
  });
}

/** a − b wrapped into (−π, π]. */
const angleGap = (a: number, b: number) => {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? d - TAU : d;
};

describe('the rotor', () => {
  it('starts exactly where it was, and reaches the angle and speed the physics asked for', () => {
    const rand = mulberry32(4242);
    const bad: string[] = [];
    let launchMin = Infinity;
    let launchMax = 0;
    for (let i = 0; i < 400; i++) {
      const sign = rand() < 0.5 ? 1 : -1;
      const now = { angle: (rand() - 0.5) * 100, omega: (rand() - 0.5) * 3 };
      const tRelease = 1.4;
      const tHit = tRelease + 7.5 + rand() * 2.5;
      const angleAtHit = (rand() - 0.5) * 40;
      const omegaHit = 1.3 + rand() * 0.7;
      const law = solvePush({ sign, now, tPush: 0.8, tRelease, tHit, angleAtHit, omegaHit });
      const least = Math.max(omegaHit + 0.01 * (tHit - tRelease), sign * now.omega + 0.3);
      const window = (4 * Math.PI) / (tHit - 0.8);

      if (rotorAngle(law, 0) !== now.angle || rotorOmega(law, 0) !== now.omega) bad.push(`${i}: moved at SPIN`);
      if (Math.abs(angleGap(rotorAngle(law, tHit), angleAtHit)) > 1e-9) bad.push(`${i}: wrong angle at the hit`);
      if (Math.abs(rotorOmega(law, tHit) - sign * omegaHit) > 1e-9) bad.push(`${i}: wrong speed at the hit`);
      // It slows through the spin, and a push never brakes it …
      if (spinDecel(law) < 0.01 - 1e-12) bad.push(`${i}: does not slow (${spinDecel(law)})`);
      if (law.omegaLaunch < sign * now.omega + 0.3 - 1e-9) bad.push(`${i}: the push brakes it`);
      // … and of the solutions that keep those rules it takes the slowest: a turn less would break one.
      if (law.omegaLaunch < least - 1e-9 || law.omegaLaunch - window >= least - 1e-9) bad.push(`${i}: not the slowest solution`);
      launchMin = Math.min(launchMin, law.omegaLaunch);
      launchMax = Math.max(launchMax, law.omegaLaunch);
    }
    expect(bad).toEqual([]);
    // A real dealer's range: a turn every 1.4 to 4.8 seconds.
    expect(launchMin).toBeGreaterThan(1.3);
    expect(launchMax).toBeLessThan(4.6);
  });

  it('never jumps: angle and speed are continuous across every joint', () => {
    const rand = mulberry32(99);
    let angleGapMax = 0;
    let speedGapMax = 0;
    for (let i = 0; i < 200; i++) {
      const law = drawLaw(rand);
      const floorAt = law.tHit + (law.omegaHit - Math.min(law.omegaHit, law.omegaIdle)) / law.settleDecel;
      for (const t of [law.tPush, law.tRelease, law.tHit, floorAt]) {
        const h = 1e-7;
        angleGapMax = Math.max(angleGapMax, Math.abs(rotorAngle(law, t + h) - rotorAngle(law, t - h)));
        // The speed too: the push is a smoothstep, so even the dealer's hand does not jerk it.
        speedGapMax = Math.max(speedGapMax, Math.abs(rotorOmega(law, t + h) - rotorOmega(law, t - h)));
      }
    }
    expect(angleGapMax).toBeLessThan(1e-5);
    expect(speedGapMax).toBeLessThan(1e-5);
  });

  it('turns at the speed it says it turns at', () => {
    const rand = mulberry32(7);
    let worst = 0;
    for (let i = 0; i < 100; i++) {
      const law = drawLaw(rand);
      for (let k = 0; k < 60; k++) {
        const t = rand() * (law.tHit + 30);
        const h = 1e-5;
        const numeric = (rotorAngle(law, t + h) - rotorAngle(law, t - h)) / (2 * h);
        worst = Math.max(worst, Math.abs(numeric - rotorOmega(law, t)));
      }
    }
    expect(worst).toBeLessThan(1e-4);
  });

  it('slows after the ball lands, down to the idle floor, and drifts there without stopping', () => {
    const rand = mulberry32(31337);
    const bad: string[] = [];
    for (let i = 0; i < 200; i++) {
      const law = drawLaw(rand);
      if (law.settleDecel < SETTLE_DECEL) bad.push(`${i}: drifts too long`);
      let last = Infinity;
      for (let t = law.tRelease; t < law.tHit + 60; t += 0.25) {
        const w = law.sign * rotorOmega(law, t);
        if (w > last + 1e-12) bad.push(`${i}: speeds up at ${t}`);
        if (w <= 0) bad.push(`${i}: stops at ${t}`);
        last = w;
      }
      // Within about fifteen seconds of the drop it is idling, and it idles for good.
      if (Math.abs(law.sign * rotorOmega(law, law.tHit + 15) - IDLE_OMEGA) > 1e-12) bad.push(`${i}: not idling`);
      const turned = law.sign * (rotorAngle(law, law.tHit + 110) - rotorAngle(law, law.tHit + 100));
      if (Math.abs(turned - IDLE_OMEGA * 10) > 1e-9) bad.push(`${i}: idles at the wrong speed`);
    }
    expect(bad).toEqual([]);
  });

  it('reads "now" as the state the next spin starts from', () => {
    const law = drawLaw(mulberry32(5));
    const t = law.tHit + 6.25;
    const now = rotorState(law, t);
    const next = solvePush({ sign: 1, now, tPush: 0.8, tRelease: 1.4, tHit: 10, angleAtHit: 0.5, omegaHit: 1.6 });
    expect(rotorAngle(next, 0)).toBe(rotorAngle(law, t));
    expect(rotorOmega(next, 0)).toBe(rotorOmega(law, t));
    // It coasts at that speed through the pickup, until the push.
    expect(rotorAngle(next, 0.8)).toBeCloseTo(now.angle + now.omega * 0.8, 12);
  });

  it('idles either way, and never speeds up a rotor that is already slower than idle', () => {
    const fast = idleLaw({ angle: 1, omega: -2 });
    expect(fast.sign).toBe(-1);
    expect(rotorAngle(fast, 0)).toBe(1);
    expect(rotorOmega(fast, 0)).toBe(-2);
    expect(rotorOmega(fast, 60)).toBeCloseTo(-IDLE_OMEGA, 12);

    const idle = idleLaw({ angle: 0, omega: IDLE_OMEGA });
    expect(rotorAngle(idle, 10)).toBeCloseTo(TAU, 12);

    const slow = idleLaw({ angle: 0, omega: 0.1 });
    expect(rotorOmega(slow, 50)).toBeCloseTo(0.1, 12);
    expect(rotorAngle(slow, 50)).toBeCloseTo(5, 12);

    const still = idleLaw({ angle: 2, omega: 0 });
    expect(rotorAngle(still, 30)).toBe(2);
  });

  it('turns a rotor idling the other way round in the push', () => {
    const law = solvePush({ sign: 1, now: { angle: 0, omega: -IDLE_OMEGA }, tPush: 0.8, tRelease: 1.4, tHit: 10, angleAtHit: 2, omegaHit: 1.5 });
    expect(rotorOmega(law, 0.8)).toBeCloseTo(-IDLE_OMEGA, 12);
    expect(rotorOmega(law, 1.4)).toBeCloseTo(law.omegaLaunch, 12);
    // Through zero, smoothly, once.
    let crossings = 0;
    for (let t = 0.8; t < 1.4; t += 0.01) if (Math.sign(rotorOmega(law, t)) !== Math.sign(rotorOmega(law, t + 0.01))) crossings++;
    expect(crossings).toBe(1);
  });

  it('pushes instantly when the push takes no time, without moving the rotor', () => {
    const now = { angle: 3, omega: 0.5 };
    const law = solvePush({ sign: 1, now, tPush: 0, tRelease: 0, tHit: 9, angleAtHit: 1, omegaHit: 1.7 });
    expect(rotorAngle(law, 0)).toBe(3);
    expect(Math.abs(angleGap(rotorAngle(law, 9), 1))).toBeLessThan(1e-9);
    expect(Math.abs(rotorAngle(law, 1e-6) - 3)).toBeLessThan(1e-5);
  });
});
