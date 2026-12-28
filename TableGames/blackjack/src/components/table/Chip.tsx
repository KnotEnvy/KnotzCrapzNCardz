'use client';

/**
 * Chips.
 *
 * A denomination is a colour before it is a number — that is the whole design
 * of a casino chip, and it is why the rack works at a glance. The set here is
 * the standard American one: white dollar, red five, green twenty-five, black
 * hundred, purple five hundred, gold thousand.
 *
 * Drawn in SVG, looking slightly down the table at them. From there you see one
 * inlaid face and, under it, a crescent of each chip's side wall, with the edge
 * spots running down through the clay. Those crescents are the difference
 * between a stack of chips and a stack of circles.
 *
 * A stack is drawn chip by chip rather than as one disc with a count on it,
 * because the height of a stack is information a player reads without looking.
 * Above five chips it stops growing and the total takes over, since nobody
 * counts a stack of forty either.
 *
 * `ChipGlyph` is plain SVG with no wrapper, so the chip in the circle and the
 * chip in the air are the same object.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import { fmt } from '@/lib/engine/money';

export interface Denomination {
  cents: number;
  label: string;
  /** Literal hex, not custom properties: the shading below is computed from it. */
  face: string;
  /** The colour of the moulded edge spots. */
  edge: string;
  ink: string;
}

/** In cents, smallest first. The rack renders them in this order. */
export const DENOMINATIONS: readonly Denomination[] = [
  { cents: 100, label: '1', face: '#f1f0ea', edge: '#5d7f9e', ink: '#1b1f26' },
  { cents: 500, label: '5', face: '#c8102e', edge: '#f4f4f2', ink: '#fff5f5' },
  { cents: 2500, label: '25', face: '#1f8a4c', edge: '#f4f4f2', ink: '#f0fff6' },
  { cents: 10_000, label: '100', face: '#1d2027', edge: '#e2e0d8', ink: '#f4f4f2' },
  { cents: 50_000, label: '500', face: '#6d28d9', edge: '#f3e27a', ink: '#f7f2ff' },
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
  // Under a dollar is half of an odd bet handed back. It is still money.
  if (out.length === 0 && cents > 0) out.push(DENOMINATIONS[0]);
  return out;
}

/** Compact amount label: $12.50 reads as 12.5 on a chip face, 125000 as 1.3K. */
export function chipLabel(cents: number): string {
  const dollars = cents / 100;
  if (dollars >= 10_000) return `${Math.round(dollars / 1000)}K`;
  if (dollars >= 1000) return `${Number((dollars / 1000).toFixed(1))}K`;
  return dollars % 1 === 0 ? String(dollars) : dollars.toFixed(2).replace(/0$/, '');
}

/**
 * Which way the chip at `i` in a stack worth `cents` is turned, in degrees.
 *
 * Hashed rather than random. Real chips are set down every which way, but a
 * turn drawn from `Math.random` would be drawn again on each render and every
 * stack on the table would twitch whenever anything else changed.
 */
export function chipTurn(i: number, cents: number): number {
  let h = Math.imul(cents ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) % 360;
}

/* ------------------------------------------------------------------ *
 * One chip
 * ------------------------------------------------------------------ */

/** A colour scaled toward black, so a wall cannot drift from its own face. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * k);
  return `rgb(${c((n >> 16) & 255)} ${c((n >> 8) & 255)} ${c(n & 255)})`;
}

const EDGE_SPOTS = 6;
/** Half the angle one spot covers, in degrees. */
const SPOT_HALF = 9.5;
/** How thick a chip is, as a share of its radius. Also how far a stack rises. */
const THICK = 0.2;

const at = (r: number, deg: number, dy = 0) => {
  const a = (deg * Math.PI) / 180;
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a) + dy).toFixed(2)}`;
};

/**
 * One chip: its wall below, its face on top.
 *
 * The edge spots are placed once and drawn twice, down the wall and across the
 * rim, because on a real chip they are one piece of clay. Only a spot on the
 * near side has a wall to show.
 */
function ChipBody({ r, denom, turn, buried }: { r: number; denom: Denomination; turn: number; buried?: boolean }) {
  const wall = r * THICK;
  const spots = Array.from({ length: EDGE_SPOTS }, (_, i) => (turn + (360 / EDGE_SPOTS) * i) % 360);

  return (
    <g>
      {/* The wall: the face's outline swept straight down. */}
      <path d={`M ${-r} 0 V ${wall} A ${r} ${r} 0 0 0 ${r} ${wall} V 0 Z`} fill={shade(denom.face, 0.52)} />
      {spots.map((deg) => {
        const a = Math.max(0, deg - SPOT_HALF);
        const b = Math.min(180, deg + SPOT_HALF);
        if (a >= b) return null;
        return (
          <path
            key={deg}
            d={`M ${at(r, a)} A ${r} ${r} 0 0 1 ${at(r, b)} L ${at(r, b, wall)} A ${r} ${r} 0 0 0 ${at(r, a, wall)} Z`}
            fill={shade(denom.edge, 0.68)}
          />
        );
      })}
      {/* The groove between this chip and whatever it is standing on. */}
      <path d={`M ${-r} ${wall} A ${r} ${r} 0 0 0 ${r} ${wall}`} fill="none" stroke="#000" strokeWidth={r * 0.05} opacity={0.5} />

      <circle r={r} fill={denom.face} />
      {spots.map((deg) => (
        <path
          key={deg}
          d={`M ${at(r, deg - SPOT_HALF)} A ${r} ${r} 0 0 1 ${at(r, deg + SPOT_HALF)} L ${at(r * 0.74, deg + SPOT_HALF)} A ${r * 0.74} ${r * 0.74} 0 0 0 ${at(r * 0.74, deg - SPOT_HALF)} Z`}
          fill={denom.edge}
          opacity={0.92}
        />
      ))}
      {/* The rim's own edge, lit from over the table and falling off below. */}
      <circle r={r * 0.975} fill="none" stroke="#fff" strokeWidth={r * 0.045} opacity={0.2} />
      <path d={`M ${at(r * 0.97, 15)} A ${r * 0.97} ${r * 0.97} 0 0 1 ${at(r * 0.97, 165)}`} fill="none" stroke="#000" strokeWidth={r * 0.06} opacity={0.24} />

      {/* Everything inside the rim is under the next chip up. */}
      {buried ? null : (
        <>
          {/* The inlay, let into the clay: a dark step, then the paper. */}
          <circle r={r * 0.68} fill={shade(denom.face, 0.5)} />
          <circle r={r * 0.635} fill={denom.face} />
          <circle r={r * 0.635} fill="#fff" opacity={0.07} />
          <circle r={r * 0.565} fill="none" stroke={denom.edge} strokeWidth={r * 0.03} opacity={0.55} />
          <ellipse cy={-r * 0.36} rx={r * 0.52} ry={r * 0.25} fill="#fff" opacity={0.13} />
        </>
      )}
    </g>
  );
}

function ChipText({ r, text, ink }: { r: number; text: string; ink: string }) {
  return (
    <text
      y={r * 0.2}
      textAnchor="middle"
      fontSize={r * (text.length > 3 ? 0.44 : text.length > 2 ? 0.52 : 0.62)}
      fontWeight={700}
      fill={ink}
      style={{ fontFamily: 'var(--font-display)', pointerEvents: 'none' }}
    >
      {text}
    </text>
  );
}

/* ------------------------------------------------------------------ *
 * A stack
 * ------------------------------------------------------------------ */

/**
 * The stack itself, centred on its bottom chip and growing upward.
 *
 * The face carries the total, not the top chip's denomination: only one face is
 * visible, so printing its value would say "5" over thirty dollars.
 */
export const ChipGlyph = React.memo(function ChipGlyph({ cents, r }: { cents: number; r: number }) {
  if (cents <= 0) return null;
  // Largest first is also how a dealer stacks: big money on the bottom.
  const chips = chipBreakdown(cents);
  const top = chips.length - 1;

  return (
    <g>
      <ellipse cy={r * 0.42} cx={r * 0.06} rx={r * 1.1} ry={r * 0.86} fill="#000" opacity={0.26} />
      <ellipse cy={r * 0.3} rx={r * 1.03} ry={r * 0.94} fill="#000" opacity={0.3} />
      {chips.map((d, i) => {
        const turn = chipTurn(i, cents);
        // Nobody stacks chips perfectly square.
        const slip = i === 0 ? 0 : ((turn % 5) - 2) * r * 0.018;
        return (
          <g key={i} transform={`translate(${slip.toFixed(2)} ${(-i * r * THICK).toFixed(2)})`}>
            <ChipBody r={r} denom={d} turn={turn} buried={i < top} />
            {i === top ? <ChipText r={r} text={chipLabel(cents)} ink={d.ink} /> : null}
          </g>
        );
      })}
    </g>
  );
});

/**
 * A wager, drawn as the stack it would be.
 *
 * Takes up the footprint of its bottom chip and lets the rest rise out of it,
 * so a tall stack stands on the middle of the circle instead of being centred
 * on it and sliding down as it grows.
 */
export function ChipStack({ cents, size = 28, className }: { cents: number; size?: number; className?: string }) {
  if (cents <= 0) return null;
  const r = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-r} ${-r} ${size} ${size}`}
      className={cn('block overflow-visible', className)}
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

/** One denomination, as the rack shows it. */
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
  // The face plus the wall under it has to fit the box, with a hair to spare.
  const r = size / (2 + THICK) - 0.4;

  const body = (
    <svg
      width={size}
      height={size}
      viewBox={`${-size / 2} ${-r - 0.4} ${size} ${size}`}
      aria-hidden
      className={cn('chip-face block', selected && 'chip-face--on')}
    >
      <ChipBody r={r} denom={denom} turn={chipTurn(0, denom.cents)} />
      <ChipText r={r} text={denom.label} ink={denom.ink} />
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
