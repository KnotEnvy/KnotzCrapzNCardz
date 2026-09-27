/**
 * The wheel you watch against the wheel the engine pays on.
 *
 * Craps learned that a renderer and a simulator can disagree about which face
 * is up and still build, type-check and lint clean: nothing but a test ties
 * them. The roulette version of that is the number ring. The painter lays the
 * ring out from `ringCells`; these tests read it back the way a player would —
 * clockwise from zero, at the angle the ball is lying at — and require the
 * sequence to be `wheelOf(kind).order` and the number under a settled ball to
 * be the pocket the RNG drew. They also hold the playback to the physics'
 * frames and to the rule that the picture never shows a result before the
 * ball has come to rest.
 *
 * three.js cannot load here, so the stage's pure half (`model.ts`) is what is
 * tested; the stage hands these same numbers to three unchanged.
 */

import { describe, expect, it } from 'vitest';
import { TRIPLE_ZERO, WHEEL_KINDS, type WheelKind } from '@/lib/engine/types';
import { colourOf, pocketLabel, wheelOf } from '@/lib/engine/wheel';
import { WHEEL, fretAngle, indexAt, latheU, pocketAngle, statorSlope, surfaceBallY } from '@/lib/wheel/geometry';
import {
  FPS,
  IDLE_OMEGA,
  RIGHT_HANDED,
  idleLaw,
  pocketUnderBall,
  restFor,
  restingFrame,
  rotorAngle,
  rotorState,
  simulateSpin,
  type SpinAnimation,
} from '@/lib/wheel/simulate';
import {
  CLOSE_UP_IN,
  CLOSE_UP_OUT,
  DEALER_ANGLE,
  FILL,
  FOV,
  PITCH_CLOSE,
  PITCH_REST,
  RIM_PROUD,
  TABLE_Y,
  TARGET_Y,
  UNIT,
  cameraPose,
  cellAtU,
  cellSpan,
  closeUpTransition,
  contactOf,
  cubicBezier,
  poseAt,
  restTransformFor,
  ringCells,
  tweenAt,
  type BallPose,
} from './model';

const TAU = 2 * Math.PI;
const wrapU = (u: number) => u - Math.floor(u);
/** a − b wrapped into (−π, π]. */
const angleGap = (a: number, b: number) => {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? d - TAU : d;
};

/** What a player reads on the ring under a ball at world angle θ with the rotor at φ. */
function numberUnder(kind: WheelKind, theta: number, rotor: number) {
  return cellAtU(ringCells(kind), latheU(theta - rotor)).pocket;
}

function spinOn(kind: WheelKind, pocket: number, seed: number, dir: 1 | -1 = RIGHT_HANDED): SpinAnimation {
  const law = idleLaw({ angle: 0.7, omega: IDLE_OMEGA });
  return simulateSpin(pocket, kind, { dir, releaseAngle: DEALER_ANGLE, rotorNow: rotorState(law, 3.2) }, seed);
}

describe('the number ring against the wheel order', () => {
  it.each(WHEEL_KINDS)('%s: one cell per pocket, in wheel order, in the right colour and print', (kind) => {
    const { order } = wheelOf(kind);
    const cells = ringCells(kind);
    expect(cells.map((c) => c.pocket)).toEqual([...order]);
    expect(cells.map((c) => c.index)).toEqual(order.map((_, i) => i));
    for (const cell of cells) {
      expect(cell.colour).toBe(colourOf(cell.pocket));
      if (cell.logo) expect(cell.label).toBe('');
      else expect(cell.label).toBe(pocketLabel(cell.pocket));
    }
    const logos = cells.filter((c) => c.logo).map((c) => c.pocket);
    expect(logos).toEqual(kind === 'TRIPLE' ? [TRIPLE_ZERO] : []);
  });

  it.each(WHEEL_KINDS)('%s reads clockwise from zero exactly as the regulator lists it', (kind) => {
    const { order } = wheelOf(kind);
    const n = order.length;
    const cells = ringCells(kind);
    // Seen from above, clockwise is decreasing u on a lathe. Step round from
    // the zero's cell, reading at the centre and near both edges of each cell.
    const start = cells[0].u;
    for (const at of [0, 0.3, -0.3, 0.45, -0.45]) {
      const read = Array.from({ length: n }, (_, k) => cellAtU(cells, wrapU(start - (k + at) / n)).pocket);
      expect(read).toEqual([...order]);
    }
  });

  it.each(WHEEL_KINDS)('%s: the painted cells tile the ring with no gap and no overlap, on the frets', (kind) => {
    const cells = ringCells(kind);
    const n = cells.length;
    const W = 4096;
    const spans = cells.map((c) => cellSpan(c, n, W));
    for (let i = 0; i < n; i++) {
      // Each cell's clockwise edge is the next cell's anticlockwise edge…
      const next = spans[(i + 1) % n];
      expect(Math.abs(wrapU((spans[i].x0 - next.x1) / W + 0.5) - 0.5)).toBeLessThan(1e-12);
      // …and both sit exactly over the physics' fret between them.
      expect(Math.abs(wrapU(spans[i].x0 / W - latheU(fretAngle(i, n)) + 0.5) - 0.5)).toBeLessThan(1e-12);
      expect(spans[i].x1 - spans[i].x0).toBeCloseTo(W / n, 9);
    }
  });

  it.each(WHEEL_KINDS)('%s: the number under a ball lying in pocket i is order[i], at any rotor angle', (kind) => {
    const { order } = wheelOf(kind);
    const n = order.length;
    const wrong: string[] = [];
    for (const rotor of [0, 1.234, -5.5, 40.1]) {
      for (let i = 0; i < n; i++) {
        // Anywhere inside the pocket a ball can lie, not just its centre.
        for (const off of [0, 0.3, -0.3]) {
          const theta = rotor + pocketAngle(i + off, n);
          const read = numberUnder(kind, theta, rotor);
          const physics = pocketUnderBall({ r: WHEEL.rRest, theta, y: WHEEL.ballR, rotor }, kind);
          if (read !== order[i] || physics !== order[i] || indexAt(theta - rotor, n) !== i) {
            wrong.push(`${kind} rotor ${rotor} pocket ${i}${off ? ` offset ${off}` : ''}: ring ${read}, physics ${physics}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the double-zero ring puts 00 opposite 0, with 2 and 28 beside the 0', () => {
    const cells = ringCells('AMERICAN');
    const zero = cells.find((c) => c.pocket === 0)!;
    const dz = cells.find((c) => c.label === '00')!;
    expect(Math.abs(wrapU(zero.u - dz.u) - 0.5)).toBeLessThan(1e-12);
    // Clockwise (u decreasing) from 0 comes 28; anticlockwise, 2.
    expect(cellAtU(cells, wrapU(zero.u - 1 / 38)).pocket).toBe(28);
    expect(cellAtU(cells, wrapU(zero.u + 1 / 38)).pocket).toBe(2);
  });
});

describe('a real spin, read off the ring', () => {
  it.each(WHEEL_KINDS)('%s: every settled ball lies on the number the RNG drew', (kind) => {
    const { order } = wheelOf(kind);
    const wrong: string[] = [];
    // A spread of pockets and seeds in both directions; each spin is ~1 ms.
    for (let k = 0; k < 24; k++) {
      const pocket = order[(k * 7) % order.length];
      const anim = spinOn(kind, pocket, 1000 + k * 7919, k % 2 === 0 ? -1 : 1);
      const atRest = poseAt({ law: anim.rotor, rest: anim.rest, spin: anim }, anim.restIndex / FPS);
      const later = poseAt({ law: anim.rotor, rest: anim.rest, spin: anim }, anim.restIndex / FPS + 30);
      for (const pose of [atRest, later]) {
        if (!pose.ball) wrong.push(`${kind} ${pocket}: no ball`);
        else if (numberUnder(kind, pose.ball.theta, pose.rotor) !== pocket) {
          wrong.push(`${kind} ${pocket}: read ${numberUnder(kind, pose.ball.theta, pose.rotor)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('playback', () => {
  const anim = spinOn('AMERICAN', 17, 424242);
  const law = anim.rotor;
  // A resting ball in a different pocket, as a store that set `rest` at SPIN would pass.
  const decoy = restFor(8, 'AMERICAN', 5);

  it('plays the recorded frames exactly on the frame grid, and the rotor on its law', () => {
    let worst = 0;
    for (let k = 0; k < anim.restIndex; k += 7) {
      const pose = poseAt({ law, rest: decoy, spin: anim }, k / FPS);
      const f = anim.frames[k];
      expect(pose.flying).toBe(true);
      worst = Math.max(worst, Math.abs(pose.ball!.r - f.r), Math.abs(pose.ball!.y - f.y), Math.abs(angleGap(pose.ball!.theta, f.theta)));
      expect(pose.rotor).toBeCloseTo(rotorAngle(law, k / FPS), 12);
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('between frames, draws the ball between them, never outside', () => {
    for (let k = 0; k < anim.restIndex - 1; k += 11) {
      const pose = poseAt({ law, rest: null, spin: anim }, (k + 0.5) / FPS);
      const a = anim.frames[k];
      const b = anim.frames[k + 1];
      expect(pose.ball!.r).toBeGreaterThanOrEqual(Math.min(a.r, b.r) - 1e-12);
      expect(pose.ball!.r).toBeLessThanOrEqual(Math.max(a.r, b.r) + 1e-12);
      expect(Math.abs(angleGap(pose.ball!.theta, (a.theta + b.theta) / 2))).toBeLessThan(0.02);
    }
  });

  it('never shows where the ball will rest before it rests', () => {
    // Up to the last frame the ball comes from the flight, not from `rest`,
    // whichever pocket `rest` names.
    const before = poseAt({ law, rest: decoy, spin: anim }, anim.restIndex / FPS - 1e-6);
    expect(before.flying).toBe(true);
    expect(numberUnder('AMERICAN', before.ball!.theta, before.rotor)).toBe(17);
    const start = poseAt({ law, rest: decoy, spin: anim }, 0);
    expect(start.ball!.r).toBeCloseTo(anim.frames[0].r, 12);
  });

  it('hands over from the flight to the resting ball without a jump', () => {
    const tEnd = anim.restIndex / FPS;
    const flight = poseAt({ law, rest: null, spin: anim }, tEnd - 1e-9);
    const resting = poseAt({ law, rest: anim.rest, spin: anim }, tEnd);
    expect(resting.flying).toBe(false);
    expect(Math.abs(angleGap(resting.ball!.theta, flight.ball!.theta))).toBeLessThan(1e-6);
    expect(Math.abs(resting.ball!.r - flight.ball!.r)).toBeLessThan(1e-6);
    expect(Math.abs(resting.ball!.y - flight.ball!.y)).toBeLessThan(1e-6);
    // And the resting ball is the physics' own resting frame.
    const frame = restingFrame(law, anim.rest, tEnd + 12);
    const later = poseAt({ law, rest: anim.rest, spin: null }, tEnd + 12);
    expect(later.ball).toEqual({ r: frame.r, theta: frame.theta, y: frame.y });
  });

  it('starts the next spin from exactly where the resting ball was drawn', () => {
    const since = 7.5;
    const next = simulateSpin(
      31,
      'AMERICAN',
      { dir: RIGHT_HANDED, releaseAngle: DEALER_ANGLE, rotorNow: rotorState(law, anim.restIndex / FPS + since), ballRest: anim.rest },
      99,
    );
    const was = poseAt({ law, rest: anim.rest, spin: anim }, anim.restIndex / FPS + since);
    const now = poseAt({ law: next.rotor, rest: next.rest, spin: next }, 0);
    expect(Math.abs(angleGap(now.ball!.theta, was.ball!.theta))).toBeLessThan(1e-9);
    expect(Math.abs(angleGap(now.rotor, was.rotor))).toBeLessThan(1e-9);
  });

  it('draws no ball on an empty wheel, and the idle rotor turning', () => {
    const idle = idleLaw({ angle: 0, omega: IDLE_OMEGA });
    const pose = poseAt({ law: idle, rest: null, spin: null }, 4);
    expect(pose.ball).toBeNull();
    expect(pose.rotor).toBeCloseTo(4 * IDLE_OMEGA, 12);
  });

  it('under reduced motion holds the rotor, withholds the flight, then shows the ball in its pocket', () => {
    const frozen = 2.5;
    const mid = poseAt({ law, rest: decoy, spin: anim }, anim.times.leaveTrack, frozen);
    expect(mid).toEqual({ rotor: frozen, ball: null, flying: true });
    const after = poseAt({ law, rest: anim.rest, spin: anim }, anim.restIndex / FPS + 0.01, frozen);
    expect(after.rotor).toBe(frozen);
    expect(numberUnder('AMERICAN', after.ball!.theta, after.rotor)).toBe(17);
    // A FAST result under reduced motion: no spin at all, the ball in its pocket.
    const fast = restFor(26, 'AMERICAN', 3);
    const shown = poseAt({ law, rest: fast, spin: null }, 1, frozen);
    expect(numberUnder('AMERICAN', shown.ball!.theta, shown.rotor)).toBe(26);
  });

  it('falls back to the spin’s own rest when no rest is passed after the flight', () => {
    const pose = poseAt({ law, rest: null, spin: anim }, anim.restIndex / FPS + 1);
    expect(numberUnder('AMERICAN', pose.ball!.theta, pose.rotor)).toBe(17);
  });
});

describe('the contact shadow', () => {
  it('is darkest with the ball down and gone once it hops clear', () => {
    const down: BallPose = { r: WHEEL.rRest, theta: 0, y: WHEEL.ballR };
    expect(contactOf(down).opacity).toBeCloseTo(0.5, 9);
    expect(contactOf(down).tilt).toBe(0);
    expect(contactOf({ ...down, y: WHEEL.ballR + 0.05 }).opacity).toBe(0);
    expect(contactOf({ ...down, y: WHEEL.ballR + 0.01 }).opacity).toBeLessThan(0.5);
  });

  it('lies on the track at the track’s slope, under the ball’s contact point', () => {
    const riding: BallPose = { r: WHEEL.rTrack, theta: 1, y: surfaceBallY(WHEEL.rTrack) };
    const c = contactOf(riding);
    expect(c.opacity).toBeCloseTo(0.5, 9);
    expect(Math.tan(c.tilt)).toBeCloseTo(statorSlope(c.r), 2);
    expect(c.r).toBeGreaterThan(WHEEL.rTrack);
    expect(c.r).toBeLessThan(WHEEL.rWall);
  });
});

describe('camera and close-up', () => {
  /** Where a world point lands across the canvas, −1..1, for a camera from `cameraPose`. */
  function ndcX(pitch: number, aspect: number, p: [number, number, number]) {
    const { position, rotationX } = cameraPose(pitch, aspect);
    const d = [p[0] - position[0], p[1] - position[1], p[2] - position[2]];
    // Undo the camera's rotation about x: the depth along its line of sight.
    const c = Math.cos(-rotationX);
    const s = Math.sin(-rotationX);
    const z = s * d[1] + c * d[2];
    const halfH = Math.atan(Math.tan(((FOV / 2) * Math.PI) / 180) * aspect);
    return d[0] / -z / Math.tan(halfH);
  }

  it('keeps the rim at FILL of a square canvas at rest and in close-up', () => {
    for (const pitch of [PITCH_REST, PITCH_CLOSE]) {
      const x = ndcX(pitch, 1, [1, 0, 0]);
      expect(x).toBeGreaterThan(FILL * 0.97);
      expect(x).toBeLessThan(FILL * 1.03);
    }
  });

  it('keeps the rim inside a tall canvas too', () => {
    expect(ndcX(PITCH_REST, 0.6, [1, 0, 0])).toBeLessThan(0.93);
  });

  it('looks down at the pitch it is given, with no yaw', () => {
    const { position, rotationX } = cameraPose(PITCH_REST, 1);
    expect(position[0]).toBe(0);
    expect(Math.atan2(position[1] - TARGET_Y, position[2])).toBeCloseTo(PITCH_REST, 12);
    expect(rotationX).toBe(-PITCH_REST);
  });

  it('eases the camera on the very curve CSS uses for the box', () => {
    const linear = cubicBezier(0, 0, 1, 1);
    for (const x of [0, 0.1, 0.5, 0.9, 1]) expect(linear(x)).toBeCloseTo(x, 6);
    // CSS `ease` is cubic-bezier(.25,.1,.25,1); its value at half time is 0.8024.
    expect(cubicBezier(0.25, 0.1, 0.25, 1)(0.5)).toBeCloseTo(0.8024, 3);
    for (const ease of [CLOSE_UP_IN, CLOSE_UP_OUT]) {
      const f = cubicBezier(...ease.curve);
      let last = 0;
      for (let i = 1; i <= 100; i++) {
        const y = f(i / 100);
        expect(y).toBeGreaterThanOrEqual(last - 1e-9);
        last = y;
      }
      expect(f(1)).toBe(1);
    }
    expect(closeUpTransition(true, false)).toBe('transform 620ms cubic-bezier(0.22,0.9,0.3,1)');
    expect(closeUpTransition(false, false)).toBe('transform 520ms cubic-bezier(0.4,0,0.2,1)');
    expect(closeUpTransition(true, true)).toBe('none');
  });

  it('turns a tween round mid-flight from where it is', () => {
    const into = { from: PITCH_REST, to: PITCH_CLOSE, start: 1000, ease: CLOSE_UP_IN };
    expect(tweenAt(into, 900)).toBe(PITCH_REST);
    expect(tweenAt(into, 1000 + CLOSE_UP_IN.ms)).toBe(PITCH_CLOSE);
    const halfway = tweenAt(into, 1200);
    expect(halfway).toBeLessThan(PITCH_REST);
    expect(halfway).toBeGreaterThan(PITCH_CLOSE);
    const back = { from: halfway, to: PITCH_REST, start: 1200, ease: CLOSE_UP_OUT };
    expect(tweenAt(back, 1200)).toBe(halfway);
  });
});

describe('placement', () => {
  it('shrinks the close-up box onto the printed well: the rim lands on the wheel radius', () => {
    // design.md FULL: the wheel at (300, 350) r 200; the close-up box 860 wide at (560, 350).
    const css = restTransformFor({ cx: 300, cy: 350, r: 200 }, { cx: 560, cy: 350, size: 860 });
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(css)!;
    expect(Number(m[1])).toBe(-260);
    expect(Number(m[2])).toBe(0);
    const scale = Number(m[3]);
    // The rim is FILL of the box's half-width; scaled, it is the wheel's radius.
    expect((FILL * 860 * scale) / 2).toBeCloseTo(200, 0);
    expect(scale).toBeCloseTo(0.517, 3);
  });

  it('sets the rim RIM_PROUD above the cloth, with the whole ball track below it', () => {
    expect((WHEEL.rimY - TABLE_Y) * UNIT).toBeCloseTo(RIM_PROUD, 12);
    expect(TABLE_Y).toBeLessThan(WHEEL.wallTopY);
    expect(TABLE_Y).toBeGreaterThan(WHEEL.hTrack);
    expect(UNIT * WHEEL.rOuter).toBeCloseTo(1, 12);
  });

  it('releases the ball on the dealer’s side of the wheel, across from the players', () => {
    // The camera sits at +z (the players' rail); the far side is −z, which is sin θ > 0.
    expect(Math.sin(DEALER_ANGLE)).toBeGreaterThan(0.5);
    expect(Math.cos(DEALER_ANGLE)).toBeGreaterThan(0);
  });
});
