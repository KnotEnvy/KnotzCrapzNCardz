/**
 * The wheel's shape, and the one convention the physics and the renderer must
 * share.
 *
 * The first half pins the surfaces: that the ball can sit on them, that they
 * meet where they should, and that a pocket is wide enough for the physics'
 * claim that a resting ball is never ambiguous. The second half is the
 * roulette counterpart of craps' die-convention test. Nothing type-checks
 * that the pocket the physics lands on and the pocket the 3D wheel paints
 * under the ball carry the same number; if they drift, every spin shows one
 * number and pays another — a silent, green-build bug. These tests are what
 * stands between the two.
 */

import { describe, expect, it } from 'vitest';
import { DOUBLE_ZERO, TRIPLE_ZERO, WHEEL_KINDS } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';
import {
  FURNITURE,
  WHEEL,
  bowlProfile,
  coneProfile,
  criticalOmega,
  diamondSeat,
  fretAngle,
  indexAt,
  latheU,
  pocketAngle,
  pocketAngles,
  pocketPitch,
  restBand,
  rotorFloor,
  rotorProfile,
  statorBallY,
  statorH,
  statorProfile,
  statorSlope,
  surfaceBallY,
  turretProfile,
  worldXZ,
} from './geometry';

const TAU = 2 * Math.PI;
/** a − b wrapped into (−π, π]. */
const angleGap = (a: number, b: number) => {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? d - TAU : d;
};

describe('the bowl and the rotor', () => {
  it('is one smooth track from the wall to the lip, steepening inward', () => {
    expect(statorH(WHEEL.rTrack)).toBeCloseTo(WHEEL.hTrack, 12);
    expect(Math.atan(statorSlope(WHEEL.rTrack)) / (Math.PI / 180)).toBeCloseTo(20, 6);
    const bad: string[] = [];
    let lastSlope = 0;
    for (let r = WHEEL.rWall; r >= WHEEL.rStatorIn; r -= 0.001) {
      // Continuous and descending: a millimetre inward is less than a millimetre down.
      const dh = statorH(r) - statorH(r - 0.001);
      if (!(dh > 0 && dh < 0.001)) bad.push(`${r}: step ${dh}`);
      if (statorSlope(r) < lastSlope - 1e-12) bad.push(`${r}: flattens`);
      lastSlope = statorSlope(r);
      // The slope function is the height's derivative.
      const numeric = (statorH(r + 1e-6) - statorH(r - 1e-6)) / 2e-6;
      if (Math.abs(numeric - statorSlope(r)) > 1e-5) bad.push(`${r}: slope ${statorSlope(r)} but the height rises ${numeric}`);
    }
    expect(bad).toEqual([]);
    expect(Math.atan(statorSlope(WHEEL.rRotor)) / (Math.PI / 180)).toBeCloseTo(28.6, 1);
  });

  it('stands the riding ball below the top of the back wall', () => {
    expect(statorBallY(WHEEL.rTrack) + WHEEL.ballR).toBeLessThan(WHEEL.wallTopY);
    expect(WHEEL.rTrack + WHEEL.ballR).toBeCloseTo(WHEEL.rWall, 12);
    // The ball's weight holds it to the wall until it is slower than a lap every two seconds.
    expect(criticalOmega()).toBeCloseTo(3.109, 3);
  });

  it('steps down from the bowl onto the number ring, and the ring down into the pockets', () => {
    expect(rotorFloor(WHEEL.rRotor)).toBeCloseTo(statorH(WHEEL.rRotor) - WHEEL.ringDrop, 12);
    expect(rotorFloor(WHEEL.rPocketOut + 1e-9)).toBeCloseTo(WHEEL.fretH + WHEEL.ringAboveFret, 6);
    expect(rotorFloor(WHEEL.rPocketOut)).toBe(0);
    expect(rotorFloor(WHEEL.rRest)).toBe(0);
    // The surface under the ball is the bowl outside the rotor's edge and the rotor inside it.
    expect(surfaceBallY(WHEEL.rRotor + 1e-6)).toBeCloseTo(statorBallY(WHEEL.rRotor), 5);
    expect(surfaceBallY(WHEEL.rRest)).toBe(WHEEL.ballR);
  });

  it('makes every pocket wide enough that a resting ball is never on a fret', () => {
    for (const kind of WHEEL_KINDS) {
      const n = wheelOf(kind).size;
      // The ball can only ever touch one fret at a time.
      expect(WHEEL.rRest * pocketPitch(n)).toBeGreaterThan(2 * (WHEEL.ballR + WHEEL.fretC));
      expect(restBand(n)).toBeGreaterThan(0.1);
      expect(restBand(n)).toBeLessThan(0.5);
    }
    expect(restBand(38)).toBeCloseTo(0.163, 3);
  });

  it('seats the diamonds on the apron at 45° intervals, alternating radial and tangential', () => {
    const seats = Array.from({ length: WHEEL.diamondCount }, (_, i) => diamondSeat(i));
    seats.forEach((s, i) => {
      expect(s.y).toBeCloseTo(statorH(WHEEL.rDiamond), 12);
      expect(s.vertical).toBe(i % 2 === 0);
      if (i > 0) expect(s.angle - seats[i - 1].angle).toBeCloseTo(Math.PI / 4, 12);
    });
    expect(seats[0].angle).toBeCloseTo(Math.PI / 8, 12);
    expect(seats[0].tilt / (Math.PI / 180)).toBeCloseTo(25.6, 1);
  });

  it('gives the lathe profiles outer to inner, meeting each other without a seam', () => {
    for (const profile of [statorProfile(), bowlProfile(), rotorProfile(), coneProfile()]) {
      for (let i = 1; i < profile.length; i++) expect(profile[i][0]).toBeLessThanOrEqual(profile[i - 1][0]);
      for (const [r, y] of profile) expect(Number.isFinite(r) && Number.isFinite(y)).toBe(true);
    }
    // The turret climbs.
    const turret = turretProfile();
    for (let i = 1; i < turret.length; i++) expect(turret[i][1]).toBeGreaterThan(turret[i - 1][1]);
    const bowl = bowlProfile();
    const track = statorProfile();
    expect(bowl[bowl.length - 1]).toEqual(track[0]);
    expect(track[0][0]).toBe(WHEEL.rWall);
    // The track's last point sits just under the number ring's outer edge.
    const lip = track[track.length - 1];
    expect(lip[0]).toBeLessThan(WHEEL.rStatorIn);
    expect(lip[1]).toBeCloseTo(rotorFloor(WHEEL.rRotor), 3);
    // The cone starts at the inner pocket wall and ends under the turret.
    const cone = coneProfile();
    expect(cone[0]).toEqual([WHEEL.rPocketIn, 0]);
    expect(cone[cone.length - 1][0]).toBeCloseTo(FURNITURE.coneTopR, 12);
    expect(cone[cone.length - 1][1]).toBeCloseTo(FURNITURE.coneTopY, 12);
    expect(turretProfile()[turretProfile().length - 1][0]).toBe(0);
  });
});

describe('the wheel the physics and the renderer agree on', () => {
  it('reads every wheel clockwise from 0 in the regulator order', () => {
    for (const kind of WHEEL_KINDS) {
      const { order } = wheelOf(kind);
      const angles = pocketAngles(kind);
      expect(angles.map((a) => a.pocket)).toEqual([...order]);
      // Sweep clockwise (decreasing angle) from 0's pocket and read the numbers as they pass.
      const zero = angles[0].angle;
      const swept = [...angles].sort((a, b) => ((zero - a.angle + TAU) % TAU) - ((zero - b.angle + TAU) % TAU));
      expect(swept.map((a) => a.pocket)).toEqual([...order]);
      // And every angle reads back as its own pocket.
      expect(angles.map((a) => indexAt(a.angle, order.length))).toEqual(order.map((_, i) => i));
    }
  });

  it('puts 00 exactly opposite 0 on the double-zero wheel, and 000 between them and 0 on the triple', () => {
    const american = pocketAngles('AMERICAN');
    const at = (p: number) => american.find((a) => a.pocket === p)!.angle;
    expect(Math.abs(angleGap(at(DOUBLE_ZERO), at(0)))).toBeCloseTo(Math.PI, 12);
    // Both neighbours of 0 are black (2 and 28) and both of 00 are red (1 and 27).
    const n = american.length;
    const beside = (p: number) => [american[(american.findIndex((a) => a.pocket === p) + n - 1) % n].pocket, american[(american.findIndex((a) => a.pocket === p) + 1) % n].pocket];
    expect(beside(0).sort((a, b) => a - b)).toEqual([2, 28]);
    expect(beside(DOUBLE_ZERO).sort((a, b) => a - b)).toEqual([1, 27]);

    const triple = pocketAngles('TRIPLE');
    expect(triple.slice(0, 3).map((a) => a.pocket)).toEqual([0, TRIPLE_ZERO, DOUBLE_ZERO]);
  });

  it('puts every fret halfway between its pockets', () => {
    const bad: string[] = [];
    for (const n of [37, 38, 39]) {
      for (let i = 0; i < n; i++) {
        if (Math.abs(angleGap(fretAngle(i, n), pocketAngle(i, n)) + Math.PI / n) > 1e-12) bad.push(`${n}/${i}: fret before`);
        if (Math.abs(angleGap(pocketAngle(i + 1, n), fretAngle(i, n)) + Math.PI / n) > 1e-12) bad.push(`${n}/${i}: fret after`);
        // Exactly on a fret line the pocket is a coin toss; a hair either side it is not.
        if (indexAt(fretAngle(i, n) + 1e-9, n) !== i || indexAt(fretAngle(i, n) - 1e-9, n) !== (i + 1) % n) bad.push(`${n}/${i}: reads across the fret`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('maps angles onto three.js the way a rotor group turns', () => {
    // A group with rotation.y = φ turns (x, z) = (r cos θ, −r sin θ) into the point at θ + φ.
    const r = 0.25;
    for (const [theta, phi] of [
      [0.3, 1.1],
      [-2.0, 0.4],
      [3.0, -1.7],
    ]) {
      const { x, z } = worldXZ(r, theta);
      // three's rotation about +y: x' = x cos φ + z sin φ, z' = −x sin φ + z cos φ.
      const xr = x * Math.cos(phi) + z * Math.sin(phi);
      const zr = -x * Math.sin(phi) + z * Math.cos(phi);
      const want = worldXZ(r, theta + phi);
      expect(xr).toBeCloseTo(want.x, 12);
      expect(zr).toBeCloseTo(want.z, 12);
    }
  });

  it("lays pocket i's cell on the number ring's texture at u = ¼ − i/N", () => {
    let worst = 0;
    for (const n of [37, 38, 39]) {
      for (let i = 0; i < n; i++) {
        const u = latheU(pocketAngle(i, n));
        const want = (((0.25 - i / n) % 1) + 1) % 1;
        worst = Math.max(worst, Math.min(Math.abs(u - want), 1 - Math.abs(u - want)));
      }
    }
    expect(worst).toBeLessThan(1e-12);
    // three's LatheGeometry puts a vertex at (x sin φ, y, x cos φ) with u = φ/2π; at u the angle is θ = 2πu − π/2.
    for (const theta of [0, 1, -2.5]) {
      const phi = latheU(theta) * TAU;
      const r = 0.2;
      const { x, z } = worldXZ(r, theta);
      expect(r * Math.sin(phi)).toBeCloseTo(x, 12);
      expect(r * Math.cos(phi)).toBeCloseTo(z, 12);
    }
  });
});
