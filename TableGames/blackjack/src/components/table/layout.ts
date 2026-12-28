/**
 * The table's geometry, and nothing else.
 *
 * Every number that decides where something sits on the felt lives here, so the
 * print (`Felt`), the furniture (`Bed`), the effects (`Fx`) and the React
 * layout (`Surface`) read one description of the table rather than four that
 * have to agree. A flash that lights a circle has to land on the circle that
 * was printed, and a raked chip has to leave from the chip that was there.
 *
 * Units are felt units, scaled to the container once by `Surface`. Nothing
 * downstream measures a pixel.
 */

export interface Point {
  x: number;
  y: number;
}

/**
 * The felt comes in two geometries.
 *
 * A blackjack table needs, from the dealer outward: the dealer's cards, three
 * printed lines, the players' cards, the betting circles, a row of side-bet
 * spots and a nameplate. That is about 520 units of depth, and at 1000 wide it
 * makes a shape close to a real seven-seat layout.
 *
 * A phone held sideways has roughly 290 pixels of height once the header and
 * the button bar have taken theirs, so scaling that shape to fit leaves it
 * about 520 pixels wide in an 844-pixel window — two thirds of the screen is
 * black. Scaling is the wrong answer: what a short table needs is to be a
 * *shallower table*, so the second geometry drops to a single printed line and
 * loses the nameplate, which buys back 150 units of depth and most of the
 * width.
 *
 * Both are described by the same fields, so nothing downstream branches on
 * which one is in use — `Surface` measures the container, picks one, and every
 * coordinate follows from it.
 */
export interface FeltGeometry {
  w: number;
  h: number;
  /**
   * How much room the furniture gets *outside* the cloth.
   *
   * The playing surface keeps the coordinate space it always had, `0 … w` by
   * `0 … h`, and the rail is drawn in a margin around it. The rail used to be a
   * stroke centred on the cloth's own edge, so half of it fell outside the
   * viewBox and was clipped and the other half covered the layout.
   */
  rail: number;
  /** The elliptical bulge the players sit around. */
  arcTop: number;
  arcRx: number;
  arcRy: number;
  /** Centre of the concentric printed arcs, well below the table. */
  arcCy: number;
  /** Radii and half-angles of the printed lines, dealer-outward. */
  insurance: [number, number] | null;
  payout: [number, number];
  rule: [number, number] | null;
  /** Font sizes for those lines. */
  payoutSize: number;
  ruleSize: number;
  insuranceSize: number;
  /** The dealer's cards: their top edge, and how wide a card is drawn. */
  dealerY: number;
  dealerCard: number;
  /** The dealer's chip tray, along their own edge. Money comes and goes here. */
  tray: { x: number; y: number; w: number; h: number };
  /** Betting circles, left to right, and how large each is printed. */
  seats: readonly Point[];
  circle: number;
  /** Card width for a player's hand, and the baseline its bottom sits on. */
  seatCard: number;
  handOffset: number;
  /** From a seat's centre down to the top of its side-bet row. */
  sideBetOffset: number;
  sideBox: { w: number; h: number; gap: number };
  /** The seat's name and bankroll, beside its circle. Null where there is no room. */
  namePlate: { dx: number; dy: number } | null;
  /** Where the shoe and discard tray sit. */
  shoe: Point;
  /** Chip diameter for a main wager. */
  chip: number;
}

/**
 * The full table. Apex heights of 180, 215 and 252 are the whole vertical
 * budget of the printed area: the dealer's cards and total end at about 162
 * and the players' cards begin at about 270, so three lines of type have
 * ninety units to live in. The spreads are chosen so each line's *text* — not
 * its arc — stays clear of the outside seats' cards, which reach in to x ≈ 328.
 */
export const FULL: FeltGeometry = {
  w: 1000,
  h: 560,
  rail: 26,
  arcTop: 300,
  arcRx: 500,
  arcRy: 250,
  arcCy: 800,
  insurance: [620, 20],
  payout: [585, 25],
  rule: [548, 25],
  payoutSize: 26,
  ruleSize: 13.5,
  insuranceSize: 12.5,
  dealerY: 40,
  dealerCard: 68,
  tray: { x: 500, y: 18, w: 236, h: 25 },
  seats: [
    { x: 270, y: 410 },
    { x: 500, y: 436 },
    { x: 730, y: 410 },
  ],
  circle: 42,
  seatCard: 60,
  handOffset: 54,
  sideBetOffset: 44,
  // Six of these and their gaps come to 226. The seats are 230 apart.
  sideBox: { w: 36, h: 34, gap: 2 },
  /*
   * Beside the circle, not under the side bets. An outside seat's plate used to
   * hang 84 units below its circle, where the arc has already closed in: half
   * the bankroll was printed on the rail, and with a real rail it would be
   * printed on wood.
   */
  namePlate: { dx: 52, dy: 0 },
  shoe: { x: 868, y: 92 },
  chip: 34,
};

/**
 * The shallow table, for a window with no height to spare. One printed line
 * instead of three, and no nameplate — the header already carries the
 * bankroll, and on a screen this size there is only one seat in play anyway.
 */
export const COMPACT: FeltGeometry = {
  w: 1000,
  h: 400,
  rail: 16,
  arcTop: 210,
  arcRx: 500,
  arcRy: 185,
  arcCy: 640,
  insurance: null,
  // Apex 150, which is the whole budget: the dealer's total ends at 120 and
  // the players' cards begin at 163, and the 24-degree spread keeps the text
  // inside x 340..660 where no seat's cards reach.
  payout: [490, 24],
  rule: null,
  payoutSize: 24,
  ruleSize: 13,
  insuranceSize: 12,
  dealerY: 20,
  dealerCard: 54,
  tray: { x: 500, y: 9, w: 190, h: 14 },
  // Pulled in from 270/730. The shallow table's arc closes on the rail much
  // faster, and a row of six side-bet spots under an outside seat would hang
  // over the edge of it.
  seats: [
    { x: 300, y: 286 },
    { x: 500, y: 304 },
    { x: 700, y: 286 },
  ],
  circle: 42,
  seatCard: 52,
  handOffset: 48,
  sideBetOffset: 44,
  sideBox: { w: 28, h: 26, gap: 2 },
  namePlate: null,
  shoe: { x: 872, y: 66 },
  chip: 34,
};

/**
 * Which geometry a container of this shape wants.
 *
 * Purely a question of how much height there is per unit of width: below about
 * 0.44 the full table would be scaled down by its depth and leave the width
 * empty, which is exactly what the shallow one exists to avoid.
 */
export function geometryFor(width: number, height: number): FeltGeometry {
  if (width <= 0 || height <= 0) return FULL;
  return height / width < 0.44 ? COMPACT : FULL;
}

/** The whole table including its rail, which is what has to fit on screen. */
export function outerSize(g: FeltGeometry): { w: number; h: number } {
  return { w: g.w + g.rail * 2, h: g.h + g.rail * 2 };
}

/** The viewBox every layer of the table is drawn in, rail and all. */
export function tableViewBox(g: FeltGeometry): string {
  const { w, h } = outerSize(g);
  return `${-g.rail} ${-g.rail} ${w} ${h}`;
}

/* ------------------------------------------------------------------ *
 * Shapes
 * ------------------------------------------------------------------ */

/**
 * The table's outline, optionally grown outward by `grow` units.
 *
 * One function rather than three hand-written paths, because the wood, the
 * padded bumper and the cloth are one shape at three sizes and the point of a
 * rail is that its width is even all the way round. The ellipse keeps its
 * centre and grows its radii, so the straight sides still meet the curve
 * tangentially at exactly `arcTop`.
 */
export function tableShape(g: FeltGeometry, grow = 0): string {
  const x0 = -grow;
  const x1 = g.w + grow;
  return `M ${x0} ${-grow} H ${x1} V ${g.arcTop} A ${g.arcRx + grow} ${g.arcRy + grow} 0 0 1 ${x0} ${g.arcTop} Z`;
}

/** The path for a printed line, as a radius and half-angle about `arcCy`. */
export function lineArc(g: FeltGeometry, [radius, spreadDeg]: readonly [number, number]): string {
  const rad = (spreadDeg * Math.PI) / 180;
  const dx = radius * Math.sin(rad);
  const y = (g.arcCy - radius * Math.cos(rad)).toFixed(1);
  return `M ${(g.w / 2 - dx).toFixed(1)} ${y} A ${radius} ${radius} 0 0 1 ${(g.w / 2 + dx).toFixed(1)} ${y}`;
}

/** How far down the cloth reaches at this x. */
export function clothBottom(g: FeltGeometry, x: number): number {
  const t = (x - g.w / 2) / g.arcRx;
  return t * t >= 1 ? g.arcTop : g.arcTop + g.arcRy * Math.sqrt(1 - t * t);
}

/* ------------------------------------------------------------------ *
 * Where things sit
 * ------------------------------------------------------------------ */

/** Where a seat's cards sit — the bottom edge of the hand. */
export function handSpot(g: FeltGeometry, index: number): Point {
  const spot = g.seats[index];
  return { x: spot.x, y: spot.y - g.handOffset };
}

/** Where a payoff is set down: in the circle, beside the bet it belongs to. */
export function payPoint(g: FeltGeometry, index: number): Point {
  const spot = g.seats[index];
  return { x: spot.x + g.chip * 0.72, y: spot.y + g.chip * 0.3 };
}

/** Where a seat's insurance is written, left of the circle. */
export function insuranceSpot(g: FeltGeometry, index: number): Point {
  const spot = g.seats[index];
  return { x: spot.x - g.circle - 10, y: spot.y };
}

/** Cloth left showing between a side-bet box and the rail. */
const SIDE_MARGIN = 5;

/**
 * The centre of a seat's `i`th side-bet box, of `n`.
 *
 * One row, however many the table books: a second would hang over the rail.
 * Even one row of six does at an outside seat, by its far bottom corner, so the
 * outer half of the row lifts to follow the arc. The lift is whatever the last
 * box needs and eases off toward the seat, which bends the row instead of
 * stepping one box out of it.
 */
export function sideSpot(g: FeltGeometry, seatIndex: number, i: number, n: number): Point {
  const seat = g.seats[seatIndex];
  const { w, h, gap } = g.sideBox;
  const pitch = w + gap;
  const half = ((n - 1) / 2) * pitch;
  const dx = i * pitch - half;
  const y = seat.y + g.sideBetOffset + h / 2;

  const outward = seat.x < g.w / 2 ? -1 : 1;
  const reach = half === 0 ? 0 : Math.max(0, (dx * outward) / half);
  const corner = seat.x + outward * (half + w / 2);
  const over = Math.max(0, y + h / 2 + SIDE_MARGIN - clothBottom(g, corner));

  return { x: seat.x + dx, y: y - over * reach ** 1.3 };
}
