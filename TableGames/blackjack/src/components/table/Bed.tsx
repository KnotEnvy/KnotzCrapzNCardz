'use client';

/**
 * The table itself: rail, bumper, cloth, chip tray, and the light over it.
 *
 * Read-only furniture. Nothing here knows about seats, bets or the store.
 *
 * The stack is the order light arrives in: wood, then the padded bumper that
 * throws a shadow onto the cloth, then the cloth's weave and nap, then the
 * print, and only then the lamp and the dark it leaves in the corners. The
 * light is drawn *over* the lettering and the circles, which is why it is a
 * separate component: ink that the corner falloff does not dim floats above
 * the table instead of sitting in it.
 *
 * Each layer is its own `<svg>` in one shared viewBox rather than a group in a
 * single one, and that is about cost. The cloth is three turbulence filters
 * over the whole surface and the lamp never stops moving. In one SVG they are
 * one paint, so a lamp drifting a few units would re-run the filters on every
 * frame. Apart, the bed is painted once and the lamp is a layer the compositor
 * slides about on its own.
 */

import * as React from 'react';
import { tableShape, tableViewBox, type FeltGeometry } from './layout';

/** How much of the rail is the padded lip between the wood and the cloth. */
const BUMPER_SHARE = 0.38;

const LAYER = 'pointer-events-none absolute inset-0 h-full w-full';

/* ------------------------------------------------------------------ *
 * Paint
 * ------------------------------------------------------------------ */

function BedDefs({ g }: { g: FeltGeometry }) {
  return (
    <defs>
      {/* ---- Wood ---- */}
      <linearGradient id="bedWood" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#7a4a30" />
        <stop offset="14%" stopColor="#54301f" />
        <stop offset="56%" stopColor="#341c12" />
        <stop offset="100%" stopColor="#1c0e08" />
      </linearGradient>
      {/* Stretched hard along the rail, so it reads as one board bent round the
          table rather than as noise sprinkled on brown. */}
      <filter id="bedGrain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.005 0.85" numOctaves="3" seed="7" />
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0.6" intercept="0" />
        </feComponentTransfer>
      </filter>

      {/* ---- Leather ---- */}
      <linearGradient id="bedBumper" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#2a2120" />
        <stop offset="42%" stopColor="#181211" />
        <stop offset="100%" stopColor="#0a0707" />
      </linearGradient>

      {/* ---- Cloth ---- */}
      {/*
        Five stops of emerald going to teal, lit from the dealer's end and
        nearly black at the players' rail. Every one is darker than it looks as
        though it should be: a casino is a dark room with a lamp over each
        table, and the cards, chips and print all have to come off this.
      */}
      <radialGradient id="cloth" cx="50%" cy="7%" r="96%">
        <stop offset="0%" stopColor="#14836b" />
        <stop offset="24%" stopColor="#0d6555" />
        <stop offset="52%" stopColor="#08463d" />
        <stop offset="78%" stopColor="#042b27" />
        <stop offset="100%" stopColor="#021715" />
      </radialGradient>
      <pattern id="weave" width="4" height="4" patternUnits="userSpaceOnUse">
        <path d="M0 0h4M0 2h4" stroke="rgba(255,255,255,0.030)" strokeWidth="1" />
        <path d="M0 0v4M2 0v4" stroke="rgba(0,0,0,0.060)" strokeWidth="1" />
      </pattern>
      {/* The nap: fine and barely there. Turned up it reads as video noise. */}
      <filter id="clothNap" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="4" stitchTiles="stitch" seed="3" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      {/* A slower blotch under it, which keeps a wide field from looking laminated. */}
      <filter id="clothMottle" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.013" numOctaves="3" seed="11" />
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0.7" intercept="0" />
        </feComponentTransfer>
      </filter>
      {/* The lip's shadow. A fat blurred stroke clipped to the cloth, far
          cheaper than a real inset shadow over a surface this size. */}
      <filter id="bumperCast" x="-14%" y="-14%" width="128%" height="128%">
        <feGaussianBlur stdDeviation="10" />
      </filter>

      {/* ---- Brass ---- */}
      <linearGradient id="brass" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0%" stopColor="#f7e9a8" />
        <stop offset="28%" stopColor="#d4af37" />
        <stop offset="52%" stopColor="#8a6f1c" />
        <stop offset="74%" stopColor="#e0bd47" />
        <stop offset="100%" stopColor="#6d5615" />
      </linearGradient>

      <clipPath id="clothClip">
        <path d={tableShape(g)} />
      </clipPath>
      <clipPath id="woodClip">
        <path d={tableShape(g, g.rail)} />
      </clipPath>
    </defs>
  );
}

/* ------------------------------------------------------------------ *
 * The furniture
 * ------------------------------------------------------------------ */

/**
 * The columns of the dealer's tray, outside in: big money in the middle where
 * the dealer can see it. Colours are the chips' own.
 */
const TRAY_COLUMNS = ['#f4f4f2', '#c8102e', '#1f8a4c', '#23262e', '#6d28d9', '#c9a227', '#6d28d9', '#23262e', '#1f8a4c', '#c8102e', '#f4f4f2'];

/** Where losing chips go and winning ones come from. */
function ChipTray({ g }: { g: FeltGeometry }) {
  const { x, y, w, h } = g.tray;
  const left = x - w / 2;
  const top = y - h / 2;
  const pad = h * 0.16;
  const pitch = (w - pad * 2) / TRAY_COLUMNS.length;
  // Chips lie on edge in a rack, so a column is a run of thin slices.
  const slice = h * 0.11;

  return (
    <g>
      <rect x={left - 1} y={top + 2} width={w + 2} height={h + 1} rx={4} fill="#000" opacity={0.4} />
      <rect x={left} y={top} width={w} height={h} rx={3.5} fill="#0b0d0e" stroke="url(#brass)" strokeWidth={1.1} />
      {TRAY_COLUMNS.map((face, i) => {
        const cx = left + pad + pitch * i;
        const inner = h - pad * 2;
        return (
          <g key={i}>
            <rect x={cx + 0.8} y={top + pad} width={pitch - 1.6} height={inner} rx={1.4} fill={face} />
            {Array.from({ length: Math.floor(inner / slice) }, (_, k) => (
              <rect key={k} x={cx + 0.8} y={top + pad + k * slice} width={pitch - 1.6} height={0.7} fill="#000" opacity={0.42} />
            ))}
            {/* Round stock catches the lamp down its middle and not at its sides. */}
            <rect x={cx + pitch * 0.36} y={top + pad} width={pitch * 0.24} height={inner} fill="#fff" opacity={0.16} />
            <rect x={cx + pitch * 0.74} y={top + pad} width={pitch * 0.2} height={inner} fill="#000" opacity={0.3} />
          </g>
        );
      })}
    </g>
  );
}

/** Everything under the printed layout. */
export const TableBed = React.memo(function TableBed({ g }: { g: FeltGeometry }) {
  const bumper = g.rail * BUMPER_SHARE;
  const wood = tableShape(g, g.rail);
  const cloth = tableShape(g);

  return (
    <svg viewBox={tableViewBox(g)} className={`${LAYER} table-bed`} aria-hidden data-bed="furniture">
      <BedDefs g={g} />

      <path d={wood} fill="url(#bedWood)" />
      {/* Clipped, because a turbulence filter fills its region and the region is
          a rectangle: unclipped it paints grain across the floor. */}
      <g clipPath="url(#woodClip)">
        <path d={wood} filter="url(#bedGrain)" opacity={0.34} style={{ mixBlendMode: 'overlay' }} />
      </g>
      {/* The rail rolls over at its outer edge and catches light on its crown. */}
      <path d={tableShape(g, g.rail - 1)} fill="none" stroke="#140905" strokeWidth={2} opacity={0.75} />
      <path d={tableShape(g, g.rail * 0.74)} fill="none" stroke="#c58a5e" strokeWidth={g.rail * 0.09} opacity={0.2} />

      {/* Leather, with the brass bead set where it meets the wood. */}
      <path d={tableShape(g, bumper)} fill="url(#bedBumper)" />
      <path d={tableShape(g, bumper * 0.5)} fill="none" stroke="#fff" strokeWidth={bumper * 0.24} opacity={0.055} />
      <path d={tableShape(g, bumper)} fill="none" stroke="#000" strokeWidth={g.rail * 0.14} opacity={0.5} />
      <path d={tableShape(g, bumper)} fill="none" stroke="url(#brass)" strokeWidth={Math.max(1.3, g.rail * 0.07)} opacity={0.85} />

      <path d={cloth} fill="url(#cloth)" />
      <g clipPath="url(#clothClip)">
        <path d={cloth} fill="url(#weave)" />
        <path d={cloth} filter="url(#clothMottle)" opacity={0.11} style={{ mixBlendMode: 'overlay' }} />
        <path d={cloth} filter="url(#clothNap)" opacity={0.11} style={{ mixBlendMode: 'overlay' }} />
        <path d={tableShape(g, 9)} fill="none" stroke="#000" strokeWidth={22} opacity={0.55} filter="url(#bumperCast)" />
      </g>
      {/* The seam where the cloth is tucked under the lip. */}
      <path d={cloth} fill="none" stroke="#010d0b" strokeWidth={1.6} opacity={0.9} />

      <ChipTray g={g} />
    </svg>
  );
});

/* ------------------------------------------------------------------ *
 * The light
 * ------------------------------------------------------------------ */

/**
 * The lamp, and the dark it leaves behind. Drawn over the print and under the
 * cards and chips.
 *
 * The falloff is multiplied, so it takes the lettering down with the cloth. The
 * lamp is a pool rather than a wash: a wide, weak cone is indistinguishable
 * from a brighter cloth, and an evenly lit table is a diagram. It fades out
 * inside the rail, so it needs no clip and can move as a plain layer.
 *
 * The sway is a few units of drift over nineteen seconds. It stops dead under
 * `prefers-reduced-motion`.
 */
export const BedLight = React.memo(function BedLight({ g }: { g: FeltGeometry }) {
  return (
    <>
      <svg viewBox={tableViewBox(g)} className={LAYER} style={{ mixBlendMode: 'multiply' }} aria-hidden data-bed="falloff">
        <defs>
          <radialGradient id="cornerFall" cx="50%" cy="34%" r="66%">
            <stop offset="24%" stopColor="#000" stopOpacity="0" />
            <stop offset="54%" stopColor="#000f0c" stopOpacity="0.2" />
            <stop offset="78%" stopColor="#000907" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#000504" stopOpacity="0.78" />
          </radialGradient>
        </defs>
        <path d={tableShape(g)} fill="url(#cornerFall)" />
      </svg>

      <svg viewBox={tableViewBox(g)} className={`${LAYER} lamp-sway`} style={{ mixBlendMode: 'screen' }} aria-hidden data-bed="lamp">
        <defs>
          <radialGradient id="lampCone">
            <stop offset="0%" stopColor="#ffeeb8" stopOpacity="0.13" />
            <stop offset="34%" stopColor="#ffeab0" stopOpacity="0.065" />
            <stop offset="70%" stopColor="#ffe9ae" stopOpacity="0.016" />
            <stop offset="100%" stopColor="#ffeec2" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx={g.w / 2} cy={g.h * 0.42} rx={g.w * 0.47} ry={g.h * 0.54} fill="url(#lampCone)" />
      </svg>
    </>
  );
});
