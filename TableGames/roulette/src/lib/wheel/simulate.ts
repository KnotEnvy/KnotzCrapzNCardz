/**
 * Deterministic ball physics.
 *
 * The ball you watch is a genuine simulation — a ball riding a sloped track,
 * falling when it can no longer hold the wall, clacking off the diamonds and
 * rattling through the frets — but the *number* it lands on was drawn by the
 * RNG before a single step was taken. Those two facts sound incompatible; the
 * craps table reconciles them for its dice, and the same trick carries over.
 *
 *   1. Every pocket on a wheel has the same geometry. Once the ball touches the
 *      rotor, the rotor is nothing but a ring of identical frets 2π/N apart,
 *      and turning it by a whole number of pockets changes no collision at
 *      all. Only the painted number under the ball changes.
 *   2. Before that moment the ball touches only the bowl — the track, the
 *      apron, the eight diamonds — which does not turn. The rotor's motion
 *      before contact cannot affect the ball.
 *
 * So the ball is simulated once, with arbitrary initial conditions, and the
 * physics never reads a pocket number: it only sees which lattice cell the
 * ball ends in. The rotor is then given whatever angle at the moment of
 * contact puts the RNG's number in that cell. The dice could simply appear
 * relabelled; a rotor cannot, because it is on screen and turning when SPIN
 * is pressed. So the relabel is folded into the **dealer's push**: the push's
 * launch speed is solved so a uniformly slowing rotor reaches the required
 * angle, at the speed the physics assumed, exactly when the ball arrives
 * (`solvePush` in `rotor.ts`). The rotor never jumps, never speeds up after
 * the release, and the ball's flight is untouched.
 *
 * The ball has three phases, all in plain TypeScript on a fixed 960 Hz step:
 *
 * - **The track.** It rides the back wall, slowed by rolling resistance and
 *   drag (`dω/dt = −(a + bω²)`), until it falls below the critical speed at
 *   which the wall can hold it (Small & Tse 2012).
 * - **The descent.** A particle on the curved apron, with friction, spiralling
 *   in; the diamonds are rhombic pyramids whose facets trade the ball's
 *   forward speed for a hop, as real deflectors do.
 * - **The rotor.** In the rotor's own frame: a ball meeting capsule-shaped
 *   frets and a pocket floor with restitution, settling radially, until it
 *   is still. It then rides the rotor.
 *
 * The figures (8 to 9 laps on the track, about ten seconds from release to
 * rest, scatter of about seven pockets after the drop) are a real casino
 * wheel's, compressed a little for play; the physics note that was measured
 * before any of this was written has the sources and the numbers.
 *
 * **One timeline.** t = 0 is the moment SPIN is pressed. When the store knows
 * where the ball rests, the dealer first lifts it out of that pocket and
 * carries it to the release point (the pickup); then pushes the rotor; then
 * releases the ball. Frames are 60 fps from t = 0 to rest, and every time the
 * store needs — the release, "no more bets", the fall from the track, the
 * drop onto the rotor, the rest — is in `times`, in seconds from SPIN.
 *
 * **Direction.** `dir` is the ball's sense of travel, anticlockwise-positive
 * seen from above; the rotor always turns the other way. A right-handed
 * dealer spins the rotor anticlockwise and the ball clockwise
 * (`RIGHT_HANDED = −1`), which is the Vegas default. European-trained dealers
 * reverse both every spin. The store decides; the physics is written without
 * a preferred sense, so no mirroring is needed.
 *
 * **Determinism.** The physics draws its randomness from its own small PRNG
 * seeded by one 32-bit word, so the session's RNG advances exactly two draws
 * per spin (the pocket, then that seed) however many times the ball bounces.
 * Bounces are chaotic, and a last-bit difference in `Math.cos` between
 * browsers could otherwise shift every later outcome in a seeded replay. The
 * landing is exact on any engine regardless, because the relabel is computed
 * from the same run that is played.
 */

import type { Pocket, WheelKind } from '@/lib/engine/types';
import { wheelIndex, wheelOf } from '@/lib/engine/wheel';
import {
  G,
  WHEEL,
  criticalOmega,
  indexAt,
  pocketPitch,
  restBand,
  rotorFloor,
  statorBallY,
  statorSlope,
} from './geometry';
import { rotorAngle, solvePush, type RotorLaw, type RotorState } from './rotor';

export {
  IDLE_OMEGA,
  SETTLE_DECEL,
  idleLaw,
  rotorAngle,
  rotorOmega,
  rotorState,
  spinDecel,
  type RotorLaw,
  type RotorState,
} from './rotor';

const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;

/** Frames are played at this rate. */
export const FPS = 60;
/** The integration rate: fast enough that a ball at 1.7 m/s moves 1.8 mm a step against a 26 mm fret capsule. */
const HZ = 960;
const STEPS_PER_FRAME = HZ / FPS;

/**
 * Every constant the ball's flight is tuned by, with the figure it produces.
 * These are the prototype's, measured over thousands of spins before this
 * module was written; `simulate.sim.test.ts` re-measures them.
 */
export const TUNE = {
  // The track: dω/dt = −(a + b·ω²).
  /** Rolling resistance, rad/s² (about 0.017 g at the track's radius). */
  trackA: 0.45,
  /** Air drag plus wall friction, per radian. */
  trackB: 0.013,
  /** Release speed, rad/s: 0.48 to 0.60 s a lap, 3.9 to 4.8 m/s — 7.3 to 9.3 laps. */
  launchOmega: [10.5, 13.0] as const,
  /** How far either side of the dealer's hand the ball actually leaves it, radians. */
  launchJitter: 0.35,

  // The apron.
  /** Rolling resistance on the apron, m/s². */
  apronDecel: 0.2,
  /** Drag on the apron, per metre. */
  apronDrag: 0.01,

  // The diamonds: low pyramids.
  eDiamond: 0.55,
  eDiamondJitter: 0.1,
  /** Jitter of a facet's normal in the apron's plane. */
  normalJitter: 10 * DEG,
  /** How far a facet's normal leans up out of the apron: the hop a diamond gives. */
  facetElevation: 55 * DEG,
  facetJitter: 12 * DEG,

  // The rotor.
  /** The rotor's speed when the ball reaches it, rad/s (a turn every 3.1 to 4.8 s). */
  rotorAtContact: [1.3, 2.0] as const,
  /** The critically damped settle into the pocket ring, rad/s. */
  radialOmega: 11,
  eFret: 0.7,
  eFretJitter: 0.1,
  eFloor: 0.6,
  /** Tangential speed lost in each floor bounce. */
  fFloor: 0.08,
  /** Rolling resistance in the pockets, as a fraction of g. */
  rollMu: 0.03,
  /** A floor impact slower than this, m/s, stops bouncing. */
  vSleep: 0.05,
  /** At rest: slower than this relative to the rotor, m/s … */
  restSpeed: 0.004,
  /** … for this many consecutive steps (25 ms). */
  restSteps: 24,

  // Backstops. None of them is reached in the tests; they make ending certain.
  /** Seconds on the rotor before extra damping ramps in: the ball runs out of energy. */
  softAfter: 3.5,
  /** Seconds on the rotor after which the ball is simply still. */
  hardCap: 9.0,
  /** Seconds in the descent after which the apron's friction starts draining the ball's orbit. */
  descentSoftAfter: 4.0,
  /** The back wall's restitution, if the ball ever climbs back to it. */
  trackWallE: 0.3,

  // The timeline.
  /** "No more bets" is called this long before the ball leaves the track: about two laps. */
  noMoreBetsLead: 3.0,
  /** … but never sooner than this after the release. */
  noMoreBetsAfter: 2.0,
  /** The dealer's push, seconds. */
  pushTime: 0.6,
  /** Lifting the ball out of last round's pocket and carrying it to the release point, seconds. */
  pickupTime: 0.8,
  /**
   * How high the dealer's hand lifts the ball as it carries it, metres, on top
   * of the rise from the pocket to the track: it clears the frets and the
   * number ring and stays under the bowl's rim.
   */
  pickupLift: 0.04,
} as const;

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

/** The ball's sense of travel: +1 anticlockwise seen from above, −1 clockwise. The rotor turns the other way. */
export type SpinDir = 1 | -1;

/** A right-handed dealer: the rotor anticlockwise, the ball clockwise. The Vegas default. */
export const RIGHT_HANDED: SpinDir = -1;

export type SpinEventKind =
  | 'pickup' // the dealer lifts the ball out of last round's pocket
  | 'push' // the dealer pushes the rotor
  | 'release' // the ball leaves the dealer's hand
  | 'noMoreBets' // the layout closes
  | 'leaveTrack' // the ball can no longer hold the wall and starts to fall
  | 'diamond' // a deflector
  | 'drop' // the ball lands on the rotor
  | 'fret' // a separator
  | 'floor' // a bounce on the pocket floor or number ring
  | 'rest'; // still

export interface SpinEvent {
  kind: SpinEventKind;
  /** Seconds from SPIN. */
  t: number;
  /** The first frame at or after `t`: fire the event when playback reaches it. */
  frame: number;
  /** Impact speed along the contact normal, m/s (0 for events that are not impacts). */
  force: number;
  /**
   * The same force on a 0–1 scale for the mixer: diamonds and the drop over
   * 1.5 m/s, frets over 1.0, floor taps over 0.8. The release carries the
   * launch speed over 5 m/s. Markers carry 0.
   */
  level: number;
  /** Which deflector, for a `diamond`. */
  diamond?: { index: number; vertical: boolean };
}

/** One frame of the ball and the rotor. */
export interface SpinFrame {
  /** Radius of the ball's centre, metres. */
  r: number;
  /** The ball's world angle, unwrapped (continuous across frames), radians anticlockwise. */
  theta: number;
  /** Height of the ball's centre above the pocket floor, metres. */
  y: number;
  /** The rotor's angle: rotate the rotor group by this (`rotation.y`). */
  rotor: number;
}

/**
 * A ball at rest in a pocket. It rides the rotor: its world angle is the
 * rotor's angle plus `psi`, for as long as nobody picks it up.
 */
export interface BallRest {
  /** The number in the pocket. */
  pocket: Pocket;
  /** That pocket's index in the wheel's clockwise order. */
  index: number;
  /** The ball's rotor-local angle, in [−π, π), on `pocketAngle`'s convention: pocket i is centred at −i·2π/N. */
  psi: number;
  r: number;
  y: number;
}

/** Seconds from SPIN. */
export interface SpinTimes {
  /** The push begins (0 when there is no pickup). */
  push: number;
  /** The ball leaves the dealer's hand. */
  release: number;
  /** "No more bets": about two laps before the ball leaves the track. */
  noMoreBets: number;
  /** The ball starts to fall from the track. */
  leaveTrack: number;
  /** It lands on the rotor. */
  hit: number;
  /** It is still. */
  rest: number;
}

/** Frame indices for the same moments: the first frame at or after each. */
export type SpinIndices = { [K in keyof SpinTimes]: number };

/** What happened in the flight, for tests, tuning and the curious. */
export interface SpinStats {
  /** Release speed, rad/s. */
  launchOmega: number;
  /** Laps on the track before the ball left it. The law asks for at least four. */
  laps: number;
  diamondHits: number;
  fretHits: number;
  floorHits: number;
  /** The ball's speed relative to the rotor when it landed on it, m/s. */
  relativeSpeed: number;
  /** The rotor's speed then, rad/s. */
  rotorAtContact: number;
  /** Pockets travelled on the rotor, forward (in the ball's own direction) positive. */
  pocketsTravelled: number;
  /** The relabel: whole pockets the rotor was turned by, 0 to N − 1. */
  offset: number;
  /** Whether a backstop, not the ball's own friction, stopped it. Never true in the tests. */
  forcedSettle: boolean;
}

export interface SpinAnimation {
  pocket: Pocket;
  kind: WheelKind;
  dir: SpinDir;
  /** 60 fps from SPIN (frame k is t = k/60) to rest. */
  frames: SpinFrame[];
  /** In time order. */
  events: SpinEvent[];
  times: SpinTimes;
  /** Frame indices of the same moments as `times` (not to be confused with `rest.index`, a pocket index). */
  index: SpinIndices;
  /** The first frame on the rotor. */
  hitIndex: number;
  /** The last frame: the ball at rest. `frames.length − 1`. */
  restIndex: number;
  /** The rotor for this spin and after it, until the next SPIN. */
  rotor: RotorLaw;
  /** Where the ball ends. Feed it to the next spin as `ballRest`. */
  rest: BallRest;
  /** Whether the frames begin with the ball being lifted out of `ballRest`. */
  pickedUp: boolean;
  stats: SpinStats;
}

export interface SpinOptions {
  /** The ball's sense of travel. */
  dir: SpinDir;
  /** World angle of the dealer's hand, where the ball is released, radians anticlockwise. */
  releaseAngle: number;
  /** The rotor at the moment SPIN is pressed: `rotorState(previousLaw, now)`. */
  rotorNow: RotorState;
  /**
   * Where the ball rests now: the last spin's `rest`, or `restFor(…)` after a
   * spin that was not animated. Without it the ball appears at the release
   * point and there is no pickup.
   */
  ballRest?: BallRest | null;
  /** The dealer's push, seconds (default 0.6). Rounded to whole frames. */
  pushTime?: number;
  /** The pickup, seconds (default 0.8). Rounded to whole frames; ignored without `ballRest`. */
  pickupTime?: number;
}

/* ------------------------------------------------------------------ *
 * Randomness
 * ------------------------------------------------------------------ */

export type Rand = () => number;

/**
 * mulberry32: one word of state, uniform in [0, 1). Small and plenty for
 * cosmetic randomness; the outcome never comes from here.
 */
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ *
 * The raw flight
 * ------------------------------------------------------------------ */

interface RawEvent {
  kind: SpinEventKind;
  /** The integration step it happened on, counted from the release. */
  step: number;
  force: number;
  diamond?: { index: number; vertical: boolean };
}

/** Before contact `a` is the world angle θ; after it, the lattice offset q since contact. */
interface RawFrame {
  r: number;
  y: number;
  a: number;
  onRotor: boolean;
}

/** One flight with arbitrary initial conditions. It knows nothing about numbers. */
export interface RawSpin {
  n: number;
  dir: SpinDir;
  /** Where the ball left the dealer's hand, radians. */
  theta0: number;
  omega0: number;
  /** One frame per 1/60 s from the release; the last is the rest, on the frame grid. */
  frames: RawFrame[];
  events: RawEvent[];
  /** Seconds from the release. */
  tLeave: number;
  tHit: number;
  tRest: number;
  /** The ball's world angle at contact. */
  thetaHit: number;
  /** The rotor's speed the flight assumed at contact, rad/s. */
  rotorAtContact: number;
  /** The ball's fractional lattice position at contact, [−½, ½). */
  q0: number;
  /** Lattice offset from contact to rest; its sign is the rotor-relative direction (+ = clockwise). */
  qRest: number;
  /** `round(q0 + qRest)`: whole pockets from the contact cell to the rest cell. */
  landOffset: number;
  rRest: number;
  yRest: number;
  laps: number;
  relativeSpeed: number;
  diamondHits: number;
  fretHits: number;
  floorHits: number;
  forcedSettle: boolean;
}

function wrapPi(x: number): number {
  let y = (x + Math.PI) % TAU;
  if (y < 0) y += TAU;
  return y - Math.PI;
}

/** The closest point on the rhombus |x|/ax + |y|/ay ≤ 1 to p, whether p is inside, and that face's outward normal. */
function rhombusClosest(px: number, py: number, ax: number, ay: number) {
  const sx = Math.sign(px) || 1;
  const sy = Math.sign(py) || 1;
  const x = Math.abs(px);
  const y = Math.abs(py);
  const inside = x / ax + y / ay <= 1;
  const ex = -ax;
  const ey = ay;
  let t = ((x - ax) * ex + y * ey) / (ex * ex + ey * ey);
  t = Math.max(0, Math.min(1, t));
  const nl = Math.sqrt(ay * ay + ax * ax);
  return { cx: (ax + ex * t) * sx, cy: ey * t * sy, inside, fnx: (ay / nl) * sx, fny: (ax / nl) * sy };
}

/**
 * One flight, from the dealer's hand to rest. Draws its randomness from
 * `rand` in a fixed order — the release speed, the release jitter, the
 * rotor's speed at contact, the fret phase at contact, then one set per
 * collision — so a seed replays it exactly.
 *
 * After contact the rotor appears only as the set of fret lines, which is
 * what makes the result relabellable. The lattice position is read only
 * through its fractional part (the nearest fret); no pocket index or number
 * appears anywhere in here.
 */
export function rawSpin(rand: Rand, n: number, dir: SpinDir, releaseAngle: number): RawSpin {
  const T = TUNE;
  const dt = 1 / HZ;
  const dq = pocketPitch(n);
  const omegaC = criticalOmega();

  const omega0 = T.launchOmega[0] + rand() * (T.launchOmega[1] - T.launchOmega[0]);
  const theta0 = releaseAngle + (rand() * 2 - 1) * T.launchJitter;
  const rotorT = T.rotorAtContact[0] + rand() * (T.rotorAtContact[1] - T.rotorAtContact[0]);
  const q0 = rand() - 0.5;

  const frames: RawFrame[] = [];
  const events: RawEvent[] = [{ kind: 'release', step: 0, force: 0 }];
  let phase: 'track' | 'descent' | 'rotor' | 'rest' = 'track';
  let step = 0;

  // On the bowl.
  let r: number = WHEEL.rTrack;
  let rd = 0;
  let th = theta0;
  let om = dir * omega0;
  let hopY = 0;
  let hopV = 0;
  let stepLeave = -1;
  let stepHit = -1;
  let stepRest = -1;
  let thetaHit = 0;
  let laps = 0;
  let diamondHits = 0;
  let lastDiamond = -1;
  let lastDiamondStep = -Infinity;

  // On the rotor: q is the lattice coordinate since contact (pockets, increasing clockwise).
  let q = 0;
  let u = 0; // speed relative to the rotor, m/s, +θ
  let y = 0;
  let vy = 0;
  let relativeSpeed = 0;
  let restCount = 0;
  let onRotorSteps = 0;
  let fretHits = 0;
  let floorHits = 0;
  let forcedSettle = false;
  let lastFretStep = -Infinity;

  const record = () => {
    if (phase === 'rotor' || phase === 'rest') frames.push({ r, y, a: q, onRotor: true });
    else frames.push({ r, y: statorBallY(r) + hopY, a: th, onRotor: false });
  };
  record();

  const maxSteps = HZ * 40;
  while (phase !== 'rest') {
    if (step >= maxSteps) throw new Error('The ball did not come to rest within 40 seconds.');
    step++;

    if (phase === 'track') {
      // Riding the back wall at a constant radius.
      const w = Math.abs(om);
      om = dir * Math.max(0, w - (T.trackA + T.trackB * w * w) * dt);
      th += om * dt;
      if (Math.abs(om) <= omegaC) {
        phase = 'descent';
        stepLeave = step;
        laps = Math.abs(th - theta0) / TAU;
        events.push({ kind: 'leaveTrack', step, force: 0 });
      }
    } else if (phase === 'descent') {
      // A particle on a surface of revolution, with friction (Small & Tse, eq. 3).
      const tanA = statorSlope(r);
      const cos2 = 1 / (1 + tanA * tanA);
      const cosA = Math.sqrt(cos2);
      const vt = r * om;
      const vs = rd / cosA;
      const v = Math.sqrt(vt * vt + vs * vs) || 1e-9;
      const airborne = hopY > 0 || hopV > 0;
      // The backstop drains only the orbit, never the slide, so a ball it
      // engages can only fall inward.
      const late = Math.max(0, (step - stepLeave) * dt - T.descentSoftAfter);
      const drag = T.apronDrag * v * v;
      const ft = (airborne ? 0 : T.apronDecel * (1 + 2 * late)) + drag;
      const fs = (airborne ? 0 : T.apronDecel) + drag;
      const at = (-ft * vt) / v;
      const as = (-fs * vs) / v;
      const rdd = cos2 * (r * om * om - G * tanA) + cosA * as;
      const omd = (-2 * rd * om) / r + at / r;
      rd += rdd * dt;
      om += omd * dt;
      r += rd * dt;
      th += om * dt;
      if (airborne) {
        hopV -= G * dt;
        hopY += hopV * dt;
        if (hopY <= 0) {
          hopY = 0;
          hopV = 0;
        }
      }
      if (r > WHEEL.rTrack) {
        r = WHEEL.rTrack;
        if (rd > 0) rd = -rd * T.trackWallE;
      }

      // The diamonds. A ball hopping higher than one clears it.
      if (Math.abs(r - WHEEL.rDiamond) < WHEEL.diamondLong / 2 + WHEEL.ballR && hopY < WHEEL.diamondH) {
        const k = Math.round((th - WHEEL.diamondPhase) / (Math.PI / 4));
        const idx = ((k % 8) + 8) % 8;
        const px = WHEEL.rDiamond * wrapPi(th - (WHEEL.diamondPhase + k * (Math.PI / 4)));
        const py = r - WHEEL.rDiamond;
        const vertical = idx % 2 === 0;
        const ax = vertical ? WHEEL.diamondShort / 2 : WHEEL.diamondLong / 2;
        const ay = vertical ? WHEEL.diamondLong / 2 : WHEEL.diamondShort / 2;
        const c = rhombusClosest(px, py, ax, ay);
        let nx: number;
        let ny: number;
        let dist: number;
        if (c.inside) {
          nx = c.fnx;
          ny = c.fny;
          dist = -Math.sqrt((px - c.cx) ** 2 + (py - c.cy) ** 2);
        } else {
          dist = Math.sqrt((px - c.cx) ** 2 + (py - c.cy) ** 2);
          nx = (px - c.cx) / (dist || 1);
          ny = (py - c.cy) / (dist || 1);
        }
        if (dist < WHEEL.ballR) {
          const vx = r * om;
          const vr = rd;
          // A pyramid's facet: jitter the normal in the apron's plane, then
          // lean it up out of the apron. The lean is what turns a prism's
          // bounce, which reversed the ball far too often, into a diamond's:
          // forward speed traded for a hop.
          const j = (rand() * 2 - 1) * T.normalJitter;
          const jx = nx * Math.cos(j) - ny * Math.sin(j);
          const jy = nx * Math.sin(j) + ny * Math.cos(j);
          const gam = T.facetElevation + (rand() * 2 - 1) * T.facetJitter;
          const n3x = jx * Math.cos(gam);
          const n3y = jy * Math.cos(gam);
          const n3z = Math.sin(gam);
          const vn = vx * n3x + vr * n3y + hopV * n3z;
          if (vn < 0) {
            const e = T.eDiamond + (rand() * 2 - 1) * T.eDiamondJitter;
            om = (vx - (1 + e) * vn * n3x) / r;
            rd = vr - (1 + e) * vn * n3y;
            hopV = hopV - (1 + e) * vn * n3z;
            if (hopV > 0 && hopY === 0) hopY = 1e-6;
            if (idx !== lastDiamond || (step - lastDiamondStep) * dt > 0.08) {
              events.push({ kind: 'diamond', step, force: -vn, diamond: { index: idx, vertical } });
              diamondHits++;
            }
            lastDiamond = idx;
            lastDiamondStep = step;
          }
          const push = WHEEL.ballR - dist;
          r += ny * push;
          th += (nx * push) / WHEEL.rDiamond;
        }
      }

      if (r <= WHEEL.rRotor) {
        // Contact. From here the rotor is only a lattice of identical frets.
        phase = 'rotor';
        stepHit = step;
        thetaHit = th;
        u = r * (om + dir * rotorT);
        relativeSpeed = Math.abs(u);
        q = 0;
        y = statorBallY(r) + hopY;
        vy = statorSlope(r) * rd + hopV;
        events.push({ kind: 'drop', step, force: relativeSpeed });
      }
    } else {
      // In the rotor's frame. The Euler force (the rotor's deceleration times
      // r, a few mm/s²) and the Coriolis term from the tiny radial speed are
      // left out; that is also what lets the rotor's deceleration be chosen
      // after the fact.
      onRotorSteps++;
      const soft = Math.max(0, onRotorSteps * dt - T.softAfter);
      const damp = 1 + 3 * soft;
      const eScale = Math.exp(-soft);

      // Radial: critically damped toward the resting radius, never undershooting the pocket's inner wall.
      rd += (-T.radialOmega * T.radialOmega * (r - WHEEL.rRest) - 2 * T.radialOmega * rd) * dt;
      r += rd * dt;
      const rMin = WHEEL.rPocketIn + WHEEL.ballR;
      if (r < rMin) {
        r = rMin;
        if (rd < 0) rd = 0;
      }

      // Vertical.
      vy -= G * dt;
      y += vy * dt;
      const floorY = rotorFloor(r) + WHEEL.ballR;
      let grounded = false;
      if (y <= floorY) {
        y = floorY;
        if (vy < -T.vSleep) {
          events.push({ kind: 'floor', step, force: -vy });
          floorHits++;
          vy = -vy * T.eFloor * eScale;
          u *= 1 - T.fFloor;
        } else {
          vy = 0;
          grounded = true;
        }
      }
      if (grounded) {
        const du = Math.min(Math.abs(u), T.rollMu * G * damp * dt);
        u -= Math.sign(u) * du;
      }
      q -= (u / r / dq) * dt; // +θ motion is decreasing q

      // The frets sit on the half-integer lattice lines; only the nearest can be touched.
      if (r < WHEEL.rPocketOut + WHEEL.ballR * 0.5) {
        const qa = q0 + q;
        const jf = Math.floor(qa) + 0.5;
        const fret = Math.abs(qa - jf) < Math.abs(qa - (jf - 1)) ? jf : jf - 1;
        const dx = -(qa - fret) * dq * r; // the ball's arc offset from the fret, +θ
        const top = WHEEL.fretH - WHEEL.fretC;
        const ey = y - Math.max(0, Math.min(top, y));
        const d = Math.sqrt(dx * dx + ey * ey);
        const reach = WHEEL.ballR + WHEEL.fretC; // a ball against a capsule-shaped fret
        if (d < reach) {
          const nx = dx / (d || 1);
          const ny = ey / (d || 1);
          const vn = u * nx + vy * ny;
          if (vn < 0) {
            const e = (T.eFret + (rand() * 2 - 1) * T.eFretJitter) * eScale;
            u -= (1 + e) * vn * nx;
            vy -= (1 + e) * vn * ny;
            if (-vn > 0.03 && (step - lastFretStep) * dt > 0.03) {
              events.push({ kind: 'fret', step, force: -vn });
              fretHits++;
              lastFretStep = step;
            }
          }
          const push = reach - d;
          q -= (nx * push) / r / dq;
          y += ny * push;
        }
      }

      if (grounded && Math.abs(u) < T.restSpeed && Math.abs(rd) < 0.01) restCount++;
      else restCount = 0;
      if (restCount >= T.restSteps || onRotorSteps * dt > T.hardCap) {
        forcedSettle = restCount < T.restSteps;
        u = 0;
        vy = 0;
        rd = 0;
        phase = 'rest';
        stepRest = step;
        events.push({ kind: 'rest', step, force: 0 });
      }
    }
    if (step % STEPS_PER_FRAME === 0) record();
  }
  // The ball is still in the rotor's frame, so the rest frame stands for the
  // next frame on the grid as well as it stands for this step.
  if (step % STEPS_PER_FRAME !== 0) record();

  return {
    n,
    dir,
    theta0,
    omega0,
    frames,
    events,
    tLeave: stepLeave / HZ,
    tHit: stepHit / HZ,
    tRest: stepRest / HZ,
    thetaHit,
    rotorAtContact: rotorT,
    q0,
    qRest: q,
    landOffset: Math.round(q0 + q),
    rRest: r,
    yRest: y,
    laps,
    relativeSpeed,
    diamondHits,
    fretHits,
    floorHits,
    forcedSettle,
  };
}

/* ------------------------------------------------------------------ *
 * The relabel, the push and the timeline
 * ------------------------------------------------------------------ */

/** The first frame at or after t. */
export function frameAt(t: number): number {
  return Math.max(0, Math.ceil(t * FPS - 1e-9));
}

function levelOf(kind: SpinEventKind, force: number): number {
  const scale = kind === 'fret' ? 1.0 : kind === 'floor' ? 0.8 : kind === 'diamond' || kind === 'drop' ? 1.5 : 0;
  return scale > 0 ? Math.min(1, Math.max(0, force / scale)) : 0;
}

function smoothstep(x: number): number {
  return x * x * (3 - 2 * x);
}

function checkFinite(what: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${what} must be a finite number.`);
}

/**
 * Turns one raw flight into the animation of a spin that lands on `pocket`.
 * `simulateSpin` is this over `rawSpin`; the two halves are separate so a
 * test can relabel one flight to every pocket on the wheel.
 */
export function assemble(raw: RawSpin, pocket: Pocket, kind: WheelKind, opts: Omit<SpinOptions, 'dir' | 'releaseAngle'>): SpinAnimation {
  const wheel = wheelOf(kind);
  const n = wheel.size;
  if (raw.n !== n) throw new RangeError(`A ${raw.n}-pocket flight cannot land on the ${kind.toLowerCase()} wheel.`);
  const index = wheelIndex(wheel, pocket);
  const dq = pocketPitch(n);
  const { rotorNow } = opts;
  checkFinite('rotorNow.angle', rotorNow.angle);
  checkFinite('rotorNow.omega', rotorNow.omega);
  const ballRest = opts.ballRest ?? null;
  const pushTime = opts.pushTime ?? TUNE.pushTime;
  const pickupTime = opts.pickupTime ?? TUNE.pickupTime;
  checkFinite('pushTime', pushTime);
  checkFinite('pickupTime', pickupTime);

  // The timeline, on whole frames so the release starts the flight's own frame grid.
  const pickupFrames = ballRest ? Math.max(1, Math.round(pickupTime * FPS)) : 0;
  const pushFrames = Math.max(0, Math.round(pushTime * FPS));
  const pushIndex = pickupFrames;
  const releaseIndex = pickupFrames + pushFrames;
  const tPush = pushIndex / FPS;
  const tRelease = releaseIndex / FPS;
  const tHit = tRelease + raw.tHit;

  // 1. The relabel: which lattice cell the contact must have happened in for
  //    the ball to end in `index`, and so where the rotor must be then.
  const offset = (((index - raw.landOffset) % n) + n) % n;
  const qHit = raw.q0 + offset;
  const angleAtHit = raw.thetaHit + qHit * dq; // ψ = θ − φ = −q·Δ

  // 2. Folded into the dealer's push, so the visible rotor never jumps.
  const rotor = solvePush({
    sign: -raw.dir as 1 | -1,
    now: rotorNow,
    tPush,
    tRelease,
    tHit,
    angleAtHit,
    omegaHit: raw.rotorAtContact,
  });

  // 3. The frames. Before contact the ball's world angle is the flight's own;
  //    after it, the rotor's angle plus the ball's place on the lattice.
  const yTrack = statorBallY(WHEEL.rTrack);
  // Carry the ball the short way round to the dealer's hand; the whole flight
  // is shifted by the same whole turns so the first frame is exactly where
  // the resting ball was drawn.
  const shift = ballRest ? -TAU * Math.round((raw.theta0 - (rotorNow.angle + ballRest.psi)) / TAU) : 0;
  const thetaHand = raw.theta0 + shift;

  const frames: SpinFrame[] = [];
  const total = releaseIndex + raw.frames.length;
  let unwrap = 0;
  let hitIndex = -1;
  for (let k = 0; k < total; k++) {
    const t = k / FPS;
    const rot = rotorAngle(rotor, t);
    if (k < pushIndex && ballRest) {
      // The pickup: lifted out of the pocket, carried over the rotor, set on the track.
      const x = k / pickupFrames;
      const s = smoothstep(x);
      const from = rot + ballRest.psi;
      frames.push({
        r: ballRest.r + (WHEEL.rTrack - ballRest.r) * s,
        theta: from + (thetaHand - from) * s,
        y: ballRest.y + (yTrack - ballRest.y) * s + TUNE.pickupLift * Math.sin(Math.PI * x),
        rotor: rot,
      });
      continue;
    }
    if (k < releaseIndex) {
      frames.push({ r: WHEEL.rTrack, theta: thetaHand, y: yTrack, rotor: rot });
      continue;
    }
    const f = raw.frames[k - releaseIndex];
    if (!f.onRotor) {
      frames.push({ r: f.r, theta: f.a + shift, y: f.y, rotor: rot });
      continue;
    }
    const theta = rot - (qHit + f.a) * dq;
    if (hitIndex < 0) {
      hitIndex = k;
      unwrap = TAU * Math.round((frames[k - 1].theta - theta) / TAU);
    }
    frames.push({ r: f.r, theta: theta + unwrap, y: f.y, rotor: rot });
  }
  const restIndex = frames.length - 1;

  // 4. The events, on the same clock.
  const tNoMoreBets = tRelease + Math.max(TUNE.noMoreBetsAfter, raw.tLeave - TUNE.noMoreBetsLead);
  const times: SpinTimes = {
    push: tPush,
    release: tRelease,
    noMoreBets: tNoMoreBets,
    leaveTrack: tRelease + raw.tLeave,
    hit: tHit,
    rest: tRelease + raw.tRest,
  };
  // A flight's step s is shown from the first frame at or after it.
  const stepFrame = (step: number) => Math.min(restIndex, releaseIndex + Math.ceil(step / STEPS_PER_FRAME));
  const indices: SpinIndices = {
    push: pushIndex,
    release: releaseIndex,
    noMoreBets: Math.min(restIndex, frameAt(tNoMoreBets)),
    leaveTrack: stepFrame(Math.round(raw.tLeave * HZ)),
    hit: hitIndex,
    rest: restIndex,
  };

  const events: SpinEvent[] = [];
  if (ballRest) events.push({ kind: 'pickup', t: 0, frame: 0, force: 0, level: 0 });
  events.push({ kind: 'push', t: tPush, frame: pushIndex, force: 0, level: 0 });
  events.push({ kind: 'noMoreBets', t: tNoMoreBets, frame: indices.noMoreBets, force: 0, level: 0 });
  for (const e of raw.events) {
    const event: SpinEvent = {
      kind: e.kind,
      t: tRelease + e.step / HZ,
      frame: stepFrame(e.step),
      force: e.force,
      level: e.kind === 'release' ? Math.min(1, (raw.omega0 * WHEEL.rTrack) / 5) : levelOf(e.kind, e.force),
    };
    if (e.diamond) event.diamond = e.diamond;
    events.push(event);
  }
  // Stable, so events on the same step keep the order they happened in.
  events.sort((a, b) => a.t - b.t);

  // 5. Where it rests: riding the rotor from here on.
  const qEnd = qHit + raw.qRest;
  const psi = wrapPi(-qEnd * dq);

  return {
    pocket,
    kind,
    dir: raw.dir,
    frames,
    events,
    times,
    index: indices,
    hitIndex,
    restIndex,
    rotor,
    rest: { pocket, index, psi, r: raw.rRest, y: raw.yRest },
    pickedUp: ballRest !== null,
    stats: {
      launchOmega: raw.omega0,
      laps: raw.laps,
      diamondHits: raw.diamondHits,
      fretHits: raw.fretHits,
      floorHits: raw.floorHits,
      relativeSpeed: raw.relativeSpeed,
      rotorAtContact: raw.rotorAtContact,
      pocketsTravelled: -raw.qRest * raw.dir,
      offset,
      forcedSettle: raw.forcedSettle,
    },
  };
}

/**
 * The spin, landing on `pocket`. Synchronous and quick (a couple of
 * milliseconds), so it runs on the click. `physicsSeed` is the 32-bit word
 * the session's RNG drew after the pocket.
 */
export function simulateSpin(pocket: Pocket, kind: WheelKind, opts: SpinOptions, physicsSeed: number): SpinAnimation {
  checkFinite('releaseAngle', opts.releaseAngle);
  if (opts.dir !== 1 && opts.dir !== -1) throw new RangeError('dir must be 1 or -1.');
  const n = wheelOf(kind).size;
  const raw = rawSpin(mulberry32(physicsSeed), n, opts.dir, opts.releaseAngle);
  return assemble(raw, pocket, kind, opts);
}

/* ------------------------------------------------------------------ *
 * Between spins
 * ------------------------------------------------------------------ */

/**
 * The ball in `pocket` without a flight — for a spin that is not animated
 * (FAST, or reduced motion), where the ball simply appears in its pocket. The
 * seed places it a little off the pocket's centre, within the band a real
 * ball can rest in, so repeated results do not sit identically.
 */
export function restFor(pocket: Pocket, kind: WheelKind, physicsSeed = 0): BallRest {
  const wheel = wheelOf(kind);
  const index = wheelIndex(wheel, pocket);
  const n = wheel.size;
  const rand = mulberry32((physicsSeed ^ 0x5bd1e995) >>> 0);
  const off = (rand() * 2 - 1) * 0.9 * restBand(n);
  return { pocket, index, psi: wrapPi(-(index + off) * pocketPitch(n)), r: WHEEL.rRest, y: WHEEL.ballR };
}

/** The resting ball and the rotor at time t on `law`'s clock: it rides the rotor. */
export function restingFrame(law: RotorLaw, rest: BallRest, t: number): SpinFrame {
  const rotor = rotorAngle(law, t);
  return { r: rest.r, theta: rotor + rest.psi, y: rest.y, rotor };
}

/** The number under the ball in a frame, read back exactly as the renderer would. */
export function pocketUnderBall(frame: SpinFrame, kind: WheelKind): Pocket {
  const { order } = wheelOf(kind);
  return order[indexAt(frame.theta - frame.rotor, order.length)];
}
