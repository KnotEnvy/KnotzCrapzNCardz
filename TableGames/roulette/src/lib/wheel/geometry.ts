/**
 * The wheel's dimensions.
 *
 * One 32-inch casino wheel, in metres, shared by the physics that moves the
 * ball and the renderer that draws the bowl it moves in. It is the roulette
 * counterpart of craps' `TABLE`: if the renderer lathes its track from a
 * number it typed itself, the ball floats a millimetre above the wood or sinks
 * into it, and nobody can say which of the two files is wrong. So everything
 * the ball touches is a number or a function here, and the renderer builds
 * from these rather than from its own copies. A renderer that wants bigger
 * units scales the whole wheel group (`<group scale={…}>`) instead of changing
 * a figure.
 *
 * The figures are a real wheel's. The bowl is 81 cm across (John Huxley's is
 * 82, Cammegh's Mercury 360 is 80); the ball is 21 mm, the size most houses
 * deal; the track slopes 20° where the ball rides, which is the typical figure
 * in US20050288089A1; the eight deflectors alternate radial and tangential, as
 * US6047965A draws them. The research, with every source, is the physics note
 * this module was built from.
 *
 * Conventions, which the renderer must share:
 *
 * - Angles are anticlockwise-positive seen from above. The three.js mapping
 *   (y up) is `x = r·cos θ`, `z = −r·sin θ`, and a group with `rotation.y = φ`
 *   then turns anticlockwise by φ in the same sense. `worldXZ` is that mapping.
 * - Heights are measured up from the pocket floor, which is y = 0.
 * - Pocket `i` — the pocket that carries `wheel.order[i]` — is centred at
 *   rotor-local angle `−i·2π/N`, so the numbers read clockwise, as a wheel's
 *   do. Its frets sit half a pocket either side. Every pocket is the same
 *   size, the zeros included, and nothing may ever special-case one: the
 *   physics' whole claim to honesty rests on the pockets being identical.
 */

import type { Pocket, WheelKind } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';

export const G = 9.81;

const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ *
 * Dimensions
 * ------------------------------------------------------------------ */

export const WHEEL = {
  /** The ball: 21 mm, ivorine or PTFE. */
  ballR: 0.0105,

  // The bowl (stator) — fixed, wooden, and everything outside the rotor.
  /** Outside of the bowl: an 81.3 cm wheel. */
  rOuter: 0.4065,
  /** Height of the bowl's rim. The renderer's cabinet stops here. */
  rimY: 0.095,
  /** Inner face of the ball track's back wall. */
  rWall: 0.38,
  /** Top of the back wall, which overhangs the track a little. Taller than the riding ball's top (0.0857). */
  wallTopY: 0.09,
  /** Radius of the ball's centre while it rides the wall. */
  rTrack: 0.3695,
  /** Height of the track's surface under the riding ball's centre. */
  hTrack: 0.064,
  /** Slope where the ball rides (tan 20°). It alone sets the speed at which the ball falls. */
  tanTrack: Math.tan(20 * DEG),
  /**
   * How fast the apron steepens inward: `h = hTrack − tanTrack·d − curveB·d²`
   * with `d = rTrack − r`. A cone of constant slope has stable circular
   * orbits, and a ball just under its critical speed would ride round it
   * instead of falling. Real tracks curve for exactly that reason.
   */
  curveB: 1.0,

  /** Radius of the deflectors' centres: the middle of the apron. */
  rDiamond: 0.312,
  /** Long diagonal of a deflector's rhombus. US6047965A's example canoe is 52 mm. */
  diamondLong: 0.05,
  /** Short diagonal. */
  diamondShort: 0.018,
  /** Height of a deflector above the apron. A ball hopping higher than this clears it. */
  diamondH: 0.01,
  /** World angle of deflector 0. Even deflectors are "vertical" (long axis radial). */
  diamondPhase: Math.PI / 8,
  diamondCount: 8,

  /** Inner lip of the bowl, where the stator ends. */
  rStatorIn: 0.282,
  /** Outer edge of the rotor. The ball is "on the rotor" from here in. */
  rRotor: 0.279,
  /** Step down from the stator's lip to the rotor's number ring. */
  ringDrop: 0.006,
  /** The number ring's inner edge sits this far above the frets' tops. */
  ringAboveFret: 0.004,

  /** Outer edge of the pocket ring (the pockets are 47 mm deep radially). */
  rPocketOut: 0.247,
  /** Inner edge of the pocket ring, where the cone begins. */
  rPocketIn: 0.2,
  /** Where a settled ball's centre comes to rest. */
  rRest: 0.2335,
  /** Height of a fret (separator) above the pocket floor: a low-profile wheel. */
  fretH: 0.005,
  /** A fret's half-thickness, which is also the radius of its rounded top. */
  fretC: 0.0025,
} as const;

/**
 * The parts of the wheel the ball never touches, for the renderer to lathe:
 * the bowl's outside, the cone and the turret with its cross handle. They are
 * here so that where they meet a surface the ball *does* touch (the wall's
 * foot, the cone's rim at the pockets) they meet it exactly. Every profile is
 * `[r, y]` pairs listed outer to inner, the order `LatheGeometry` needs for a
 * descending surface's normals to point up and in.
 */
export const FURNITURE = {
  /** Where the bowl's cabinet ends below the table. */
  baseY: -0.09,
  /** The cone rises from the inner pocket wall to this radius and height. */
  coneTopR: 0.08,
  coneTopY: 0.048,
  /** The inner pocket wall: the cone's rim stands this high over the floor. */
  coneRimY: 0.014,
  /** The cross handle: four chrome arms at this height, reaching this far, each ending in a knob. */
  handleY: 0.14,
  handleArmR: 0.006,
  handleReach: 0.085,
  handleKnobR: 0.011,
  handleArms: 4,
} as const;

/* ------------------------------------------------------------------ *
 * Surfaces
 * ------------------------------------------------------------------ */

/**
 * Height of the bowl's surface at radius r: the ball track and the apron, one
 * smooth surface from the back wall down to the stator's lip. Outside the
 * riding radius the 20° slope simply continues to the wall, which is the
 * surface the riding ball actually leans on.
 */
export function statorH(r: number): number {
  const d = WHEEL.rTrack - r;
  if (d <= 0) return WHEEL.hTrack - WHEEL.tanTrack * d;
  return WHEEL.hTrack - WHEEL.tanTrack * d - WHEEL.curveB * d * d;
}

/** dh/dr of the bowl: 0.364 (20°) where the ball rides, 0.545 (28.6°) at the lip. */
export function statorSlope(r: number): number {
  const d = Math.max(0, WHEEL.rTrack - r);
  return WHEEL.tanTrack + 2 * WHEEL.curveB * d;
}

/**
 * Height of the centre of a ball sitting on the bowl at radius r. The ball
 * touches the slope a little outboard of its centre, so the centre stands
 * `ballR / cos α` above the surface under it, not `ballR`.
 */
export function statorBallY(r: number): number {
  const s = statorSlope(r);
  return statorH(r) + WHEEL.ballR * Math.sqrt(1 + s * s);
}

/**
 * Height of the rotor's surface at radius r: the pocket floor (0) inside the
 * pocket ring, and the number ring sloping down into it from the rotor's edge.
 */
export function rotorFloor(r: number): number {
  if (r <= WHEEL.rPocketOut) return 0;
  const ringOut = statorH(WHEEL.rRotor) - WHEEL.ringDrop;
  const ringIn = WHEEL.fretH + WHEEL.ringAboveFret;
  const k = Math.min(1, (r - WHEEL.rPocketOut) / (WHEEL.rRotor - WHEEL.rPocketOut));
  return ringIn + (ringOut - ringIn) * k;
}

/**
 * The height the ball's centre cannot go below at radius r, over whichever of
 * the two surfaces lies under it there.
 */
export function surfaceBallY(r: number): number {
  return r > WHEEL.rRotor ? statorBallY(r) : rotorFloor(r) + WHEEL.ballR;
}

/**
 * The speed below which a ball riding the wall can no longer hold it, in
 * rad/s: `√(g·tan α / r)` (Small & Tse 2012, eq. 1). It is 3.11 rad/s, a lap
 * every two seconds, and it is the same on every spin — which is why a level
 * wheel's ball always leaves the track the same way.
 */
export function criticalOmega(): number {
  return Math.sqrt((G * WHEEL.tanTrack) / WHEEL.rTrack);
}

/* ------------------------------------------------------------------ *
 * Angles on the rotor and the bowl
 * ------------------------------------------------------------------ */

/** The angle between neighbouring pockets on an N-pocket wheel. */
export function pocketPitch(n: number): number {
  return TAU / n;
}

/** Rotor-local angle of pocket `i`'s centre on an N-pocket wheel. Clockwise from 0. */
export function pocketAngle(i: number, n: number): number {
  return (-i * TAU) / n;
}

/** Rotor-local angle of the fret between pocket `i` and pocket `i + 1`. */
export function fretAngle(i: number, n: number): number {
  return (-(i + 0.5) * TAU) / n;
}

/**
 * The pocket index (into `wheel.order`) at rotor-local angle `psi`. The
 * inverse of `pocketAngle`, for any angle, wrapped onto the wheel.
 */
export function indexAt(psi: number, n: number): number {
  const i = Math.round((-psi * n) / TAU);
  return ((i % n) + n) % n;
}

/**
 * How far from its pocket's centre a settled ball can lie, as a fraction of a
 * pocket. A ball on the floor cannot overlap a fret, so its centre stays
 * `ballR + fretC` of arc clear of both fret lines: ±0.163 of a pocket on the
 * double-zero wheel at the resting radius. It is also the proof that where a
 * ball rests is never ambiguous.
 */
export function restBand(n: number, r: number = WHEEL.rRest): number {
  return 0.5 - (WHEEL.ballR + WHEEL.fretC) / ((r * TAU) / n);
}

/** World angle of deflector `i` (the bowl does not turn). */
export function diamondAngle(i: number): number {
  return WHEEL.diamondPhase + (i * TAU) / WHEEL.diamondCount;
}

/** Even deflectors stand radially ("vertical"), odd ones tangentially ("horizontal"). */
export function isVerticalDiamond(i: number): boolean {
  return i % 2 === 0;
}

/**
 * Where deflector `i` sits: its centre on the apron, the surface's height
 * there, and the apron's slope (radians) that the renderer tilts it to.
 */
export function diamondSeat(i: number): { angle: number; r: number; y: number; tilt: number; vertical: boolean } {
  return {
    angle: diamondAngle(i),
    r: WHEEL.rDiamond,
    y: statorH(WHEEL.rDiamond),
    tilt: Math.atan(statorSlope(WHEEL.rDiamond)),
    vertical: isVerticalDiamond(i),
  };
}

/**
 * Every pocket's rotor-local angle, in wheel order — the list a renderer
 * paints its pockets, numbers and colours from. Index `i` of the result is
 * `wheel.order[i]`; nothing else about the renderer's texture or instance
 * order needs to be known to put the right number under the ball.
 */
export function pocketAngles(kind: WheelKind): Array<{ pocket: Pocket; angle: number }> {
  const { order } = wheelOf(kind);
  return order.map((pocket, i) => ({ pocket, angle: pocketAngle(i, order.length) }));
}

/**
 * The `u` texture coordinate three's `LatheGeometry` gives the angle θ. Its
 * vertices are `(x·sin φ, y, x·cos φ)` with `u = φ/2π`, which under this
 * module's mapping is `φ = θ + π/2`; pocket i's cell centre therefore sits at
 * `u = ¼ − i/N` (mod 1). A number ring's canvas texture is laid out with this.
 */
export function latheU(theta: number): number {
  const u = (theta + Math.PI / 2) / TAU;
  return u - Math.floor(u);
}

/** three.js coordinates (y up) of the point at radius r and angle θ; its height is y itself. */
export function worldXZ(r: number, theta: number): { x: number; z: number } {
  return { x: r * Math.cos(theta), z: -r * Math.sin(theta) };
}

/* ------------------------------------------------------------------ *
 * Profiles for the lathe
 * ------------------------------------------------------------------ */

/**
 * The bowl's surface as `[r, y]` points from the back wall inward, sampled
 * every `step` metres, ending with the lip's drop to just under the number
 * ring. `LatheGeometry` wants its points listed outer to inner so that a
 * descending surface gets normals pointing up and in.
 */
export function statorProfile(step = 0.003): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  const span = WHEEL.rWall - WHEEL.rStatorIn;
  const count = Math.max(2, Math.ceil(span / step));
  for (let k = 0; k <= count; k++) {
    const r = WHEEL.rWall - (span * k) / count;
    points.push([r, statorH(r)]);
  }
  points.push([WHEEL.rStatorIn - 0.0005, rotorFloor(WHEEL.rRotor) + 0.0001]);
  return points;
}

/**
 * The bowl's outside, its rim, and the back wall down to where it meets the
 * track, outer to inner. The wall's foot is exactly `statorProfile()`'s first
 * point, so the two lathes close without a seam. A separate lathe per crease
 * keeps three's normal smoothing from rounding the rim.
 */
export function bowlProfile(): Array<[number, number]> {
  const { rOuter, rimY, rWall, wallTopY } = WHEEL;
  return [
    [rOuter, FURNITURE.baseY],
    [rOuter, rimY - 0.015],
    [rOuter - 0.0045, rimY - 0.005],
    [rOuter - 0.0115, rimY],
    [rWall + 0.006, rimY - 0.001],
    [rWall + 0.004, rimY - 0.001],
    [rWall, wallTopY],
    [rWall, statorH(rWall)],
  ];
}

/**
 * The rotor's surface the ball can reach as `[r, y]` points, outer to inner:
 * the number ring sloping from the rotor's edge down to the pockets, the
 * outer pocket wall, and the pocket floor. The frets stand on the floor at
 * `fretAngle(i, N)`, `fretH` tall with a rounded top of radius `fretC`.
 */
export function rotorProfile(): Array<[number, number]> {
  return [
    [WHEEL.rRotor, rotorFloor(WHEEL.rRotor)],
    [WHEEL.rPocketOut, rotorFloor(WHEEL.rPocketOut + 1e-9)],
    [WHEEL.rPocketOut, 0],
    [WHEEL.rPocketIn, 0],
  ];
}

/**
 * The inner pocket wall and the cone, outer to inner: up from the pocket
 * floor at `rPocketIn`, then a gently concave rise to the turret's foot.
 */
export function coneProfile(steps = 12): Array<[number, number]> {
  const { coneRimY, coneTopR, coneTopY } = FURNITURE;
  const points: Array<[number, number]> = [
    [WHEEL.rPocketIn, 0],
    [WHEEL.rPocketIn, coneRimY],
  ];
  const r0 = WHEEL.rPocketIn - 0.004;
  const y0 = coneRimY + 0.0015;
  for (let k = 0; k <= steps; k++) {
    const s = k / steps;
    // Concave: the rise is slow at the rim and quickens toward the turret.
    points.push([r0 + (coneTopR - r0) * s, y0 + (coneTopY - y0) * s * (0.55 + 0.45 * s)]);
  }
  return points;
}

/**
 * The chrome turret on the spindle, from the cone up to its finial. It bulges
 * where the cross handle sits, so it is listed bottom to top rather than
 * strictly inward; three's lathe then gives every face an outward normal.
 */
export function turretProfile(): Array<[number, number]> {
  return [
    [0.06, FURNITURE.coneTopY + 0.002],
    [0.03, 0.064],
    [0.018, 0.09],
    [0.014, 0.13],
    [0.022, 0.148],
    [0.012, 0.165],
    [0, 0.172],
  ];
}
