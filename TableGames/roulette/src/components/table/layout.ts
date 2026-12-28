/**
 * The roulette table's geometry, and nothing else.
 *
 * Every number that decides where something sits on the felt lives here: the
 * wheel's well, the grid and its zeros, the outside boxes, the racetrack, the
 * reader board's post, the dealer's tray, the seat plates — and, for every bet
 * each wheel's catalogue books, where its chips sit and which part of the cloth
 * a pointer has to be over to mean it. The print (`Felt`), the furniture
 * (`Bed`), the effects and the page's hit layers all read this one description,
 * so a chip, the cell it sits on, the light that says what it covers and the
 * place a click lands cannot drift apart. That is the split the craps table
 * settled on and three-card-poker kept, and the reason is the same: a flash
 * has to land exactly on what was printed, and the only way to be sure of that
 * is for neither of them to know the coordinate.
 *
 * The table is drawn as a player sees a real one from the rail: the wheel at
 * the head on the left, the zeros against it, twelve streets of numbers
 * running away to the "2 to 1" boxes at the foot, 3-6-9 along the far edge and
 * 1-4-7 along the near one, then the dozens and the even-money boxes. Which
 * bets exist is never decided here — that is `bets.ts`'s catalogue — only
 * where each one lives.
 *
 * Units are felt units: an arbitrary space scaled to the container once, by
 * the surface. Nothing downstream measures a pixel.
 */

import { gridOf, insideBetId, numberAt, type Layout } from '@/lib/engine/bets';
import {
  DOUBLE_ZERO,
  TRIPLE_ZERO,
  ZERO,
  type BetId,
  type BetSpec,
  type CallBet,
  type Pocket,
  type WheelKind,
} from '@/lib/engine/types';
import { isZero, wheelIndex, wheelOf } from '@/lib/engine/wheel';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ------------------------------------------------------------------ *
 * The table
 * ------------------------------------------------------------------ */

export type GeometryKind = 'FULL' | 'COMPACT';

/** A racetrack's stadium: its bounding box, and how wide the band of numbers is. */
export interface TrackBox {
  x: number;
  y: number;
  w: number;
  h: number;
  band: number;
}

/**
 * The felt comes in two geometries, for the reason both card tables have two:
 * a phone held sideways has about 290 pixels of height for the table, and the
 * full layout scaled to fit that would leave most of the width empty. The
 * compact table keeps the wheel and the whole layout and gives up everything
 * else on the cloth — the reader board moves to the header, the racetrack to a
 * sheet, the seats to the control bar.
 *
 * Both are described by the same fields, so nothing downstream branches on
 * which is in use: a missing piece of furniture is `null`, not a flag.
 */
export interface RouletteGeometry {
  kind: GeometryKind;
  w: number;
  h: number;
  /**
   * How much room the furniture gets *outside* the cloth. The playing surface
   * keeps its own coordinates and the rail is drawn in a margin around it,
   * three-card-poker's arrangement: the viewBox is opened by this much on
   * every side and the HTML layer is translated to match.
   */
  rail: number;
  /** The radius of the rounded corners at the foot. The head is a semicircle round the wheel. */
  footR: number;
  /** The wheel, as it sits in its well: r is the bowl's rim on the felt. */
  wheel: { cx: number; cy: number; r: number };
  /**
   * The box the 3D stage is allocated at, full size. At rest it is shown
   * scaled down onto the well; the close-up is that box at scale 1.
   */
  closeUp: { cx: number; cy: number; size: number };
  /** The reader board on its post, or null where it lives in the header instead. */
  marquee: { x: number; y: number; w: number; h: number; rows: number; poleTo: number } | null;
  /** The dealer's colour tray, or null on the compact table. */
  tray: Rect | null;
  /** Where losing chips are raked to. */
  bank: Point;
  /**
   * The betting layout.
   *
   * `x` is the zero column's left edge and `y` the grid's top. The zeros are
   * pentagons pointing at the wheel, their points at `x` and their shoulders
   * `zeroPoint` in. On the triple-zero layout the logo box sits beyond them,
   * `logoW` wide with its own point `logoPoint` deep, and the whole betting
   * area moves `tripleShift` toward the foot to make room for it.
   */
  grid: {
    x: number;
    y: number;
    zeroW: number;
    cellW: number;
    cellH: number;
    colW: number;
    dozensH: number;
    outsideH: number;
    zeroPoint: number;
    logoW: number;
    logoPoint: number;
    tripleShift: number;
  };
  /** The racetrack printed on the cloth, or null where it opens as a sheet. */
  racetrack: TrackBox | null;
  /** The seat plates along the players' rail, or null where the control bar carries the seats. */
  plates: { y: number; h: number; w: number; x0: number; x1: number } | null;
  /** A wheel chip's radius on the felt. */
  chipR: number;
  /** The tallest a stack on the layout is drawn, in chips. */
  maxChips: number;
  /** Type sizes on the cloth, in felt units. */
  type: {
    number: number;
    zero: number;
    dozen: number;
    outside: number;
    twoToOne: number;
    track: number;
    sector: number;
    signature: number;
  };
  /** Where the lamp over the layout hangs. */
  lamp: Point;
  /** "STRAIGHT UP PAYS 35 TO 1", arced over the wheel: its radius and half-angle in degrees. */
  signature: { r: number; spread: number } | null;
  /** The result plate shown beside the wheel in close-up. */
  resultPlate: { cx: number; cy: number; w: number; h: number };
  /** Where the "No more bets" banner is centred. */
  banner: Point;
}

/**
 * The full table: 1640 by 700, with a 26-unit rail.
 *
 * Across, the head (board and wheel) takes the first 600 units and the layout
 * the rest, centred under the lamp. Down, the grid is 40…292, the dozens and
 * the even-money row 292…410, the racetrack 438…574 and the seat plates
 * 600…684 — each band clear of the next, and the plates clear of the players'
 * rail. A chip's radius is 17: two of them are half a cell wide, so a stack in
 * the middle of a number and one on its edge just touch.
 */
export const FULL: RouletteGeometry = {
  kind: 'FULL',
  w: 1640,
  h: 700,
  rail: 26,
  footR: 56,
  wheel: { cx: 350, cy: 350, r: 200 },
  closeUp: { cx: 560, cy: 350, size: 860 },
  // Its upper part stands off the table in the room; the lower part and the
  // pole's foot stand on the head's left arc, where nothing is printed.
  marquee: { x: 6, y: 6, w: 116, h: 432, rows: 16, poleTo: 500 },
  tray: { x: 250, y: 590, w: 200, h: 72 },
  bank: { x: 350, y: 626 },
  grid: {
    x: 620,
    y: 40,
    zeroW: 80,
    cellW: 68,
    cellH: 84,
    colW: 68,
    dozensH: 54,
    outsideH: 64,
    zeroPoint: 24,
    // The logo box's point reaches to x 540, where the well is still a long way
    // off; its lower corner at (576, 292) clears the brass trim by 16.
    logoW: 80,
    logoPoint: 36,
    tripleShift: 0,
  },
  racetrack: { x: 708, y: 438, w: 800, h: 136, band: 40 },
  plates: { y: 600, h: 84, w: 180, x0: 620, x1: 1584 },
  chipR: 17,
  maxChips: 5,
  type: { number: 30, zero: 34, dozen: 22, outside: 22, twoToOne: 16, track: 17, sector: 12, signature: 14 },
  lamp: { x: 1017, y: 252 },
  /*
   * Over the top of the well, where the cloth between the padded ring (top at
   * y ≈ 142) and the rail is empty. 34 degrees at radius 246 is 292 units of
   * path; the line needs about 200 at this size, so the textPath has room to
   * spare rather than clipping the last word, which is the bug three-card-poker
   * shipped once.
   */
  signature: { r: 246, spread: 34 },
  resultPlate: { cx: 1010, cy: 350, w: 240, h: 150 },
  banner: { x: 1108, y: 20 },
};

/**
 * The compact table: 1400 by 460, for a phone held sideways.
 *
 * The wheel shrinks less than the layout does, because at this size the ball
 * is only visible in the close-up anyway and the well is what places it.
 * The triple-zero layout shifts 20 units toward the foot: its logo box would
 * otherwise touch the well's brass at the wheel's widest point.
 */
export const COMPACT: RouletteGeometry = {
  kind: 'COMPACT',
  w: 1400,
  h: 460,
  rail: 16,
  footR: 40,
  wheel: { cx: 230, cy: 230, r: 172 },
  closeUp: { cx: 560, cy: 230, size: 640 },
  marquee: null,
  tray: null,
  bank: { x: 230, y: 424 },
  grid: {
    x: 452,
    y: 16,
    zeroW: 64,
    cellW: 64,
    cellH: 96,
    colW: 60,
    dozensH: 58,
    outsideH: 66,
    zeroPoint: 20,
    logoW: 36,
    logoPoint: 12,
    tripleShift: 20,
  },
  racetrack: null,
  plates: null,
  chipR: 15,
  maxChips: 4,
  type: { number: 30, zero: 32, dozen: 20, outside: 20, twoToOne: 14, track: 17, sector: 12, signature: 0 },
  lamp: { x: 868, y: 166 },
  signature: null,
  resultPlate: { cx: 1090, cy: 230, w: 210, h: 130 },
  banner: { x: 898, y: 8 },
};

/** Leave a row between the track and the seat plates for the single-zero finales. */
const SINGLE_FULL: RouletteGeometry = { ...FULL, racetrack: { ...FULL.racetrack!, y: 423 } };

/**
 * Which geometry a container of this shape wants. FULL's own proportions are
 * 0.455 of height per unit of width and COMPACT's 0.344; below 0.40 the full
 * table would be scaled down by its depth and leave the width empty.
 */
export function geometryFor(width: number, height: number, wheel?: WheelKind): RouletteGeometry {
  if (width > 0 && height > 0 && height / width < 0.4) return COMPACT;
  return wheel === 'EUROPEAN' ? SINGLE_FULL : FULL;
}

/** The whole drawing, rail included: what the surface scales to fit. */
export function outerSize(g: RouletteGeometry): { w: number; h: number } {
  return { w: g.w + g.rail * 2, h: g.h + g.rail * 2 };
}

/* ------------------------------------------------------------------ *
 * Shapes
 * ------------------------------------------------------------------ */

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The table's outline, grown outward by `grow` units (inward for a negative
 * one).
 *
 * The head is a semicircle about the wheel and the foot has rounded corners.
 * One function rather than three paths, because the wood, the padded bumper
 * and the cloth are one shape at three sizes and the point of the rail is that
 * it is the same width all the way round. The head is drawn as two quarter
 * arcs: a single half-circle arc has an ambiguous large-arc flag, and an SVG
 * renderer is free to take the other half.
 */
export function tableShape(g: RouletteGeometry, grow = 0): string {
  const c = g.h / 2;
  const R = c + grow;
  const f = g.footR;
  const fr = Math.max(0.1, f + grow);
  return [
    `M ${c} ${-grow}`,
    `H ${g.w - f}`,
    `A ${fr} ${fr} 0 0 1 ${g.w + grow} ${f}`,
    `V ${g.h - f}`,
    `A ${fr} ${fr} 0 0 1 ${g.w - f} ${g.h + grow}`,
    `H ${c}`,
    `A ${R} ${R} 0 0 1 ${-grow} ${c}`,
    `A ${R} ${R} 0 0 1 ${c} ${-grow}`,
    'Z',
  ].join(' ');
}

/**
 * The arc the signature line is printed on, run left to right over the top of
 * the well so the lettering stands upright.
 */
export function signatureArc(g: RouletteGeometry): string | null {
  if (!g.signature) return null;
  const { r, spread } = g.signature;
  const a = (spread * Math.PI) / 180;
  const dx = r * Math.sin(a);
  const y = r1(g.wheel.cy - r * Math.cos(a));
  return `M ${r1(g.wheel.cx - dx)} ${y} A ${r} ${r} 0 0 1 ${r1(g.wheel.cx + dx)} ${y}`;
}

/**
 * The well's rings are ellipses squashed by the 3D camera's resting pitch, 74
 * degrees. Rounded to six places: the print is rendered on the server as well
 * as in the browser, and a sine is not guaranteed to agree to the last bit
 * between the two, which would make every ring a hydration mismatch.
 */
export const WELL_SQUASH = Math.round(Math.sin((74 * Math.PI) / 180) * 1e6) / 1e6;

/* ------------------------------------------------------------------ *
 * The grid, as a frame
 * ------------------------------------------------------------------ */

/**
 * How near a line a pointer has to be to mean the line rather than the box:
 * as a share of a cell's width across the streets, and of its height across
 * the rows. A quarter and a fifth are what a touch layout at a real table's
 * electronic terminals uses, and they are wide enough that a stack sitting on
 * a line can be clicked anywhere on its face and still add to itself.
 */
export const EDGE_X = 0.24;
export const EDGE_Y = 0.2;

/**
 * The betting area's lines for one wheel, precomputed. Every print, anchor
 * and hit below reads its coordinates off one of these, so the triple-zero
 * shift and the logo box are handled in exactly one place.
 */
export interface GridFrame {
  wheel: WheelKind;
  /** The zero column's left edge: the pentagons' points, or the line against the logo box. */
  zx: number;
  /** The leftmost printed point: the logo box's point on a triple-zero layout, else `zx`. */
  x0: number;
  /** The numbers' left and right edges, and the right edge of the "2 to 1" column. */
  nx0: number;
  nx1: number;
  cx1: number;
  /** The grid's top and bottom, then the bottoms of the dozens and of the even-money row. */
  gy0: number;
  gy1: number;
  dy1: number;
  oy1: number;
  cw: number;
  ch: number;
  /** The line between 0 and 00, halfway down the 2's row. */
  mid: number;
  /** Pointer bands either side of a line, in felt units. */
  bandX: number;
  bandY: number;
  /** The same band on the logo box's side of its line, narrower because the box is. */
  bandLogo: number;
}

const frames = new WeakMap<RouletteGeometry, Map<WheelKind, GridFrame>>();

/** The frame for this geometry and wheel. Cached: every hit test and anchor asks for one. */
export function frameOf(g: RouletteGeometry, wheel: WheelKind): GridFrame {
  let byWheel = frames.get(g);
  if (!byWheel) {
    byWheel = new Map();
    frames.set(g, byWheel);
  }
  let f = byWheel.get(wheel);
  if (!f) {
    f = buildFrame(g, wheel);
    byWheel.set(wheel, f);
  }
  return f;
}

function buildFrame(g: RouletteGeometry, wheel: WheelKind): GridFrame {
  const G = g.grid;
  const shift = wheel === 'TRIPLE' ? G.tripleShift : 0;
  const zx = G.x + shift;
  const nx0 = zx + G.zeroW;
  const nx1 = nx0 + 12 * G.cellW;
  const gy0 = G.y;
  const gy1 = gy0 + 3 * G.cellH;
  const bandX = EDGE_X * G.cellW;
  return {
    wheel,
    zx,
    x0: wheel === 'TRIPLE' ? zx - G.logoW : zx,
    nx0,
    nx1,
    cx1: nx1 + G.colW,
    gy0,
    gy1,
    dy1: gy1 + G.dozensH,
    oy1: gy1 + G.dozensH + G.outsideH,
    cw: G.cellW,
    ch: G.cellH,
    mid: gy0 + 1.5 * G.cellH,
    bandX,
    bandY: EDGE_Y * G.cellH,
    bandLogo: Math.min(bandX, G.logoW * 0.3),
  };
}

/** The box a pointer can bet anywhere inside: zeros to the "2 to 1" boxes, grid to the even-money row. */
export function bettingArea(g: RouletteGeometry, wheel: WheelKind): Rect {
  const f = frameOf(g, wheel);
  return { x: f.x0, y: f.gy0, w: f.cx1 - f.x0, h: f.oy1 - f.gy0 };
}

/** The rectangle of a number from 1 to 36. */
export function numberRect(f: GridFrame, n: number): Rect {
  const { street, row } = gridOf(n);
  return { x: f.nx0 + street * f.cw, y: f.gy0 + (2 - row) * f.ch, w: f.cw, h: f.ch };
}

function rectPath(r: Rect): string {
  return `M ${r1(r.x)} ${r1(r.y)} H ${r1(r.x + r.w)} V ${r1(r.y + r.h)} H ${r1(r.x)} Z`;
}

function polyPath(points: readonly Point[]): string {
  return `${points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${r1(p.x)} ${r1(p.y)}`).join(' ')} Z`;
}

function boundsOf(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Inside a convex polygon, or on its edge. Every zero cell is convex. */
function insideConvex(points: readonly Point[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/**
 * The corners of a green's printed cell.
 *
 * Double zero: two pentagons pointing at the wheel, 00 over 0, each a row and a
 * half deep, so the line between them meets the middle of the 2 — which is what
 * makes 0-2, 00-2 and the 0-00-2 trio bets at all (N.J.A.C. 13:69F-5.1).
 * Single zero: one pentagon the height of the grid. Triple zero: 0 and 00 as on
 * the double-zero layout but square-ended, and the logo box beyond them the
 * height of the grid, touching those two and no number.
 */
export function zeroPolygon(g: RouletteGeometry, f: GridFrame, pocket: Pocket): Point[] {
  const G = g.grid;
  const zp = G.zeroPoint;
  const { zx, nx0, gy0, gy1, mid, ch } = f;
  if (f.wheel === 'EUROPEAN') {
    return [
      { x: zx, y: mid },
      { x: zx + zp, y: gy0 },
      { x: nx0, y: gy0 },
      { x: nx0, y: gy1 },
      { x: zx + zp, y: gy1 },
    ];
  }
  if (f.wheel === 'AMERICAN') {
    const top = pocket === DOUBLE_ZERO ? gy0 : mid;
    const bottom = pocket === DOUBLE_ZERO ? mid : gy1;
    return [
      { x: zx, y: top + 0.75 * ch },
      { x: zx + zp, y: top },
      { x: nx0, y: top },
      { x: nx0, y: bottom },
      { x: zx + zp, y: bottom },
    ];
  }
  if (pocket === TRIPLE_ZERO) {
    const x = zx - G.logoW;
    return [
      { x, y: mid },
      { x: x + G.logoPoint, y: gy0 },
      { x: zx, y: gy0 },
      { x: zx, y: gy1 },
      { x: x + G.logoPoint, y: gy1 },
    ];
  }
  const top = pocket === DOUBLE_ZERO ? gy0 : mid;
  const bottom = pocket === DOUBLE_ZERO ? mid : gy1;
  return [
    { x: zx, y: top },
    { x: nx0, y: top },
    { x: nx0, y: bottom },
    { x: zx, y: bottom },
  ];
}

/** A printed cell: its outline, where its digit (and a straight-up stack) sits, and its egg. */
export interface CellShape {
  pocket: Pocket;
  d: string;
  rect: Rect;
  centre: Point;
  /** The egg a number is printed in; null for a green, whose colour fills its whole cell. */
  egg: { rx: number; ry: number } | null;
}

/** Where a green's digit and straight-up stack go: the middle of the cell's visual mass. */
function zeroCentre(g: RouletteGeometry, f: GridFrame, pocket: Pocket): Point {
  const G = g.grid;
  if (pocket === TRIPLE_ZERO) {
    // Centred in the box's square part, clear of the band that means its line.
    const left = f.zx - G.logoW + G.logoPoint;
    return { x: (left + f.zx - f.bandLogo) / 2, y: f.mid };
  }
  // A pentagon's weight sits right of its box's middle; 0.58 of the width is its centroid.
  const x = f.wheel === 'TRIPLE' ? f.zx + G.zeroW / 2 : f.zx + 0.58 * G.zeroW;
  if (f.wheel === 'EUROPEAN') return { x, y: f.mid };
  return { x, y: pocket === DOUBLE_ZERO ? f.gy0 + 0.75 * f.ch : f.gy0 + 2.25 * f.ch };
}

export function cellShape(g: RouletteGeometry, wheel: WheelKind, pocket: Pocket): CellShape {
  const f = frameOf(g, wheel);
  if (isZero(pocket)) {
    const points = zeroPolygon(g, f, pocket);
    return { pocket, d: polyPath(points), rect: boundsOf(points), centre: zeroCentre(g, f, pocket), egg: null };
  }
  const rect = numberRect(f, pocket);
  return {
    pocket,
    d: rectPath(rect),
    rect,
    centre: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
    egg: { rx: 0.34 * f.cw, ry: 0.36 * f.ch },
  };
}

/** Every printed cell on this wheel's layout: the greens first, then 1 to 36. */
export function cellShapes(g: RouletteGeometry, wheel: WheelKind): CellShape[] {
  const w = wheelOf(wheel);
  return [...w.zeros, ...Array.from({ length: 36 }, (_, i) => i + 1)].map((p) => cellShape(g, wheel, p));
}

/* ------------------------------------------------------------------ *
 * The outside boxes
 * ------------------------------------------------------------------ */

/** A printed outside box. RED, BLACK and GREEN are printed as a lozenge inside theirs. */
export interface PrintedBox {
  bet: BetId;
  kind: 'COLUMN' | 'DOZEN' | 'OUTSIDE';
  rect: Rect;
  centre: Point;
  /** The lozenge's four corners, top first, for the three colour boxes; null elsewhere. */
  diamond: Point[] | null;
}

/**
 * The even-money row, left to right as the regulator's drawing has it. The
 * triple-zero layout squeezes a green lozenge between the red and the black,
 * which is where the Sands rule sheet puts it.
 */
export function outsideOrder(wheel: WheelKind): BetId[] {
  return wheel === 'TRIPLE'
    ? ['low', 'even', 'red', 'green', 'black', 'odd', 'high']
    : ['low', 'even', 'red', 'black', 'odd', 'high'];
}

const COLOUR_BOXES: ReadonlySet<BetId> = new Set(['red', 'black', 'green']);

function printedBox(bet: BetId, kind: PrintedBox['kind'], rect: Rect): PrintedBox {
  const centre = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  let diamond: Point[] | null = null;
  if (COLOUR_BOXES.has(bet)) {
    const hw = (0.68 * rect.w) / 2;
    const hh = (0.62 * rect.h) / 2;
    diamond = [
      { x: centre.x, y: centre.y - hh },
      { x: centre.x + hw, y: centre.y },
      { x: centre.x, y: centre.y + hh },
      { x: centre.x - hw, y: centre.y },
    ];
  }
  return { bet, kind, rect, centre, diamond };
}

/** One outside box, or null for an id that is not one on this wheel's layout. */
function outsideBox(f: GridFrame, bet: BetId): PrintedBox | null {
  const [head, tail] = bet.split(':');
  if (head === 'column') {
    // Column 1 is the near row, 1-4-7…34, whose box is the bottom one.
    const c = Number(tail);
    return printedBox(bet, 'COLUMN', { x: f.nx1, y: f.gy0 + (3 - c) * f.ch, w: f.cx1 - f.nx1, h: f.ch });
  }
  if (head === 'dozen') {
    const d = Number(tail);
    return printedBox(bet, 'DOZEN', { x: f.nx0 + (d - 1) * 4 * f.cw, y: f.gy1, w: 4 * f.cw, h: f.dy1 - f.gy1 });
  }
  const order = outsideOrder(f.wheel);
  const i = order.indexOf(bet);
  if (i < 0) return null;
  const w = (f.nx1 - f.nx0) / order.length;
  return printedBox(bet, 'OUTSIDE', { x: f.nx0 + i * w, y: f.dy1, w, h: f.oy1 - f.dy1 });
}

/** Every outside box on this wheel's layout: the three columns, the three dozens, then the even-money row. */
export function outsideBoxes(g: RouletteGeometry, wheel: WheelKind): PrintedBox[] {
  const f = frameOf(g, wheel);
  const ids = ['column:1', 'column:2', 'column:3', 'dozen:1', 'dozen:2', 'dozen:3', ...outsideOrder(wheel)];
  return ids.map((id) => outsideBox(f, id)!);
}

/* ------------------------------------------------------------------ *
 * Where chips sit
 * ------------------------------------------------------------------ */

const split = (a: Pocket, b: Pocket) => insideBetId('SPLIT', [a, b]);
const trio = (a: Pocket, b: Pocket, c: Pocket) => insideBetId('TRIO', [a, b, c]);

/**
 * The bets along the zero edge — the line between the greens and the 1-2-3
 * street — top to bottom, each with the zone of that line a pointer means it
 * in (as rows down from the grid's top) and where its chip sits.
 *
 * On the double-zero layout the line meets 3 and 00, then the top half of 2
 * with 00, the 0/00 line, the bottom half of 2 with 0, and 1 with 0, so seven
 * bets live on it within 250 units; the trios get a corner's zone and the short
 * splits between them take what is left. Where two anchors are closer than a
 * chip is wide the stacks overlap, as they do on a real layout — the hover
 * light is what says which one a click will add to.
 */
const ZERO_EDGE: Readonly<Record<'double' | 'single', ReadonlyArray<{ upTo: number; bet: BetId; at: number }>>> = {
  double: [
    { upTo: 1 - EDGE_Y, bet: split(DOUBLE_ZERO, 3), at: 0.5 },
    { upTo: 1.125, bet: trio(DOUBLE_ZERO, 2, 3), at: 1 },
    { upTo: 1.375, bet: split(DOUBLE_ZERO, 2), at: 1.25 },
    { upTo: 1.625, bet: trio(ZERO, DOUBLE_ZERO, 2), at: 1.5 },
    { upTo: 1.875, bet: split(ZERO, 2), at: 1.75 },
    { upTo: 2 + EDGE_Y, bet: trio(ZERO, 1, 2), at: 2 },
    { upTo: 3 - EDGE_Y, bet: split(ZERO, 1), at: 2.5 },
  ],
  single: [
    { upTo: 1 - EDGE_Y, bet: split(ZERO, 3), at: 0.5 },
    { upTo: 1 + EDGE_Y, bet: trio(ZERO, 2, 3), at: 1 },
    { upTo: 2 - EDGE_Y, bet: split(ZERO, 2), at: 1.5 },
    { upTo: 2 + EDGE_Y, bet: trio(ZERO, 1, 2), at: 2 },
    { upTo: 3 - EDGE_Y, bet: split(ZERO, 1), at: 2.5 },
  ],
};

function zeroEdge(wheel: WheelKind) {
  return ZERO_EDGE[wheel === 'EUROPEAN' ? 'single' : 'double'];
}

/**
 * The one bet above a trio that involves the greens: the first four (single
 * zero), the five-number line (double zero, and MGM's triple-zero sheet) or the
 * Sands six-number top line. All three sit on the same point: the corner the
 * 0, the 1 and the "1st 12" box share, "the outside line between 0 and 1".
 */
export function cornerBet(layout: Layout): BetSpec | undefined {
  if (!corners.has(layout)) {
    corners.set(layout, layout.bets.find((b) => b.kind === 'FIRST_FOUR' || b.kind === 'FIVE' || b.kind === 'TOP_LINE'));
  }
  return corners.get(layout);
}

const corners = new WeakMap<Layout, BetSpec | undefined>();

/**
 * The 0-00 split's second home: the "Courtesy Line" between the 2nd 12 and
 * 3rd 12 boxes, which Nevada's, New Jersey's and Pennsylvania's rules all
 * offer so a player at the foot of the table need not reach over the layout.
 * Null on a layout without a 00.
 */
export function courtesyAnchor(g: RouletteGeometry, layout: Layout): Point | null {
  if (!layout.byId.has(split(ZERO, DOUBLE_ZERO))) return null;
  const f = frameOf(g, layout.wheel);
  return { x: f.nx0 + 8 * f.cw, y: (f.gy1 + f.dy1) / 2 };
}

function anchorOf(g: RouletteGeometry, f: GridFrame, spec: BetSpec): Point {
  const P = spec.pockets;
  const zeros = P.filter(isZero);
  const nums = P.filter((p) => !isZero(p));
  const cell = (n: number) => numberRect(f, n);

  switch (spec.kind) {
    case 'STRAIGHT': {
      if (zeros.length) return zeroCentre(g, f, P[0]);
      const r = cell(P[0]);
      return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
    case 'SPLIT':
    case 'TRIO': {
      if (zeros.length === 0) {
        // A split of two numbers: across a street (n, n+1) or along a row (n, n+3).
        const [a, b] = nums;
        const ra = cell(a);
        return b === a + 1 ? { x: ra.x + ra.w / 2, y: ra.y } : { x: ra.x + ra.w, y: ra.y + ra.h / 2 };
      }
      if (nums.length === 0) {
        // Greens only: 0-00 on their shared line, and the logo box's own bets on its line.
        if (P.includes(TRIPLE_ZERO)) {
          if (P.length === 3) return { x: f.zx, y: f.mid };
          return { x: f.zx, y: P.includes(DOUBLE_ZERO) ? f.gy0 + 0.75 * f.ch : f.gy0 + 2.25 * f.ch };
        }
        return { x: zeroCentre(g, f, ZERO).x, y: f.mid };
      }
      const edge = zeroEdge(f.wheel).find((e) => e.bet === spec.id);
      if (!edge) throw new Error(`${spec.id} has no place on the zero edge`);
      return { x: f.nx0, y: f.gy0 + edge.at * f.ch };
    }
    case 'STREET': {
      // On the outside line at the dozens' edge of the row, not in a box (N.J.A.C. 13:69F-5.1(e)3).
      const r = cell(nums[0]);
      return { x: r.x + r.w / 2, y: f.gy1 };
    }
    case 'SIX_LINE': {
      // On that same outside line, straddling the two streets' shared corner.
      const r = cell(nums[0]);
      return { x: r.x + r.w, y: f.gy1 };
    }
    case 'CORNER': {
      const r = cell(nums[0]);
      return { x: r.x + r.w, y: r.y };
    }
    case 'FIRST_FOUR':
    case 'FIVE':
    case 'TOP_LINE':
      return { x: f.nx0, y: f.gy1 };
    default: {
      const box = outsideBox(f, spec.id);
      if (!box) throw new Error(`${spec.id} is not printed on this layout`);
      return box.centre;
    }
  }
}

/**
 * Where a bet's chips sit: for every bet in the layout's catalogue, the point
 * the stack's bottom chip is centred on. Null for an id the layout does not
 * book (a stake from another wheel's catalogue, say), so a caller can skip it
 * rather than draw it somewhere arbitrary.
 *
 * `split:0-00` sits on the 0/00 line; `courtesyAnchor` is its other home.
 */
export function betAnchor(g: RouletteGeometry, layout: Layout, betId: BetId): Point | null {
  const spec = layout.byId.get(betId);
  if (!spec) return null;
  return anchorOf(g, frameOf(g, layout.wheel), spec);
}

/**
 * Whether a stack here has room to print its total on the top chip: a
 * straight-up (which sits in the middle of its box) or an outside bet, on the
 * full table only. A split or a corner sits on a line with neighbours all
 * round, and at the compact table's size a chip carries colour, not digits.
 */
export function stackLabelled(g: RouletteGeometry, spec: BetSpec): boolean {
  return g.kind === 'FULL' && (spec.kind === 'STRAIGHT' || !spec.inside);
}

/**
 * The order stacks are painted in: top of the layout first, so a lower stack
 * overlaps the one above it the way it does from a seat at the rail.
 */
export function paintOrder(a: Point, b: Point): number {
  return a.y - b.y || a.x - b.x;
}

/**
 * Which street a stack at this point belongs to, for the dealer's sweep and
 * pay order (`sweepStagger`, `payInsideStagger` in `choreography.ts`): 0 for
 * 1-2-3 up to 11, and -1 for the greens. A stack on the line between two
 * streets counts with the one toward the foot, which is where a dealer's hand
 * sweeping toward the wheel reaches it first.
 */
export function anchorStreet(g: RouletteGeometry, wheel: WheelKind, at: Point): number {
  const f = frameOf(g, wheel);
  if (at.x < f.nx0) return -1;
  return clamp(Math.floor((at.x - f.nx0) / f.cw), 0, 11);
}

/**
 * The seat plates along the players' rail, left to right, for `count` seats:
 * five fill the rail with a 16-unit gap, and fewer are centred on it with a
 * 24-unit gap. Empty on a geometry without plates.
 */
export function plateRects(g: RouletteGeometry, count: number): Rect[] {
  const p = g.plates;
  const n = clamp(Math.round(count), 0, 5);
  if (!p || n === 0) return [];
  const span = p.x1 - p.x0;
  const gap = n === 5 ? (span - 5 * p.w) / 4 : 24;
  const x0 = p.x0 + (span - (n * p.w + (n - 1) * gap)) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (p.w + gap), y: p.y, w: p.w, h: p.h }));
}

/* ------------------------------------------------------------------ *
 * What a pointer means
 * ------------------------------------------------------------------ */

/** The bet under a pointer, and where its chip would go. */
export interface FeltHit {
  bet: BetSpec;
  /** Where the chip lands: the bet's anchor, or the courtesy line's own point. */
  anchor: Point;
  /** The 0-00 split, taken on the courtesy line between the 2nd and 3rd dozens. */
  courtesy: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The bet on the zero edge at height `y`. The last stretch, where the line
 * meets the "1st 12" box, is the corner bet.
 */
function zeroEdgeBet(f: GridFrame, layout: Layout, y: number): BetId | undefined {
  const v = (y - f.gy0) / f.ch;
  for (const e of zeroEdge(f.wheel)) if (v < e.upTo) return e.bet;
  return cornerBet(layout)?.id;
}

/**
 * A point on the numbers, or in the top band of the dozens (`below`), which is
 * read as the bottom band of the 1-4-7 row: a street's chip sits on that line,
 * half on the dozens, and clicking the half that overhangs has to add to it.
 *
 * Inside a cell: the middle is the number; a side band is the line to that
 * neighbour; two bands at once are the corner where they meet. At the grid's
 * dozens edge the line becomes the street, and the corner there the six line.
 * An edge with nothing beyond it (the far side of 3-6-9, the 34-35-36 end) has
 * no bet of its own, so it is the number.
 */
function gridBet(f: GridFrame, layout: Layout, x: number, y: number, below: boolean): BetId | undefined {
  const u = (x - f.nx0) / f.cw;
  const s = clamp(Math.floor(u), 0, 11);
  const fx = u - s;
  let r: number;
  let fy: number;
  if (below) {
    r = 0;
    fy = 1;
  } else {
    const v = (y - f.gy0) / f.ch;
    const fromTop = clamp(Math.floor(v), 0, 2);
    r = 2 - fromTop;
    fy = v - fromTop;
  }
  const L = fx < EDGE_X;
  const R = fx > 1 - EDGE_X;
  const T = fy < EDGE_Y;
  const B = fy > 1 - EDGE_Y;

  if (L && s === 0) return below ? cornerBet(layout)?.id : zeroEdgeBet(f, layout, y);

  // The vertical line in play, as the street to its left; the horizontal one,
  // as the row below it (-1 is the grid's edge against the dozens).
  const vl = L ? s - 1 : R && s < 11 ? s : null;
  const hl = B ? r - 1 : T && r < 2 ? r : null;

  if (vl === null && hl === null) return insideBetId('STRAIGHT', [numberAt(s, r)]);
  if (hl === null) return split(numberAt(vl!, r), numberAt(vl! + 1, r));
  if (vl === null) {
    if (hl < 0) return insideBetId('STREET', [numberAt(s, 0), numberAt(s, 1), numberAt(s, 2)]);
    return split(numberAt(s, hl), numberAt(s, hl + 1));
  }
  if (hl < 0) {
    const first = numberAt(vl, 0);
    return insideBetId('SIX_LINE', [first, first + 1, first + 2, first + 3, first + 4, first + 5]);
  }
  const n = numberAt(vl, hl);
  return insideBetId('CORNER', [n, n + 1, n + 3, n + 4]);
}

/** A point left of the numbers: the greens, their shared lines and the zero edge. */
function zeroBet(g: RouletteGeometry, f: GridFrame, layout: Layout, x: number, y: number): BetId | undefined {
  if (x >= f.nx0 - f.bandX) return zeroEdgeBet(f, layout, y);
  const inCell = (p: Pocket) => insideConvex(zeroPolygon(g, f, p), x, y);
  const onMid = Math.abs(y - f.mid) < f.bandY;

  if (f.wheel === 'EUROPEAN') return inCell(ZERO) ? insideBetId('STRAIGHT', [ZERO]) : undefined;

  if (f.wheel === 'TRIPLE') {
    if (x >= f.zx - f.bandLogo && x < f.zx + f.bandX) {
      if (onMid) return trio(ZERO, DOUBLE_ZERO, TRIPLE_ZERO);
      return y < f.mid ? split(DOUBLE_ZERO, TRIPLE_ZERO) : split(ZERO, TRIPLE_ZERO);
    }
    if (x < f.zx) return inCell(TRIPLE_ZERO) ? insideBetId('STRAIGHT', [TRIPLE_ZERO]) : undefined;
  }

  const cellPocket = y < f.mid ? DOUBLE_ZERO : ZERO;
  if (!inCell(cellPocket)) return undefined;
  return onMid ? split(ZERO, DOUBLE_ZERO) : insideBetId('STRAIGHT', [cellPocket]);
}

/**
 * The bet a pointer at (x, y) is over, or null for bare cloth.
 *
 * Built the way a touch layout at a real table's electronic terminal is: the
 * middle of a box is the box, a band either side of a line is the bet on the
 * line, and where two bands cross is the corner. Streets and six lines are
 * reached from the dozens' edge as well as the numbers', the 0-00 split from
 * the courtesy line as well as its own, and the corner bet from every side of
 * its corner, so every point a stack covers adds to that stack.
 *
 * Only bets in the layout's catalogue can come back: an id that geometry
 * produced but the catalogue lacks is treated as bare cloth.
 */
export function hitTest(g: RouletteGeometry, layout: Layout, x: number, y: number): FeltHit | null {
  const f = frameOf(g, layout.wheel);
  let id: BetId | undefined;
  let courtesy = false;

  if (x >= f.nx0 && x <= f.nx1 && y >= f.gy0 && y <= f.gy1) {
    id = gridBet(f, layout, x, y, false);
  } else if (x >= f.x0 && x < f.nx0 && y >= f.gy0 && y <= f.gy1) {
    id = zeroBet(g, f, layout, x, y);
  } else if (x > f.nx1 && x <= f.cx1 && y >= f.gy0 && y <= f.gy1) {
    id = `column:${3 - clamp(Math.floor((y - f.gy0) / f.ch), 0, 2)}`;
  } else if (x >= f.nx0 && x <= f.nx1 && y > f.gy1 && y <= f.gy1 + f.bandY) {
    id = gridBet(f, layout, x, y, true);
  } else if (x >= f.nx0 - f.bandX && x < f.nx0 && y > f.gy1 && y <= f.gy1 + f.bandY) {
    // The bare cloth under the 0's corner, which the corner bet's stack overhangs.
    id = cornerBet(layout)?.id;
  } else if (x >= f.nx0 && x <= f.nx1 && y > f.gy1 && y <= f.dy1) {
    const courtesyX = f.nx0 + 8 * f.cw;
    if (layout.byId.has(split(ZERO, DOUBLE_ZERO)) && Math.abs(x - courtesyX) < f.bandX) {
      id = split(ZERO, DOUBLE_ZERO);
      courtesy = true;
    } else {
      id = `dozen:${clamp(Math.floor((x - f.nx0) / (4 * f.cw)), 0, 2) + 1}`;
    }
  } else if (x >= f.nx0 && x <= f.nx1 && y > f.dy1 && y <= f.oy1) {
    const order = outsideOrder(layout.wheel);
    id = order[clamp(Math.floor(((x - f.nx0) / (f.nx1 - f.nx0)) * order.length), 0, order.length - 1)];
  }

  const bet = id === undefined ? undefined : layout.byId.get(id);
  if (!bet) return null;
  const anchor = courtesy ? courtesyAnchor(g, layout)! : anchorOf(g, f, bet);
  return { bet, anchor, courtesy };
}

/* ------------------------------------------------------------------ *
 * The racetrack
 * ------------------------------------------------------------------ */

/**
 * The racetrack in the compact table's sheet: the full table's track, in an
 * 820 by 150 SVG of its own.
 */
export const SHEET_TRACK: TrackBox = { x: 10, y: 7, w: 800, h: 136, band: 40 };
export const SHEET_VIEW = { w: 820, h: 150 } as const;

/**
 * A stadium walked by arc length along the middle of its band, starting at the
 * right-hand apex and running clockwise on screen: down round the right end,
 * leftward along the bottom, up round the left end, rightward along the top.
 */
interface TrackFrame {
  box: TrackBox;
  /** The band's centreline radius at the ends, and its inner edge's. */
  rc: number;
  ri: number;
  /** The ends' centres, and the straights' length. */
  xl: number;
  xr: number;
  yc: number;
  L: number;
  /** A quarter of an end, along the centreline. */
  q: number;
  /** The whole centreline. */
  P: number;
}

function trackFrame(box: TrackBox): TrackFrame {
  const R = box.h / 2;
  const rc = R - box.band / 2;
  const xl = box.x + R;
  const xr = box.x + box.w - R;
  const L = xr - xl;
  const q = (Math.PI * rc) / 2;
  return { box, rc, ri: R - box.band, xl, xr, yc: box.y + R, L, q, P: 2 * L + 4 * q };
}

/** A point `off` units outward from the centreline, `s` along it. */
function trackPoint(t: TrackFrame, s: number, off: number): Point {
  const { q, L, P, xl, xr, yc } = t;
  const u = ((s % P) + P) % P;
  const r = t.rc + off;
  const onArc = (cx: number, a: number) => ({ x: cx + r * Math.cos(a), y: yc + r * Math.sin(a) });
  if (u < q) return onArc(xr, u / t.rc);
  if (u < q + L) return { x: xr - (u - q), y: yc + r };
  if (u < 3 * q + L) return onArc(xl, Math.PI / 2 + (u - q - L) / t.rc);
  if (u < 3 * q + 2 * L) return { x: xl + (u - 3 * q - L), y: yc - r };
  return onArc(xr, (3 * Math.PI) / 2 + (u - 3 * q - 2 * L) / t.rc);
}

/**
 * Path commands that walk the band at offset `off` from `s0` to `s1` (either
 * direction), splitting at every place a straight meets an end so that each
 * arc command is under a half turn and cannot flip.
 */
function trackWalk(t: TrackFrame, s0: number, s1: number, off: number): string {
  const { q, L, P } = t;
  const breaks: number[] = [];
  for (let k = -1; k <= 1; k++) {
    for (const b of [0, q, q + L, 2 * q + L, 3 * q + L, 3 * q + 2 * L]) breaks.push(b + k * P);
  }
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  const inner = breaks.filter((b) => b > lo + 1e-6 && b < hi - 1e-6).sort((a, b) => a - b);
  const stops = s1 >= s0 ? [...inner, s1] : [...inner.reverse(), s1];
  const r = t.rc + off;
  let from = s0;
  const cmds: string[] = [];
  for (const to of stops) {
    const m = (((from + to) / 2) % P + P) % P;
    const arc = m < q || (m >= q + L && m < 3 * q + L) || m >= 3 * q + 2 * L;
    const p = trackPoint(t, to, off);
    cmds.push(arc ? `A ${r1(r)} ${r1(r)} 0 0 ${to > from ? 1 : 0} ${r1(p.x)} ${r1(p.y)}` : `L ${r1(p.x)} ${r1(p.y)}`);
    from = to;
  }
  return cmds.join(' ');
}

/** The stadium at `off` units outward from the band's centreline: ±band/2 are its two edges. */
export function trackOutline(box: TrackBox, off: number): string {
  const t = trackFrame(box);
  const p = trackPoint(t, 0, off);
  return `M ${r1(p.x)} ${r1(p.y)} ${trackWalk(t, 0, t.P, off)} Z`;
}

/** One number's cell on the track. */
export interface TrackCell {
  pocket: Pocket;
  /** Its place in the wheel's clockwise order. */
  index: number;
  d: string;
  centre: Point;
}

/**
 * The wheel's pockets around the track in its own clockwise order, each an
 * equal length of the band's centreline, with 0 at the right-hand apex. On the
 * double-zero wheel that puts 00, nineteen pockets on, exactly at the left
 * apex: the two greens face each other across the track as they do across the
 * wheel.
 */
export function trackCells(box: TrackBox, wheel: WheelKind): TrackCell[] {
  const t = trackFrame(box);
  const order = wheelOf(wheel).order;
  const step = t.P / order.length;
  const hb = box.band / 2;
  return order.map((pocket, index) => {
    const s0 = (index - 0.5) * step;
    const s1 = (index + 0.5) * step;
    const a = trackPoint(t, s0, hb);
    const b = trackPoint(t, s1, -hb);
    const d = `M ${r1(a.x)} ${r1(a.y)} ${trackWalk(t, s0, s1, hb)} L ${r1(b.x)} ${r1(b.y)} ${trackWalk(t, s1, s0, -hb)} Z`;
    // Rounded like every other printed coordinate: the ends' centres come off
    // a sine, and the print is rendered on the server as well.
    const c = trackPoint(t, index * step, 0);
    return { pocket, index, d, centre: { x: r2(c.x), y: r2(c.y) } };
  });
}

/** The four named sectors printed inside the single-zero track. */
export type TrackSection = 'TIERS' | 'ORPHELINS' | 'VOISINS' | 'JEU_ZERO';

export const TRACK_SECTIONS: readonly TrackSection[] = ['TIERS', 'ORPHELINS', 'VOISINS', 'JEU_ZERO'];

export interface TrackRegion {
  section: TrackSection;
  d: string;
  /** Where its name is printed. */
  label: Point;
}

/**
 * The three curves that divide the inner field, left to right, each running
 * from the gap between two cells on the top straight to the gap between two on
 * the bottom. The pairs are the sectors' ends: Tiers ends at 33 above and 27
 * below, the Orphelins' top run ends at 9 and its bottom run at 17, and Jeu
 * Zéro spans 12 to 15 through the zero. Taken from the pockets rather than
 * typed as indices, so a change to the wheel order breaks here loudly.
 */
const SECTION_BOUNDS: ReadonlyArray<{ top: [Pocket, Pocket]; bottom: [Pocket, Pocket] }> = [
  { top: [33, 1], bottom: [6, 27] },
  { top: [9, 22], bottom: [25, 17] },
  { top: [28, 12], bottom: [15, 19] },
];

function sectionCurves(t: TrackFrame, wheel: WheelKind) {
  const w = wheelOf(wheel);
  const step = t.P / w.size;
  const yT = t.yc - t.ri;
  const yB = t.yc + t.ri;
  return SECTION_BOUNDS.map(({ top, bottom }) => {
    const gap = (pair: [Pocket, Pocket]) => {
      const a = wheelIndex(w, pair[0]);
      if (wheelIndex(w, pair[1]) !== (a + 1) % w.size) throw new Error(`${pair[0]} and ${pair[1]} are not neighbours`);
      return (a + 0.5) * step;
    };
    return { xT: trackPoint(t, gap(top), 0).x, xB: trackPoint(t, gap(bottom), 0).x, yT, yB };
  });
}

/** Where a boundary curve crosses height y: a cubic whose control points sit at the field's thirds. */
function curveX(c: { xT: number; xB: number; yT: number; yB: number }, y: number): number {
  const t = clamp((y - c.yT) / (c.yB - c.yT), 0, 1);
  const u = 1 - t;
  return c.xT * (u * u * u + 3 * u * u * t) + c.xB * (3 * u * t * t + t * t * t);
}

function curvePath(c: { xT: number; xB: number; yT: number; yB: number }, downward: boolean): string {
  const h = (c.yB - c.yT) / 3;
  return downward
    ? `C ${r1(c.xT)} ${r1(c.yT + h)} ${r1(c.xB)} ${r1(c.yB - h)} ${r1(c.xB)} ${r1(c.yB)}`
    : `C ${r1(c.xB)} ${r1(c.yB - h)} ${r1(c.xT)} ${r1(c.yT + h)} ${r1(c.xT)} ${r1(c.yT)}`;
}

/**
 * The inner field's four regions on the single-zero track — Tiers round the
 * left end, the Orphelins in the middle, Voisins, and Jeu Zéro round the right
 * end about the zero — each bounded by the cells of its first and last numbers
 * and joined across the field by an S-curve, the shape every French track
 * prints. Empty on any other wheel: those sectors are arcs of the single-zero
 * wheel and nowhere else.
 */
export function trackRegions(box: TrackBox, wheel: WheelKind): TrackRegion[] {
  if (wheel !== 'EUROPEAN') return [];
  const t = trackFrame(box);
  const [b1, b2, b3] = sectionCurves(t, wheel);
  const { xl, xr, yc, ri } = t;
  const yT = yc - ri;
  const yB = yc + ri;
  const leftEnd = `A ${ri} ${ri} 0 0 0 ${r1(xl - ri)} ${r1(yc)} A ${ri} ${ri} 0 0 0 ${r1(xl)} ${r1(yB)}`;
  const rightEnd = `A ${ri} ${ri} 0 0 1 ${r1(xr + ri)} ${r1(yc)} A ${ri} ${ri} 0 0 1 ${r1(xr)} ${r1(yB)}`;
  const between = (a: typeof b1, b: typeof b1) =>
    `M ${r1(a.xT)} ${r1(yT)} L ${r1(b.xT)} ${r1(yT)} ${curvePath(b, true)} L ${r1(a.xB)} ${r1(yB)} ${curvePath(a, false)} Z`;
  const mid = (a: number, b: number) => ({ x: (a + b) / 2, y: yc });
  const at = (c: typeof b1) => curveX(c, yc);
  return [
    {
      section: 'TIERS',
      d: `M ${r1(b1.xT)} ${r1(yT)} L ${r1(xl)} ${r1(yT)} ${leftEnd} L ${r1(b1.xB)} ${r1(yB)} ${curvePath(b1, false)} Z`,
      label: mid(xl - ri, at(b1)),
    },
    { section: 'ORPHELINS', d: between(b1, b2), label: mid(at(b1), at(b2)) },
    { section: 'VOISINS', d: between(b2, b3), label: mid(at(b2), at(b3)) },
    {
      section: 'JEU_ZERO',
      d: `M ${r1(b3.xT)} ${r1(yT)} L ${r1(xr)} ${r1(yT)} ${rightEnd} L ${r1(b3.xB)} ${r1(yB)} ${curvePath(b3, false)} Z`,
      label: mid(at(b3), xr + ri),
    },
  ];
}

/** The inner field's middle, where a double- or triple-zero track prints its one line. */
export function trackFieldCentre(box: TrackBox): Point {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

const SECTION_CALL: Readonly<Record<TrackSection, CallBet>> = {
  TIERS: { kind: 'TIERS' },
  ORPHELINS: { kind: 'ORPHELINS' },
  VOISINS: { kind: 'VOISINS' },
  JEU_ZERO: { kind: 'JEU_ZERO' },
};

/** The call bet a section of the track books. */
export function sectionCall(section: TrackSection): CallBet {
  return SECTION_CALL[section];
}

/** What a pointer on the racetrack means. */
export type TrackHit = { kind: 'NUMBER'; pocket: Pocket; call: CallBet } | { kind: 'SECTION'; section: TrackSection; call: CallBet };

/**
 * The call a pointer at (x, y) on a racetrack makes, or null.
 *
 * A number on the band is that number and `each` neighbours either side — the
 * track exists to bet a sector of the wheel, and a plain straight-up is on the
 * layout already. A region of the inner field is its French sector, on the
 * single-zero track only; elsewhere the field is bare cloth.
 */
export function trackHit(box: TrackBox, wheel: WheelKind, x: number, y: number, each: number): TrackHit | null {
  const t = trackFrame(box);
  const { xl, xr, yc, rc, q, L } = t;
  let s: number;
  let off: number;
  if (x >= xl && x <= xr) {
    if (y >= yc) {
      s = q + (xr - x);
      off = y - yc - rc;
    } else {
      s = 3 * q + L + (x - xl);
      off = yc - y - rc;
    }
  } else if (x < xl) {
    let a = Math.atan2(y - yc, x - xl);
    if (a < 0) a += 2 * Math.PI;
    s = q + L + (a - Math.PI / 2) * rc;
    off = Math.hypot(x - xl, y - yc) - rc;
  } else {
    const a = Math.atan2(y - yc, x - xr);
    s = a >= 0 ? a * rc : 3 * q + 2 * L + (a + Math.PI / 2) * rc;
    off = Math.hypot(x - xr, y - yc) - rc;
  }

  const hb = box.band / 2;
  if (Math.abs(off) <= hb) {
    const order = wheelOf(wheel).order;
    const step = t.P / order.length;
    const pocket = order[((Math.round(s / step) % order.length) + order.length) % order.length];
    const n = clamp(Math.round(each), 1, 4);
    return { kind: 'NUMBER', pocket, call: { kind: 'NEIGHBOURS', pocket, each: n } };
  }
  if (off > hb || wheel !== 'EUROPEAN') return null;
  const curves = sectionCurves(t, wheel);
  const passed = curves.filter((c) => x >= curveX(c, y)).length;
  const section = TRACK_SECTIONS[passed];
  return { kind: 'SECTION', section, call: SECTION_CALL[section] };
}
