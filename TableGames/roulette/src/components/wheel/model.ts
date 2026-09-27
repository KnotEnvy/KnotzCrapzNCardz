/**
 * The wheel stage's arithmetic: every decision about drawing the wheel that
 * can be made without three.js.
 *
 * It lives apart from the stage for the reason craps learned with its dice:
 * the renderer and the physics have to agree about which number sits where,
 * nothing type-checks that, and a test cannot load three.js in node. So the
 * ring's layout, the playback that chooses what to draw at a given moment,
 * the camera and the close-up's timing are all plain functions here, and
 * `model.test.ts` holds them to `lib/wheel` and to `wheelOf(kind).order`. The
 * stage then does nothing but hand these numbers to three.
 *
 * Units: the physics works in wheel metres; the stage draws in "stage units",
 * in which the bowl's rim is one unit from the spindle (design.md §3.12 writes
 * its camera and lights in those). `UNIT` converts. Angles follow the physics:
 * anticlockwise-positive seen from above, x = r·cos θ, z = −r·sin θ.
 */

import { TRIPLE_ZERO, type Pocket, type PocketColour, type WheelKind } from '@/lib/engine/types';
import { colourOf, pocketLabel, wheelOf } from '@/lib/engine/wheel';
import { WHEEL, latheU, pocketAngle, rotorFloor, statorH, statorSlope, surfaceBallY } from '@/lib/wheel/geometry';
import { FPS, restingFrame, rotorAngle, type BallRest, type RotorLaw, type SpinAnimation } from '@/lib/wheel/simulate';

const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ *
 * Scale and placement
 * ------------------------------------------------------------------ */

/** Wheel metres to stage units: the bowl's rim is one unit from the spindle. */
export const UNIT = 1 / WHEEL.rOuter;

/** How far the rim stands proud of the cloth, in stage units. The wheel is set into the table. */
export const RIM_PROUD = 0.06;

/**
 * Height of the cloth in wheel metres, measured like every other height from
 * the pocket floor. The stage puts the cloth at y = 0 and draws nothing of
 * the cabinet below it: the canvas is transparent, so anything drawn under the
 * cloth would be painted over the felt instead of hidden by it.
 */
export const TABLE_Y = WHEEL.rimY - RIM_PROUD * WHEEL.rOuter;

/**
 * Where the dealer's hand lets the ball go, as a world angle (pass it as
 * `SpinOptions.releaseAngle`). The camera looks from the players' rail, the
 * layout runs away to the right, and the dealer stands across the table on
 * the layout's side of the wheel — so the ball leaves the hand at about one
 * o'clock as the players see it.
 */
export const DEALER_ANGLE = Math.PI / 3;

/* ------------------------------------------------------------------ *
 * The number ring
 * ------------------------------------------------------------------ */

/** The number ring's cells: the felt's own egg colours (globals.css `--cell-*`), so the wheel and the layout print one red. */
export const RING_FILL: Readonly<Record<PocketColour, string>> = { RED: '#c21f30', BLACK: '#15171b', GREEN: '#10803f' };
/** The pocket floors, a shade under the ring: they sit in the frets' shadow. */
export const POCKET_FILL: Readonly<Record<PocketColour, string>> = { RED: '#a3121f', BLACK: '#0e0f12', GREEN: '#0d7a3a' };

export interface RingCell {
  /** The pocket's index in the wheel's clockwise order. */
  index: number;
  pocket: Pocket;
  /** What the ring prints: the number, or '' for the logo pocket. */
  label: string;
  colour: PocketColour;
  /** The triple-zero wheel's 000, which a Strip house prints as its logo rather than as digits. */
  logo: boolean;
  /** Texture coordinate of the pocket's centre on a lathe, in [0, 1), increasing anticlockwise. */
  u: number;
}

/**
 * The cells of the number ring and the pocket floor, in wheel order. Pocket
 * i is centred at rotor-local angle `pocketAngle(i, N)` — the physics' own
 * figure — and the texture painters place it at that angle's lathe `u`, so
 * the number drawn under the ball is the number the physics put it in.
 */
export function ringCells(kind: WheelKind): RingCell[] {
  const { order } = wheelOf(kind);
  const n = order.length;
  return order.map((pocket, index) => {
    const logo = kind === 'TRIPLE' && pocket === TRIPLE_ZERO;
    return {
      index,
      pocket,
      label: logo ? '' : pocketLabel(pocket),
      colour: colourOf(pocket),
      logo,
      u: latheU(pocketAngle(index, n)),
    };
  });
}

/**
 * The pixel columns a cell covers on a texture `width` wide: centred on its
 * `u`, one pocket wide. The span can run off either end, because the ring is
 * a loop; the painter draws it again a whole width over to close the seam.
 */
export function cellSpan(cell: RingCell, n: number, width: number): { x0: number; x1: number; cx: number } {
  const cx = cell.u * width;
  const half = width / (2 * n);
  return { x0: cx - half, x1: cx + half, cx };
}

/**
 * The cell a texture coordinate falls in — what a player reads at that point
 * of the ring. The inverse of the painter's layout, for the agreement test.
 */
export function cellAtU(cells: readonly RingCell[], u: number): RingCell {
  const n = cells.length;
  // Pocket i is centred at u = ¼ − i/N; invert and round to the nearest centre.
  const i = Math.round((0.25 - u) * n);
  return cells[((i % n) + n) % n];
}

/* ------------------------------------------------------------------ *
 * Playback: what to draw at a moment
 * ------------------------------------------------------------------ */

export interface BallPose {
  /** Radius of the ball's centre, metres. */
  r: number;
  /** World angle, radians anticlockwise. */
  theta: number;
  /** Height of its centre above the pocket floor, metres. */
  y: number;
}

export interface WheelPose {
  /** The rotor's angle: the rotor group's `rotation.y`. */
  rotor: number;
  /** The ball, or null when there is no ball to draw. */
  ball: BallPose | null;
  /** Whether a spin's flight is being shown (or, under reduced motion, withheld). */
  flying: boolean;
}

export interface Playback {
  /** The rotor's law. After a spin it is that spin's `rotor`. */
  law: RotorLaw;
  /** Where the ball rests between spins, or null for an empty wheel. */
  rest: BallRest | null;
  /** The spin, played on the law's clock, or null. */
  spin: SpinAnimation | null;
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/**
 * What the wheel looks like `t` seconds into the law's clock (for a spin, t = 0
 * is SPIN).
 *
 * During a spin the ball comes from the recorded frames, interpolated so a
 * display faster than 60 Hz draws the ball between frames rather than holding
 * it: in the bowl's frame while it is on the track and the apron, and in the
 * rotor's frame once it has landed, so a ball sitting in a pocket cannot
 * wobble against the pocket it sits in. The rotor is always the law's exact
 * angle. After the flight, and between spins, the ball rides the rotor in its
 * resting pocket.
 *
 * The spin's own `rest` is never read while it is in flight. The store knows
 * the result from SPIN onward, and so does `rest`; the picture must not.
 *
 * `frozenRotor` is reduced motion: the rotor holds still at that angle, and a
 * spin's ball is not flown — it is simply absent until the moment the flight
 * would have ended, and then it is in its pocket.
 */
export function poseAt(playback: Playback, t: number, frozenRotor: number | null = null): WheelPose {
  const { law, spin } = playback;
  const last = spin ? spin.restIndex : 0;
  const flying = spin !== null && t < last / FPS;

  if (spin && flying) {
    if (frozenRotor !== null) return { rotor: frozenRotor, ball: null, flying };
    const clock = Math.max(0, t);
    const x = clock * FPS;
    const k = Math.max(0, Math.min(Math.floor(x), last - 1));
    const f = Math.max(0, Math.min(1, x - k));
    const a = spin.frames[k];
    const b = spin.frames[Math.min(k + 1, last)];
    const rotor = rotorAngle(spin.rotor, clock);
    const theta =
      k >= spin.hitIndex ? rotor + lerp(a.theta - a.rotor, b.theta - b.rotor, f) : lerp(a.theta, b.theta, f);
    return { rotor, ball: { r: lerp(a.r, b.r, f), theta, y: lerp(a.y, b.y, f) }, flying };
  }

  const rest = playback.rest ?? spin?.rest ?? null;
  if (frozenRotor !== null) {
    return { rotor: frozenRotor, ball: rest ? { r: rest.r, theta: frozenRotor + rest.psi, y: rest.y } : null, flying };
  }
  if (!rest) return { rotor: rotorAngle(law, t), ball: null, flying };
  const frame = restingFrame(law, rest, t);
  return { rotor: frame.rotor, ball: { r: frame.r, theta: frame.theta, y: frame.y }, flying };
}

/* ------------------------------------------------------------------ *
 * The ball's contact shadow
 * ------------------------------------------------------------------ */

/** Height above its surface at which the ball stops darkening it, metres: a diamond's hop fades it out. */
export const CONTACT_FADE = 0.035;

/** The surface under a point of the wheel: its height and its slope (dh/dr, rising outward). */
export function surfaceUnder(r: number): { y: number; slope: number } {
  if (r > WHEEL.rRotor) return { y: statorH(r), slope: statorSlope(r) };
  if (r > WHEEL.rPocketOut) {
    const slope = (rotorFloor(WHEEL.rRotor) - rotorFloor(WHEEL.rPocketOut + 1e-9)) / (WHEEL.rRotor - WHEEL.rPocketOut);
    return { y: rotorFloor(r), slope };
  }
  return { y: 0, slope: 0 };
}

/**
 * The dark pool under the ball (craps' contact blob): tight and dark when the
 * ball is down, wide and faint while it hops. The mapped shadow of a 21 mm
 * ball barely changes weight with height; this is what sells the bounce.
 */
export function contactOf(ball: BallPose): { r: number; y: number; tilt: number; opacity: number; spread: number } {
  // On a slope the ball touches a little outboard of its centre: the surface's
  // normal leans in, so the contact point is the centre less a radius along it.
  const tilt = Math.atan(surfaceUnder(ball.r).slope);
  const r = ball.r + WHEEL.ballR * Math.sin(tilt);
  const under = surfaceUnder(r);
  const h = Math.max(0, ball.y - surfaceBallY(ball.r));
  const k = Math.max(0, 1 - h / CONTACT_FADE);
  return { r, y: under.y, tilt: Math.atan(under.slope), opacity: 0.5 * k * k, spread: 1 + (h / CONTACT_FADE) * 1.4 };
}

/* ------------------------------------------------------------------ *
 * Camera
 * ------------------------------------------------------------------ */

/** Vertical field of view, degrees. */
export const FOV = 30;
/** At rest the camera looks nearly straight down, so the wheel registers with the round well printed on the felt. */
export const PITCH_REST = 74 * DEG;
/** The close-up leans back to show the bowl's depth, the diamonds and the ball's bounce. */
export const PITCH_CLOSE = 50 * DEG;
/** The bowl spans this share of the canvas's shorter side, at any pitch. */
export const FILL = 0.9;
/** The point the camera looks at, stage units above the cloth: halfway up the rim. */
export const TARGET_Y = 0.03;

/**
 * The camera at a pitch (radians above the cloth). There is no yaw and no
 * roll, so aiming is one rotation about x stated outright rather than a
 * `lookAt`. The distance keeps the rim at `FILL` of the canvas's shorter side
 * whatever its shape — on a tall canvas the width is what binds.
 */
export function cameraPose(pitch: number, aspect: number): { position: [number, number, number]; rotationX: number; distance: number } {
  const halfV = (FOV / 2) * DEG;
  const half = aspect >= 1 ? halfV : Math.atan(Math.tan(halfV) * Math.max(0.05, aspect));
  const distance = 1 / (FILL * Math.tan(half));
  return {
    position: [0, TARGET_Y + distance * Math.sin(pitch), distance * Math.cos(pitch)],
    rotationX: -pitch,
    distance,
  };
}

/**
 * The stage box's transform at rest (design.md §3.12). The box is laid out
 * at the close-up's size and position; at rest it is shrunk about its centre
 * and moved onto the printed well, so the rim — `FILL` of the box — lands on
 * the wheel's radius. Everything is in the layer's own units (felt units on
 * the Surface), which CSS reads as px inside that scaled layer.
 */
export function restTransformFor(
  wheel: { cx: number; cy: number; r: number },
  box: { cx: number; cy: number; size: number },
): string {
  const scale = (2 * wheel.r) / (FILL * box.size);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return `translate(${round(wheel.cx - box.cx)}px, ${round(wheel.cy - box.cy)}px) scale(${Math.round(scale * 1e5) / 1e5})`;
}

/* ------------------------------------------------------------------ *
 * The close-up's timing
 * ------------------------------------------------------------------ */

export interface Ease {
  ms: number;
  /** A CSS cubic-bezier's four control values. */
  curve: readonly [number, number, number, number];
}

/** Into the close-up: quick off the mark, long settle (design.md §3.12). */
export const CLOSE_UP_IN: Ease = { ms: 620, curve: [0.22, 0.9, 0.3, 1] };
/** Back out: the standard ease. */
export const CLOSE_UP_OUT: Ease = { ms: 520, curve: [0.4, 0, 0.2, 1] };

/** The ease for a close-up heading to `closeUp`. */
export function closeUpEase(closeUp: boolean): Ease {
  return closeUp ? CLOSE_UP_IN : CLOSE_UP_OUT;
}

/**
 * The CSS transition that carries the stage's box with the camera: the same
 * curve and duration, so the scale and the pitch arrive together. Reduced
 * motion cuts instead.
 */
export function closeUpTransition(closeUp: boolean, reducedMotion: boolean): string {
  if (reducedMotion) return 'none';
  const { ms, curve } = closeUpEase(closeUp);
  return `transform ${ms}ms cubic-bezier(${curve.join(',')})`;
}

/**
 * A CSS `cubic-bezier()` timing function as a function of progress: the
 * camera's pitch is eased by the same curve the browser uses for the box, so
 * the two cannot drift apart mid-tween.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    // Newton's method from x itself, which converges in a few steps for any
    // curve CSS allows; bisection finishes the rare case where it stalls.
    let s = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(s) - x;
      if (Math.abs(err) < 1e-7) return sampleY(s);
      const d = slopeX(s);
      if (Math.abs(d) < 1e-6) break;
      s -= err / d;
    }
    let lo = 0;
    let hi = 1;
    s = x;
    for (let i = 0; i < 40; i++) {
      const v = sampleX(s);
      if (Math.abs(v - x) < 1e-7) break;
      if (v < x) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return sampleY(s);
  };
}

export interface Tween {
  from: number;
  to: number;
  /** performance.now() when it began, ms. */
  start: number;
  ease: Ease;
}

/** A tween's value at `now` (ms). */
export function tweenAt(tween: Tween, now: number): number {
  const p = (now - tween.start) / tween.ease.ms;
  if (!(p > 0)) return tween.from;
  if (p >= 1) return tween.to;
  const [x1, y1, x2, y2] = tween.ease.curve;
  return tween.from + (tween.to - tween.from) * cubicBezier(x1, y1, x2, y2)(p);
}

/* ------------------------------------------------------------------ *
 * A whole turn
 * ------------------------------------------------------------------ */

/** An angle wrapped into [0, 2π). */
export function wrapTau(a: number): number {
  return a - TAU * Math.floor(a / TAU);
}
