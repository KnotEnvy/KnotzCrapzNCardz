/**
 * The rotor, as the player sees it turn.
 *
 * A roulette rotor is on screen the whole session. It idles between spins,
 * the dealer pushes it when a spin begins, it slows through the spin, and it
 * drifts on after the ball has come to rest until the next push. This module
 * is that one continuous motion, written as a law — a handful of numbers and
 * a function of time — so that the renderer, the store and the physics all
 * read the same rotor at the same moment and nothing ever has to be stitched.
 *
 * A law runs on its own clock: t = 0 is the moment SPIN was pressed (or, for
 * an idle law, the moment it was made). Its pieces, in order:
 *
 * 1. **Coast** (0 ≤ t ≤ `tPush`). The rotor carries on at the speed it had
 *    when SPIN was pressed. This is the ball's pickup from last round's
 *    pocket; nobody touches the wheel.
 * 2. **The dealer's push** (`tPush` → `tRelease`). The speed eases, along a
 *    smoothstep, from the coasting speed to `omegaLaunch`. If the rotor was
 *    idling the other way — a European dealer alternates every spin — the
 *    push stops it and turns it round, as a real hand on the turret does.
 * 3. **The spin** (`tRelease` → `tHit`). A uniform deceleration from
 *    `omegaLaunch` to `omegaHit`, the speed the physics assumed when the ball
 *    reached the rotor.
 * 4. **The drift** (after `tHit`). The rotor keeps slowing at `settleDecel`
 *    until it reaches the idle floor, `omegaIdle`, and turns at that for as
 *    long as nobody spins again. It never stops and it never speeds up.
 *
 * The push is where the result is folded in (see `solvePush` and the physics
 * module's header): the physics fixes only the rotor's angle and speed at the
 * moment the ball touches it, and the push's launch speed is solved so that a
 * uniformly slowing rotor arrives there. The visible rotor therefore never
 * jumps, never speeds up after the release, and never knows which number is
 * coming until the push has already started from the angle the player saw.
 *
 * Angles are anticlockwise-positive seen from above, the geometry module's
 * convention; a law's `sign` is the sense the rotor turns once pushed. Speeds
 * inside a law are measured in that sense, so they are positive while the
 * rotor turns the way it was pushed.
 */

const TAU = 2 * Math.PI;

/** The rotor's idle speed: one turn every ten seconds, the art direction's figure. */
export const IDLE_OMEGA = TAU / 10;

/**
 * How quickly the rotor slows once the ball is on it, rad/s² at least. A real
 * rotor's bearing drag is gentle; this makes sure the drift reaches the idle
 * floor within ten seconds or so of the ball resting, rather than leaving the
 * wheel turning at spin speed through the whole settlement.
 */
export const SETTLE_DECEL = 0.1;

/** A rotor's angle and signed speed (anticlockwise-positive), at some moment. */
export interface RotorState {
  angle: number;
  omega: number;
}

export interface RotorLaw {
  /** The sense the rotor turns once pushed: +1 anticlockwise, −1 clockwise. */
  sign: 1 | -1;
  /** Its angle at t = 0. */
  angle0: number;
  /** Its signed speed (anticlockwise-positive) at t = 0, held until the push. */
  omega0: number;
  /** When the dealer's push begins, seconds. */
  tPush: number;
  /** When it ends: the ball's release. */
  tRelease: number;
  /** Speed at the release, in the `sign` sense. */
  omegaLaunch: number;
  /** When the ball reaches the rotor. */
  tHit: number;
  /** Speed then, in the `sign` sense. The physics was run at this speed. */
  omegaHit: number;
  /** The drift's deceleration after `tHit`, rad/s². */
  settleDecel: number;
  /** The idle floor the drift slows to, in the `sign` sense. */
  omegaIdle: number;
}

/**
 * The spin's deceleration between the release and the ball reaching the
 * rotor, rad/s². It is positive in every law `solvePush` makes.
 */
export function spinDecel(law: RotorLaw): number {
  const span = law.tHit - law.tRelease;
  return span > 0 ? (law.omegaLaunch - law.omegaHit) / span : 0;
}

/** The floor the drift slows to: the idle speed, or the hit speed if that was already slower. */
function floorOf(law: RotorLaw): number {
  return Math.max(0, Math.min(law.omegaHit, law.omegaIdle));
}

/**
 * The rotor's angle at time t (seconds on the law's clock). Valid for every t:
 * before the push, through it, through the spin, and for as long as the drift
 * lasts afterwards. Negative t runs the coast backwards, which is harmless.
 */
export function rotorAngle(law: RotorLaw, t: number): number {
  const { angle0, omega0, tPush, tRelease, sign, omegaLaunch, tHit, omegaHit, settleDecel } = law;
  if (t <= tPush) return angle0 + omega0 * t;

  const pushFrom = angle0 + omega0 * tPush;
  const wIdle = sign * omega0;
  const tau = tRelease - tPush;
  if (t < tRelease) {
    // ∫ of a smoothstep from wIdle to omegaLaunch over [0, x]: 3x² − 2x³ integrates to x³ − x⁴/2.
    const x = (t - tPush) / tau;
    return pushFrom + sign * tau * (wIdle * x + (omegaLaunch - wIdle) * (x * x * x - (x * x * x * x) / 2));
  }

  let s = (tau * (wIdle + omegaLaunch)) / 2;
  const beta = spinDecel(law);
  const u = Math.min(t, tHit) - tRelease;
  s += omegaLaunch * u - (beta * u * u) / 2;

  if (t > tHit) {
    const floor = floorOf(law);
    const toFloor = settleDecel > 0 ? (omegaHit - floor) / settleDecel : Infinity;
    const since = t - tHit;
    const v = Math.min(since, toFloor);
    s += omegaHit * v - (settleDecel * v * v) / 2;
    if (since > toFloor) s += floor * (since - toFloor);
  }
  return pushFrom + sign * s;
}

/** The rotor's signed speed (anticlockwise-positive) at time t. */
export function rotorOmega(law: RotorLaw, t: number): number {
  const { omega0, tPush, tRelease, sign, omegaLaunch, tHit, omegaHit, settleDecel } = law;
  if (t <= tPush) return omega0;
  const wIdle = sign * omega0;
  if (t < tRelease) {
    const x = (t - tPush) / (tRelease - tPush);
    return sign * (wIdle + (omegaLaunch - wIdle) * (3 * x * x - 2 * x * x * x));
  }
  if (t <= tHit) return sign * (omegaLaunch - spinDecel(law) * (t - tRelease));
  return sign * Math.max(floorOf(law), omegaHit - settleDecel * (t - tHit));
}

/**
 * The rotor "now": what the next spin starts from. Pass it to the physics as
 * `rotorNow` at the moment SPIN is pressed.
 */
export function rotorState(law: RotorLaw, t: number): RotorState {
  return { angle: rotorAngle(law, t), omega: rotorOmega(law, t) };
}

/**
 * A rotor nobody is spinning: it slows from `omega` to the idle floor and
 * drifts there. Use it at the start of a session (`idleLaw({ angle: 0, omega:
 * IDLE_OMEGA })`), and whenever a rotor must go on turning without a push.
 */
export function idleLaw(now: RotorState): RotorLaw {
  const sign: 1 | -1 = now.omega < 0 ? -1 : 1;
  const speed = Math.abs(now.omega);
  return {
    sign,
    angle0: now.angle,
    omega0: now.omega,
    tPush: 0,
    tRelease: 0,
    omegaLaunch: speed,
    tHit: 0,
    omegaHit: speed,
    settleDecel: SETTLE_DECEL,
    omegaIdle: IDLE_OMEGA,
  };
}

/** The smallest deceleration a spin may have, rad/s²: the rotor always slows. */
const MIN_SPIN_DECEL = 0.01;
/** The least the dealer's push adds to the coasting speed, rad/s: a push is never a brake. */
const MIN_PUSH_GAIN = 0.3;

/**
 * Solves the dealer's push. Given where the rotor is when the push begins,
 * where it must be (mod 2π) and how fast it must be turning when the ball
 * reaches it, returns the law that gets it there by a smooth push and a
 * uniform deceleration.
 *
 * The rotor's travel from the push to the hit is
 * `A = τ(w₀ + Ω_L)/2 + T(Ω_L + Ω_T)/2` (the push's mean speed over τ, then
 * the spin's over T), which is linear in the launch speed Ω_L. So every
 * whole turn added to A is one more solution, 4π/(τ + T) ≈ 1.3 rad/s apart.
 * This takes the slowest one that still keeps the spin decelerating and the
 * push adding speed — there always is one, and it lands in a real casino's
 * range of 1.4 to 3.4 rad/s (a turn every 1.9 to 4.4 s).
 */
export function solvePush(args: {
  sign: 1 | -1;
  now: RotorState;
  tPush: number;
  tRelease: number;
  tHit: number;
  /** The rotor's angle, mod 2π, when the ball reaches it. */
  angleAtHit: number;
  /** Its speed then, in the `sign` sense. */
  omegaHit: number;
}): RotorLaw {
  const { sign, now, tPush, tRelease, tHit, angleAtHit, omegaHit } = args;
  const tau = tRelease - tPush;
  const T = tHit - tRelease;
  const wIdle = sign * now.omega;
  const pushFrom = now.angle + now.omega * tPush;

  const least = Math.max(omegaHit + MIN_SPIN_DECEL * T, wIdle + MIN_PUSH_GAIN);
  const aMin = (least * (tau + T) + tau * wIdle + T * omegaHit) / 2;
  const need = sign * (angleAtHit - pushFrom);
  const A = need - TAU * Math.floor((need - aMin) / TAU);
  const omegaLaunch = (2 * A - tau * wIdle - T * omegaHit) / (tau + T);

  return {
    sign,
    angle0: now.angle,
    omega0: now.omega,
    tPush,
    tRelease,
    omegaLaunch,
    tHit,
    omegaHit,
    settleDecel: Math.max(SETTLE_DECEL, T > 0 ? (omegaLaunch - omegaHit) / T : 0),
    omegaIdle: IDLE_OMEGA,
  };
}
