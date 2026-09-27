'use client';

/**
 * Chips.
 *
 * A roulette table uses two kinds, and they do two different jobs.
 *
 * **Value chips** are the rack's: white dollar, red five, green twenty-five,
 * black hundred, purple five hundred, gold thousand — the arcade's set, drawn
 * exactly as three-card-poker draws it, because a denomination is a colour
 * before it is a number and a player walking in from the next table already
 * reads them. They choose how much a click places, and they are what winnings
 * arrive in.
 *
 * **Wheel chips** are what sits on the layout. At a real table every player
 * buys in for a colour of their own, with no value printed on it — the value
 * is declared at the buy-in — so that five players can bet the same number
 * and the dealer still knows whose chip is whose. That is why a stack on this
 * felt is drawn in the seat's colour rather than in denominations, and why
 * several seats on one position make one stack in bands of colour, seat 1 at
 * the base, which is exactly what a crowded layout looks like. They are told
 * from value chips at a glance by their rim: eight thin stripes instead of six
 * fat dashes, and a small diamond where a value chip prints its number.
 *
 * Both are SVG rather than CSS discs. Looking down a table you see one inlaid
 * face and, below it, a crescent of each chip's side wall — the chip's own
 * colour in shadow, broken by the spots moulded through it — and drawing that
 * crescent is most of the difference between a stack of chips and a stack of
 * circles. `ChipGlyph` and `WheelStack` are plain SVG groups, so the felt, the
 * dealer's tray and the effects layer all draw the same object.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import { fmt } from '@/lib/engine/money';

export interface Denomination {
  cents: number;
  label: string;
  /** Literal colours, not custom properties: the shading below is computed. */
  face: string;
  edge: string;
  ink: string;
}

/** In cents, smallest first. The rack renders them in this order. */
export const DENOMINATIONS: readonly Denomination[] = [
  { cents: 100, label: '1', face: '#f4f4f2', edge: '#8f9aa8', ink: '#1b1f26' },
  { cents: 500, label: '5', face: '#c8102e', edge: '#f4f4f2', ink: '#fff5f5' },
  { cents: 2500, label: '25', face: '#1f8a4c', edge: '#f4f4f2', ink: '#f0fff6' },
  { cents: 10_000, label: '100', face: '#16181d', edge: '#d8d8d4', ink: '#f4f4f2' },
  { cents: 50_000, label: '500', face: '#6d28d9', edge: '#f0e6ff', ink: '#f5f0ff' },
  { cents: 100_000, label: '1K', face: '#c9a227', edge: '#3b2c06', ink: '#241610' },
];

export function denominationFor(cents: number): Denomination {
  // The largest chip that does not exceed the amount, so $60 shows as a
  // twenty-five and not as sixty dollar chips.
  let best = DENOMINATIONS[0];
  for (const d of DENOMINATIONS) if (d.cents <= cents) best = d;
  return best;
}

/**
 * Break an amount into the chips a dealer would actually stack it as: largest
 * first, capped so a big bet is a short stack of big chips rather than a tower.
 */
export function chipBreakdown(cents: number, maxChips = 5): Denomination[] {
  const out: Denomination[] = [];
  let left = cents;
  for (let i = DENOMINATIONS.length - 1; i >= 0 && out.length < maxChips; i--) {
    const d = DENOMINATIONS[i];
    while (left >= d.cents && out.length < maxChips) {
      out.push(d);
      left -= d.cents;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Shading
 * ------------------------------------------------------------------ */

/**
 * A colour scaled toward black.
 *
 * Derived rather than hand-authored, so a side wall can never drift out of
 * sync with the face it belongs to when someone retunes a denomination.
 */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k);
  const g = Math.round(((n >> 8) & 255) * k);
  const b = Math.round((n & 255) * k);
  return `rgb(${r} ${g} ${b})`;
}

/**
 * A stable pseudo-random turn, in tenths of a degree, for the chip at `i` in
 * a stack seeded `seed`.
 *
 * Deterministic on purpose: a real stack has its edge spots every which way,
 * but rolling that with `Math.random` would re-shuffle every stack on the table
 * on each React render, and the felt would shimmer whenever anything else
 * changed.
 *
 * Integer arithmetic, not the usual `sin(x) · 43758` hash the card tables use.
 * That one multiplies the last bit of a sine by forty thousand, and the
 * server's `Math.sin` and the browser's are allowed to differ in that bit —
 * they do, measurably — so a stack rendered on the server (the dealer's tray
 * always is) came back from hydration with different transforms. `Math.imul`
 * and shifts are exact everywhere.
 */
function spin(i: number, seed: number): number {
  let h = Math.imul((i + 1) ^ Math.imul(Math.round(seed) | 0, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) % 3600) / 10;
}

/* ------------------------------------------------------------------ *
 * The parts of a chip
 * ------------------------------------------------------------------ */

/** The side wall of a chip that has another chip sitting on it. */
function ChipWall({ r, denom }: { r: number; denom: Denomination }) {
  const spots = 12;
  return (
    <g>
      {/* The wall in shadow. Only its lower crescent is ever visible. */}
      <circle r={r} fill={shade(denom.face, 0.5)} />
      {/* Edge spots moulded through the wall. */}
      {Array.from({ length: spots }, (_, i) => (
        <rect
          key={i}
          x={-r * 0.1}
          y={r * 0.52}
          width={r * 0.2}
          height={r * 0.5}
          fill={denom.edge}
          opacity={0.5}
          transform={`rotate(${(360 / spots) * i + 15})`}
        />
      ))}
      {/* Lifted a touch, so what it does not cover is the lit crescent below —
          which is where the light from over the table actually stops. */}
      <circle r={r} cy={-r * 0.1} fill={shade(denom.face, 0.74)} />
    </g>
  );
}

/** The face of the chip on top. */
function ChipFace({ r, denom, ring }: { r: number; denom: Denomination; ring?: string }) {
  const spots = 6;
  return (
    <g>
      <circle r={r} fill={shade(denom.face, 0.55)} />
      <circle r={r * 0.985} fill={denom.face} />
      {/* Edge spots: the printed dashes around the rim. */}
      {Array.from({ length: spots }, (_, i) => (
        <rect
          key={i}
          x={-r * 0.15}
          y={-r}
          width={r * 0.3}
          height={r * 0.26}
          rx={r * 0.05}
          fill={denom.edge}
          opacity={0.8}
          transform={`rotate(${(360 / spots) * i})`}
        />
      ))}
      {/* The inlay, which sits very slightly proud of the moulding. */}
      <circle r={r * 0.66} fill={denom.face} stroke={shade(denom.face, 0.6)} strokeWidth={r * 0.06} />
      <circle
        r={r * 0.78}
        fill="none"
        stroke={denom.edge}
        strokeWidth={r * 0.05}
        strokeDasharray={`${r * 0.16} ${r * 0.13}`}
        opacity={0.32}
      />
      {ring ? <circle r={r * 0.9} fill="none" stroke={ring} strokeWidth={r * 0.11} opacity={0.95} /> : null}
      {/* Overhead light catching the top edge, and the moulding rolling off
          into shadow at the bottom. */}
      <ellipse cx={0} cy={-r * 0.42} rx={r * 0.62} ry={r * 0.32} fill="#fff" opacity={0.13} />
      <ellipse cx={0} cy={r * 0.66} rx={r * 0.52} ry={r * 0.24} fill="#000" opacity={0.14} />
    </g>
  );
}

/* ------------------------------------------------------------------ *
 * A stack, as SVG
 * ------------------------------------------------------------------ */

/** How many chips deep a stack is drawn. */
export function stackDepth(cents: number): number {
  return Math.max(1, Math.min(5, chipBreakdown(cents).length));
}

/** How far each chip in a stack sits above the one below it, as a share of r. */
const RISE = 0.17;

/**
 * How far the top chip of a stack of `chips` sits above the bottom one, in
 * the host's units: where a dolly set on the stack rests, or where a figure
 * rising off it starts.
 */
export function stackRise(chips: number, r: number): number {
  return Math.max(0, chips - 1) * r * RISE;
}

/**
 * The stack itself, drawn about the centre of its bottom chip and growing
 * upward. Plain SVG with no wrapper, so it can be dropped into the felt's own
 * coordinate space or into an `<svg>` of its own.
 */
export function ChipGlyph({
  cents,
  r,
  ring,
  label,
}: {
  cents: number;
  /** Chip radius, in whatever units the host SVG is using. */
  r: number;
  /** An outline in a seat's colour, when whose money it is needs saying. */
  ring?: string;
  /** Overrides the amount printed on the top chip. */
  label?: string;
}) {
  const chips = React.useMemo(() => chipBreakdown(cents), [cents]);
  if (cents <= 0 || chips.length === 0) return null;

  const rise = r * RISE;
  const top = chips.length - 1;
  const crown = chips[top];
  const text = label ?? chipLabel(cents);

  return (
    <g>
      {/* Contact shadow, tight under the base of the stack. */}
      <ellipse cx={0} cy={r * 0.5} rx={r * 1.06} ry={r * 0.33} fill="#000" opacity={0.45} />
      <ellipse cx={0} cy={r * 0.44} rx={r * 0.8} ry={r * 0.22} fill="#000" opacity={0.28} />

      {/*
        Everything below the top chip is a side wall, turned its own way.
        `chipBreakdown` hands them back largest first, which is also the order
        a dealer stacks them in — big money on the bottom — so index 0 is the
        base and each one after it is drawn higher and paints over the one
        below, which is what makes the crescents overlap correctly.
      */}
      {chips.slice(0, top).map((d, i) => (
        <g key={i} transform={`translate(${(spin(i, cents) % 2) - 1} ${-i * rise}) rotate(${spin(i, cents)})`}>
          <ChipWall r={r} denom={d} />
        </g>
      ))}

      <g transform={`translate(0 ${-top * rise})`}>
        <ChipFace r={r} denom={crown} ring={ring} />
        {/*
          The total, not the top chip's own denomination. Only the top face is
          visible in a stack, so printing its value would say "1" over sixty
          dollars of chips; the colours and the height already say which chips
          they are.
        */}
        <text
          y={r * 0.19}
          textAnchor="middle"
          fontSize={r * (text.length > 3 ? 0.46 : text.length > 2 ? 0.54 : 0.62)}
          fontWeight={800}
          fill={crown.ink}
          style={{ fontFamily: 'var(--font-display)', letterSpacing: '0.01em', pointerEvents: 'none' }}
        >
          {text}
        </text>
      </g>
    </g>
  );
}

/** Compact amount label: $12.50 reads as 12.5 on a chip face, 125000 as 1.25K. */
export function chipLabel(cents: number): string {
  const dollars = cents / 100;
  if (dollars >= 10_000) return `${Math.round(dollars / 1000)}K`;
  if (dollars >= 1000) {
    const k = dollars / 1000;
    return `${k % 1 === 0 ? k : k.toFixed(1)}K`;
  }
  return dollars % 1 === 0 ? String(dollars) : dollars.toFixed(2).replace(/0$/, '');
}

/** The box an SVG has to be to hold a stack drawn at this radius. */
export function stackBox(cents: number, r: number) {
  const above = (stackDepth(cents) - 1) * r * RISE + r * 1.05;
  const below = r * 0.9;
  return { w: r * 2.2, h: above + below, minX: -r * 1.1, minY: -above };
}

/* ------------------------------------------------------------------ *
 * On the felt
 * ------------------------------------------------------------------ */

/** A wager sitting on a spot, drawn as the stack it would be. */
export function ChipStack({
  cents,
  size = 28,
  className,
}: {
  cents: number;
  /** Chip diameter, in felt units. */
  size?: number;
  className?: string;
}) {
  const r = size / 2;
  const box = stackBox(cents, r);
  if (cents <= 0) return null;

  return (
    <svg
      width={box.w}
      height={box.h}
      viewBox={`${box.minX} ${box.minY} ${box.w} ${box.h}`}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={`${fmt(cents)} wagered`}
    >
      <ChipGlyph cents={cents} r={r} />
    </svg>
  );
}

/* ------------------------------------------------------------------ *
 * In the rack
 * ------------------------------------------------------------------ */

/** One denomination, as the rack shows it: a single face, no stack. */
export function Chip({
  denom,
  size = 34,
  selected,
  className,
  onClick,
  disabled,
  title,
}: {
  denom: Denomination;
  size?: number;
  selected?: boolean;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
}) {
  const r = size / 2 - 0.5;

  const body = (
    <svg
      width={size}
      height={size}
      viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
      aria-hidden
      className={cn('chip-face block', selected && 'chip-face--on')}
    >
      <ChipFace r={r} denom={denom} />
      <text
        y={r * 0.21}
        textAnchor="middle"
        fontSize={r * (denom.label.length > 2 ? 0.5 : 0.6)}
        fontWeight={800}
        fill={denom.ink}
        style={{ fontFamily: 'var(--font-display)' }}
      >
        {denom.label}
      </text>
    </svg>
  );

  if (!onClick) return <span className={className}>{body}</span>;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? fmt(denom.cents)}
      aria-label={`${fmt(denom.cents)} chip`}
      aria-pressed={selected}
      className={cn(
        'rounded-full transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-30 disabled:hover:translate-y-0',
        selected && 'ring-2 ring-brass-300 ring-offset-2 ring-offset-pit-900',
        className,
      )}
    >
      {body}
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Wheel chips
 * ------------------------------------------------------------------ */

/**
 * The seats' colours, as literal hex so the walls can be shaded from them.
 * Index i is `Seat.colour` i and mirrors `--seat-{i+1}` in `globals.css`; the
 * felt's tests hold the two together, because a stack drawn in one colour
 * beside a seat plate painted in another is a bug nothing else would catch.
 */
export const WHEEL_CHIP_COLOURS: readonly string[] = ['#3ea6e8', '#f0b429', '#e0719b', '#a78bfa', '#f08a3c', '#b8875a'];

/** What the seats' colours are called, for a tooltip or a screen reader. */
export const WHEEL_CHIP_NAMES: readonly string[] = ['Azure', 'Amber', 'Rose', 'Lavender', 'Tangerine', 'Tan'];

/** The hex for a palette index; out-of-range indices wrap, so a bad index is a wrong colour and not a crash. */
export function wheelChipColour(index: number): string {
  const n = WHEEL_CHIP_COLOURS.length;
  return WHEEL_CHIP_COLOURS[((Math.trunc(index) % n) + n) % n];
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

const INK_DARK = '#1b1f26';
const INK_LIGHT = '#ffffff';

/**
 * The ink that reads on a chip of this colour: whichever of near-black and
 * white has the higher contrast against it. Every seat colour here is mid-light
 * — they were picked away from the black and red of the cells — so in practice
 * the answer is dark, and it is computed so that stays true of a new colour.
 */
export function inkOn(hex: string): string {
  const L = luminance(hex);
  const dark = (L + 0.05) / (luminance(INK_DARK) + 0.05);
  const light = (luminance(INK_LIGHT) + 0.05) / (L + 0.05);
  return dark >= light ? INK_DARK : INK_LIGHT;
}

/** One seat's share of a stack: its colour, and how many chips of it are drawn. */
export interface WheelSegment {
  colour: number;
  chips: number;
}

/**
 * How a position's stakes are drawn: one segment per seat with money on it, in
 * the order given (seat order), each at least one chip tall and roughly its
 * stake in `unit`s, the whole trimmed to `cap` chips by taking from the
 * tallest. A seat's chips are never trimmed below one, so a crowded position
 * can exceed the cap by as many seats as there are — every player on a number
 * has to be able to find their colour on it. The count is a picture, not a
 * sum: the amount is in the label and the tooltip.
 */
export function stackSegments(
  stakes: ReadonlyArray<{ colour: number; amount: number }>,
  unit: number,
  cap: number,
): WheelSegment[] {
  const segs = stakes
    .filter((s) => s.amount > 0)
    .map((s) => ({ colour: s.colour, chips: Math.max(1, Math.ceil(s.amount / Math.max(1, unit))) }));
  let total = segs.reduce((n, s) => n + s.chips, 0);
  const limit = Math.max(cap, segs.length);
  while (total > limit) {
    let k = -1;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].chips > 1 && (k < 0 || segs[i].chips >= segs[k].chips)) k = i;
    }
    if (k < 0) break;
    segs[k].chips--;
    total--;
  }
  return segs;
}

/** The side wall of a wheel chip: the value chip's construction, with the wheel chip's eight stripes. */
function WheelChipWall({ r, colour }: { r: number; colour: string }) {
  const stripes = 8;
  return (
    <g>
      <circle r={r} fill={shade(colour, 0.5)} />
      {Array.from({ length: stripes }, (_, i) => (
        <rect
          key={i}
          x={-r * 0.06}
          y={r * 0.52}
          width={r * 0.12}
          height={r * 0.5}
          fill="#f4f4f2"
          opacity={0.55}
          transform={`rotate(${(360 / stripes) * i + 11})`}
        />
      ))}
      <circle r={r} cy={-r * 0.1} fill={shade(colour, 0.74)} />
    </g>
  );
}

/**
 * A wheel chip's face: the seat's colour, eight thin white stripes round the
 * rim, a darker inlay, and a small diamond where a value chip would print its
 * denomination — because it has none.
 */
function WheelChipFace({ r, colour, mark = true }: { r: number; colour: string; mark?: boolean }) {
  const stripes = 8;
  const d = r * 0.14;
  return (
    <g>
      <circle r={r} fill={shade(colour, 0.55)} />
      <circle r={r * 0.985} fill={colour} />
      {Array.from({ length: stripes }, (_, i) => (
        <rect
          key={i}
          x={-r * 0.06}
          y={-r}
          width={r * 0.12}
          height={r * 0.3}
          rx={r * 0.03}
          fill="#f4f4f2"
          opacity={0.85}
          transform={`rotate(${(360 / stripes) * i})`}
        />
      ))}
      <circle r={r * 0.62} fill={shade(colour, 0.8)} stroke={shade(colour, 0.6)} strokeWidth={r * 0.05} />
      {mark ? <polygon points={`0,${-d} ${d},0 0,${d} ${-d},0`} fill={shade(colour, 0.55)} /> : null}
      <ellipse cx={0} cy={-r * 0.42} rx={r * 0.62} ry={r * 0.32} fill="#fff" opacity={0.14} />
      <ellipse cx={0} cy={r * 0.66} rx={r * 0.52} ry={r * 0.24} fill="#000" opacity={0.14} />
    </g>
  );
}

/**
 * A stack of wheel chips, drawn about the centre of its bottom chip and
 * growing upward, in bands of seat colour with the first segment at the base.
 *
 * - `label` prints on the top chip (the position's total, as `chipLabel`
 *   gives it); leave it out where a stack sits on a line with no room.
 * - `underMin` rings the top chip in dashed amber: this stake alone does not
 *   meet the table's minimum for its kind, and the spin will be refused until
 *   it does. It is a mark and not a colour change, because the colour is whose
 *   chips they are.
 * - `prison` rings the stack in brass with a "P" tab: a stake held en prison
 *   from the last spin, locked on the layout until the next one decides it.
 */
export function WheelStack({
  segments,
  r,
  label,
  underMin,
  prison,
  seed = 0,
}: {
  segments: readonly WheelSegment[];
  /** Chip radius, in whatever units the host SVG is using. */
  r: number;
  label?: string;
  underMin?: boolean;
  prison?: boolean;
  /**
   * Turns the walls; pass something stable per position (its anchor's x, say)
   * so neighbours differ. The turn of each chip depends only on this and its
   * place in the stack, so adding a chip puts one on top and leaves the ones
   * under it exactly where they were.
   */
  seed?: number;
}) {
  const chips = segments.flatMap((s) => Array.from({ length: Math.max(0, s.chips) }, () => s.colour));
  if (chips.length === 0) return null;

  const rise = r * RISE;
  const top = chips.length - 1;
  const crown = wheelChipColour(chips[top]);
  const turn = seed;

  return (
    <g>
      {/* A contact shadow in the cloth's own green-black. A neutral one reads
          as a hole cut in a coloured surface. */}
      <ellipse cx={0} cy={r * 0.5} rx={r * 1.06} ry={r * 0.33} fill="#010f07" opacity={0.5} />
      <ellipse cx={0} cy={r * 0.44} rx={r * 0.8} ry={r * 0.22} fill="#010f07" opacity={0.32} />

      {chips.slice(0, top).map((c, i) => (
        <g key={i} transform={`translate(${(spin(i, turn) % 2) - 1} ${-i * rise}) rotate(${spin(i, turn)})`}>
          <WheelChipWall r={r} colour={wheelChipColour(c)} />
        </g>
      ))}

      <g transform={`translate(0 ${-top * rise})`}>
        <WheelChipFace r={r} colour={crown} mark={!label} />
        {label ? (
          <text
            y={r * 0.2}
            textAnchor="middle"
            fontSize={r * (label.length > 3 ? 0.46 : label.length > 2 ? 0.54 : 0.62)}
            fontWeight={800}
            fill={inkOn(crown)}
            style={{ fontFamily: 'var(--font-display)', letterSpacing: '0.01em', pointerEvents: 'none' }}
          >
            {label}
          </text>
        ) : null}
        {underMin ? (
          <circle
            r={r * 1.16}
            fill="none"
            stroke="var(--led-amber)"
            strokeWidth={r * 0.1}
            strokeDasharray={`${r * 0.34} ${r * 0.22}`}
            opacity={0.95}
          />
        ) : null}
        {prison ? (
          <g>
            <circle r={r * 1.14} fill="none" stroke="#d4af37" strokeWidth={r * 0.1} opacity={0.95} />
            {/* Big enough to read at a tablet's scale: the tag is how a player tells a prisoner from a fresh bet. */}
            <g transform={`translate(${r * 0.95} ${-r * 0.95})`}>
              <circle r={r * 0.58} fill="#241610" stroke="#d4af37" strokeWidth={r * 0.09} />
              <text
                y={r * 0.22}
                textAnchor="middle"
                fontSize={r * 0.68}
                fontWeight={700}
                fill="#f0d484"
                style={{ fontFamily: 'var(--font-display)', pointerEvents: 'none' }}
              >
                P
              </text>
            </g>
          </g>
        ) : null}
      </g>
    </g>
  );
}

/** The box an SVG has to be to hold a wheel-chip stack of `chips` at radius r, rings and tabs included. */
export function wheelStackBox(chips: number, r: number) {
  const above = Math.max(0, chips - 1) * r * RISE + r * 1.3;
  const below = r * 1.2;
  return { w: r * 2.6, h: above + below, minX: -r * 1.3, minY: -above };
}

/**
 * A wheel-chip stack in an `<svg>` of its own, for the HTML layer that holds
 * everything that moves. The SVG's origin is the bottom chip's centre: place
 * it with `left: at.x + box.minX, top: at.y + box.minY` (`wheelStackBox`), in
 * felt units, and the stack sits on its anchor.
 */
export function WheelStackSvg({
  segments,
  r,
  label,
  underMin,
  prison,
  seed,
  className,
  style,
  ariaLabel,
}: {
  segments: readonly WheelSegment[];
  r: number;
  label?: string;
  underMin?: boolean;
  prison?: boolean;
  seed?: number;
  className?: string;
  style?: React.CSSProperties;
  /** What a screen reader hears; without one the stack is decoration. */
  ariaLabel?: string;
}) {
  const count = segments.reduce((n, s) => n + Math.max(0, s.chips), 0);
  if (count === 0) return null;
  const box = wheelStackBox(count, r);
  return (
    <svg
      width={box.w}
      height={box.h}
      viewBox={`${box.minX} ${box.minY} ${box.w} ${box.h}`}
      className={cn('overflow-visible', className)}
      style={style}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      <WheelStack segments={segments} r={r} label={label} underMin={underMin} prison={prison} seed={seed} />
    </svg>
  );
}

/**
 * Where the next chip will go: the armed seat's chip at half strength, ringed
 * by a dashed brass circle, drawn at the bet's snapped anchor rather than under
 * the cursor — it answers "which bet is this?" before the click, not after.
 * Pressed, the ring turns solid white on the same frame, the craps table's
 * press rule: a press that eases in reads as lag.
 */
export function GhostChip({ r, colour, pressed }: { r: number; colour: number; pressed?: boolean }) {
  return (
    <g pointerEvents="none">
      <g opacity={0.55}>
        <WheelChipFace r={r} colour={wheelChipColour(colour)} />
      </g>
      <circle
        r={r + 2}
        fill="none"
        stroke={pressed ? '#ffffff' : 'var(--color-brass-300)'}
        strokeWidth={pressed ? 2.5 : 1.5}
        strokeDasharray={pressed ? undefined : '4 3'}
      />
    </g>
  );
}
