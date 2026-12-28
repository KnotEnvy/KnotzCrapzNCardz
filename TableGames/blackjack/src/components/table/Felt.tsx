'use client';

/**
 * The print.
 *
 * The lettering and circles screened onto a blackjack layout: the payout across
 * the top of the arc, the dealer's rule under it, the insurance line inside it,
 * and a betting circle for each seat along the front edge.
 *
 * It is an SVG at a fixed viewBox scaled to the container, so every proportion
 * on the table is fixed and nothing reflows: a phone in landscape and a 32"
 * monitor get the same layout at different sizes, which is what a felt is. The
 * cards and chips are HTML positioned on top of it in the same coordinate
 * space — SVG for the print, DOM for the things that move, because a card flip
 * is a CSS transform and an SVG one is not.
 *
 * The cloth under it and the light over it are `Bed`. Where anything goes is
 * `layout`.
 */

import * as React from 'react';
import { blackjackRatio } from '@/lib/engine/rules';
import type { TableRules } from '@/lib/engine/types';
import { handSpot, lineArc, tableShape, tableViewBox, type FeltGeometry } from './layout';

function FeltInner({
  rules,
  g,
  seatsIn,
  dealerIn,
}: {
  rules: TableRules;
  g: FeltGeometry;
  /** Bit per seat holding cards. A number so that `memo` can compare it. */
  seatsIn: number;
  dealerIn: boolean;
}) {
  const [num, den] = blackjackRatio(rules.blackjackPays);

  return (
    <svg
      viewBox={tableViewBox(g)}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id="arcInk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6f1e2" />
          <stop offset="100%" stopColor="#ddd4bd" />
        </linearGradient>
        {/* Ink sits in the nap, so it carries a little shadow of its own. The
            cheapest thing on the table, and most of why it looks printed. */}
        <filter id="printInk" x="-8%" y="-8%" width="116%" height="116%">
          <feDropShadow dx="0" dy="1.1" stdDeviation="1" floodColor="#010f0c" floodOpacity="0.65" />
        </filter>
        <filter id="handPool" x="-40%" y="-80%" width="180%" height="260%">
          <feGaussianBlur stdDeviation="8" />
        </filter>

        {/* Text arcs, concentric so they cannot cross. */}
        <path id="arc-payout" d={lineArc(g, g.payout)} fill="none" />
        {g.rule ? <path id="arc-rule" d={lineArc(g, g.rule)} fill="none" /> : null}
        {g.insurance ? <path id="arc-insurance" d={lineArc(g, g.insurance)} fill="none" /> : null}
      </defs>

      <g filter="url(#printInk)">
        {/* The boundary of the layout, a finger's width inside the cloth. It
            says where the playing surface ends, whatever the wood is doing. */}
        <path d={tableShape(g, -g.rail * 0.42)} fill="none" stroke="rgba(243,236,216,0.13)" strokeWidth="1.2" />

        <text className="felt-text felt-text--gold" style={{ fontSize: g.payoutSize, letterSpacing: '0.1em' }}>
          <textPath href="#arc-payout" startOffset="50%">
            {`BLACKJACK PAYS ${num} TO ${den}`}
          </textPath>
        </text>

        {g.rule ? (
          <text className="felt-text felt-text--muted" style={{ fontSize: g.ruleSize }}>
            <textPath href="#arc-rule" startOffset="50%">
              {rules.hitsSoft17
                ? 'DEALER MUST DRAW TO 16 AND HIT SOFT 17'
                : 'DEALER MUST DRAW TO 16 AND STAND ON ALL 17s'}
            </textPath>
          </text>
        ) : null}

        {rules.insurance && g.insurance ? (
          <>
            <text className="felt-text felt-text--muted" style={{ fontSize: g.insuranceSize }}>
              <textPath href="#arc-insurance" startOffset="50%">
                INSURANCE PAYS 2 TO 1
              </textPath>
            </text>
            {/* The insurance line itself: the arc a player's chips sit on. */}
            <path
              d={lineArc(g, [g.insurance[0] + 14, g.insurance[1] + 2])}
              fill="none"
              stroke="rgba(241,236,221,0.20)"
              strokeWidth="1.5"
            />
          </>
        ) : null}

        {/* Betting circles. Cut into the cloth: a dark wash, the two printed
            rings, then a hairline where the lamp catches the top of the paint. */}
        {g.seats.map((spot, i) => (
          <g key={i}>
            <circle cx={spot.x} cy={spot.y} r={g.circle} fill="rgba(0,0,0,0.24)" />
            <circle cx={spot.x} cy={spot.y} r={g.circle} fill="none" stroke="url(#arcInk)" strokeWidth="2.5" opacity="0.78" />
            <circle cx={spot.x} cy={spot.y} r={g.circle - 6} fill="none" stroke="url(#arcInk)" strokeWidth="1" opacity="0.4" />
            <path
              d={`M ${spot.x - g.circle * 0.8} ${spot.y - g.circle * 0.6} A ${g.circle} ${g.circle} 0 0 1 ${spot.x + g.circle * 0.8} ${spot.y - g.circle * 0.6}`}
              fill="none"
              stroke="#fff"
              strokeWidth="1"
              opacity="0.28"
            />
          </g>
        ))}
      </g>

      {/* The pool of shadow each hand lies in. Only under cards that are there:
          a shadow on an empty spot reads as a stain. */}
      <g filter="url(#handPool)" fill="#01100d" opacity="0.5">
        {dealerIn ? (
          <ellipse cx={g.w / 2} cy={g.dealerY + g.dealerCard * 1.38} rx={g.dealerCard * 1.15} ry={g.dealerCard * 0.24} />
        ) : null}
        {g.seats.map((_, i) => {
          if (!(seatsIn & (1 << i))) return null;
          const hand = handSpot(g, i);
          return <ellipse key={i} cx={hand.x} cy={hand.y - 26} rx={g.seatCard * 1.1} ry={g.seatCard * 0.24} />;
        })}
      </g>
    </svg>
  );
}

/** Memoised: the table's state changes on every card and the print does not. */
export const Felt = React.memo(FeltInner);
