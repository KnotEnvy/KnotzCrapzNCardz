'use client';

/**
 * The reader board.
 *
 * Every Strip roulette table has one: a lit sign on a pole at the head of the
 * table showing the last numbers the wheel has produced, newest at the top.
 * Casinos put them in because play went up when they did — a column of
 * numbers invites a player to see a pattern in it — which is exactly why this
 * one shows the history and nothing else. The hot and cold numbers live in the
 * stats panel, beside the caption that says the wheel has no memory.
 *
 * The board's layout is the convention real ones use: three lanes, red on the
 * left, green in the middle, black on the right, each number offset into its
 * colour's lane, so a run of one colour reads as a straight line and an
 * alternation as a zigzag without reading a digit. A black number is lit
 * white, because a black LED is not a thing and the boards do the same, and
 * the lane says "black" for anyone who cannot tell the colours apart.
 *
 * Two versions, because a phone has no room for a pole: `Marquee` stands on
 * the full table's head in felt units, and `MarqueeStrip` is the compact
 * table's row of eggs in the header, in screen pixels. Both are pure: the
 * history they are given is what they show. The surface decides when a new
 * number arrives — on the dolly's beat, as the dealer marks it, not when the
 * ball lands — and `fresh` says whether the newest one should arrive visibly.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import { fmt } from '@/lib/engine/money';
import type { Pocket, TableLimits } from '@/lib/engine/types';
import { colourOf, pocketCall, pocketLabel } from '@/lib/engine/wheel';
import type { RouletteGeometry } from './layout';

/* ------------------------------------------------------------------ *
 * A pocket, as an egg
 * ------------------------------------------------------------------ */

const TONE = { RED: 'red', BLACK: 'black', GREEN: 'green' } as const;

/**
 * A pocket as the layout prints it: its number in cream on a red, black or
 * green egg, lit from above. HTML, for the header strip, the tooltip and the
 * stats panel; `size` is its height in pixels.
 */
export function PocketEgg({ pocket, size, className }: { pocket: Pocket; size: number; className?: string }) {
  const tone = TONE[colourOf(pocket)];
  const label = pocketLabel(pocket);
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[50%] font-display font-bold leading-none', className)}
      style={{
        width: Math.round(size * (label.length > 2 ? 1.05 : 0.82)),
        height: size,
        fontSize: size * (label.length > 2 ? 0.42 : label.length > 1 ? 0.5 : 0.56),
        letterSpacing: label.length > 1 ? '-0.02em' : undefined,
        color: 'var(--print-cream)',
        background: `linear-gradient(180deg, var(--cell-${tone}-hi) 0%, var(--cell-${tone}) 55%, var(--cell-${tone}-lo) 100%)`,
        boxShadow: 'inset 0 0 0 1px rgba(217,184,90,0.55), inset 0 1px 0 rgba(255,255,255,0.18), 0 1px 2px rgba(0,0,0,0.5)',
      }}
      aria-hidden
    >
      {label}
    </span>
  );
}

/* ------------------------------------------------------------------ *
 * The board on its post
 * ------------------------------------------------------------------ */

type Lane = 'RED' | 'GREEN' | 'BLACK';

/** Where each lane is centred, across the board's glass (116 units wide less its bezel). */
const LANE_X: Readonly<Record<Lane, number>> = { RED: 26, GREEN: 54, BLACK: 82 };
const LED: Readonly<Record<Lane, string>> = { RED: 'led-red', GREEN: 'led-green', BLACK: 'led-white' };

const BEZEL = 4;
const PLATE = 28;
const HEADER = 43;
const NEWEST = 39;
const ROW = 20;
const FOOTER = 22;

/** The top and bottom of row i on the glass: row 0 is the newest, taller than the rest. */
function rowSpan(i: number): [number, number] {
  if (i === 0) return [HEADER, HEADER + NEWEST];
  const top = HEADER + NEWEST + (i - 1) * ROW;
  return [top, top + ROW];
}

/** Runs of three or more consecutive numbers in one lane, newest first: [first row, last row, lane]. */
function streaks(lanes: readonly Lane[]): Array<[number, number, Lane]> {
  const out: Array<[number, number, Lane]> = [];
  let start = 0;
  for (let i = 1; i <= lanes.length; i++) {
    if (i === lanes.length || lanes[i] !== lanes[start]) {
      if (i - start >= 3) out.push([start, i - 1, lanes[start]]);
      start = i;
    }
  }
  return out;
}

/** "17 black, 4 black, 32 red" — the board, read aloud, most recent first. */
function readAloud(numbers: readonly Pocket[]): string {
  return numbers.length ? `Last numbers: ${numbers.map(pocketCall).join('; ')}` : 'No numbers yet';
}

/**
 * The full table's reader board: a brushed-steel frame on a pole standing on
 * the head of the table, a brass plate across the top, the newest number big
 * with the last sixteen under it fading down the glass, and the table's limits
 * in amber at the foot. HTML in felt units — place it inside the surface's
 * scaled layer, where one unit is one pixel — and nothing when the geometry has
 * no board.
 *
 * `spins` is the spin number of the newest entry in `history` (its length,
 * uncapped); it keys the arrival so each number arrives once.
 */
export interface MarqueeProps {
  g: RouletteGeometry;
  /**
   * The numbers the dealer has marked, oldest first, as the table keeps them.
   * The caller lags the newest until the dolly's beat: the table's own history
   * gains the pocket when the spin settles, which is before the board should
   * show it, and never before the ball has come to rest.
   */
  history: readonly Pocket[];
  /** How many spins `history` covers, uncapped: `table.spins` at the moment the newest was marked. */
  spins: number;
  limits: TableLimits;
  /** Whether the newest number has just arrived and should bloom in. */
  fresh?: boolean;
  className?: string;
}

function MarqueeInner({ g, history, spins, limits, fresh = false, className }: MarqueeProps) {
  const m = g.marquee;
  if (!m) return null;
  const shown = history.slice(-(m.rows + 1)).reverse();
  const lanes = shown.map((p) => colourOf(p) as Lane);
  const glassW = m.w - BEZEL * 2;
  const poleX = m.x + m.w / 2;
  const footY = m.poleTo + 2;

  return (
    <div className={cn('pointer-events-none absolute left-0 top-0', className)} role="img" aria-label={readAloud(shown.slice(0, 10))}>
      {/* The pole's contact shadow on the cloth, its foot, and the pole. */}
      <div
        className="absolute rounded-[50%]"
        style={{ left: poleX - 14, top: footY - 3, width: 36, height: 13, background: 'rgba(1,12,6,0.7)', filter: 'blur(3px)' }}
      />
      <div
        className="absolute rounded-[50%]"
        style={{
          left: poleX - 14,
          top: footY - 5,
          width: 28,
          height: 10,
          background: 'radial-gradient(60% 70% at 40% 35%, #4a5058 0%, #1a1d22 70%)',
          boxShadow: '0 1px 0 rgba(0,0,0,0.6)',
        }}
      />
      <div
        className="marquee-steel-pole absolute"
        style={{ left: poleX - 5, top: m.y + m.h - 2, width: 10, height: m.poleTo - (m.y + m.h) + 2 }}
      />

      {/* The board. */}
      <div className="marquee-frame absolute" style={{ left: m.x, top: m.y, width: m.w, height: m.h }}>
        <div
          className="marquee-glass absolute overflow-hidden"
          style={{ left: BEZEL, top: BEZEL, width: glassW, height: m.h - BEZEL * 2 }}
        >
          <div className="marquee-plate absolute left-0 right-0 top-0 flex items-center justify-center" style={{ height: PLATE }}>
            <span className="font-display" style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.24em', paddingLeft: '0.24em' }}>
              ROULETTE
            </span>
          </div>

          {/* Etched dividers stay behind the lamps, including the oversized last result. */}
          {(['RED', 'GREEN', 'BLACK'] as const).map((lane) => (
            <span key={lane} className={cn('marquee-num absolute', LED[lane])}
              style={{ left: LANE_X[lane], top: (PLATE + HEADER) / 2, fontSize: 9, letterSpacing: '0.06em', opacity: 0.66 }}>
              {lane === 'GREEN' ? '0' : lane}
            </span>
          ))}
          {[LANE_X.RED, LANE_X.BLACK].map((x) => (
            <div key={x} className="absolute" style={{
              left: (x + LANE_X.GREEN) / 2, top: PLATE + 3, bottom: FOOTER, width: 1,
              background: 'linear-gradient(#ffebba55, #adcce622 15%, #adcce62b 70%, #adcce60c)',
              boxShadow: '1px 0 0 #0008',
            }} />
          ))}
          {shown.length === 0 ? (
            <div
              className="absolute left-0 right-0 text-center font-display text-pit-500"
              style={{ top: HEADER + 12, fontSize: 9, letterSpacing: '0.18em' }}
            >
              NO SPINS
            </div>
          ) : null}

          {/* The newest number: big, in its lane, with a brass rule under it. */}
          {shown[0] !== undefined ? (
            <div className="absolute left-0 right-0" style={{ top: HEADER, height: NEWEST }}>
              <span
                key={spins}
                className={cn('marquee-num absolute', LED[lanes[0]], fresh && 'marquee-new')}
                style={{ left: LANE_X[lanes[0]], top: NEWEST / 2 - 1, fontSize: 32 }}
              >
                {pocketLabel(shown[0])}
              </span>
              <div
                className="absolute"
                style={{ left: 6, right: 6, bottom: 0, height: 1, background: 'linear-gradient(90deg, transparent, #c9a227 20%, #f0d484 50%, #c9a227 80%, transparent)', opacity: 0.8 }}
              />
            </div>
          ) : null}

          {/* The history, fading down the glass so recency reads without a digit. */}
          <div key={`h-${spins}`} className={cn('absolute left-0 right-0', fresh && 'marquee-push')} style={{ top: 0, height: '100%' }}>
            {shown.slice(1).map((p, j) => {
              const i = j + 1;
              const [top] = rowSpan(i);
              const lane = lanes[i];
              const fade = 1 - ((i - 1) / Math.max(1, m.rows - 1)) * 0.45;
              return (
                <span
                  key={spins - i}
                  className={cn('marquee-num absolute', LED[lane])}
                  style={{ left: LANE_X[lane], top: top + ROW / 2, fontSize: 16, opacity: fade }}
                >
                  {pocketLabel(p)}
                </span>
              );
            })}
            {/* A brass tick beside any run of three or more in one lane. Static:
                a streak is information, not an event. */}
            {streaks(lanes).map(([a, b, lane]) => {
              const top = rowSpan(a)[0] + 4;
              return (
                <div
                  key={`${a}-${lane}`}
                  className="absolute rounded-full"
                  style={{
                    left: LANE_X[lane] - 15,
                    top,
                    width: 2,
                    height: rowSpan(b)[1] - 4 - top,
                    background: 'linear-gradient(180deg, #f0d484, #c9a227 60%, #82691a)',
                    opacity: 0.85,
                  }}
                />
              );
            })}
          </div>

          <div
            className="absolute bottom-0 left-0 right-0 flex items-center justify-center font-display whitespace-nowrap led-amber"
            style={{ height: FOOTER, fontSize: 9, fontWeight: 500, letterSpacing: '0.04em', borderTop: '1px solid rgba(255,181,71,0.14)' }}
          >
            MIN {fmt(limits.minInside)} · MAX {fmt(limits.maxStraight)}
          </div>

          {/* Last, over every lamp behind the glass but not the brass plate. */}
          <div className="marquee-led absolute inset-x-0 bottom-0" style={{ top: PLATE }} />
        </div>
      </div>
    </div>
  );
}

/** Memoised: the page re-renders on every chip placed, and the board changes once a spin. */
export const Marquee = React.memo(MarqueeInner);

/* ------------------------------------------------------------------ *
 * The header strip
 * ------------------------------------------------------------------ */

/**
 * The compact table's reader board: the last ten numbers as the layout's own
 * eggs, newest first and larger, in a row that fits a phone's header. It is
 * the same information as the board on the post, and on a screen this small
 * the eggs' colour does the lanes' work.
 */
export interface MarqueeStripProps {
  /** As `Marquee`'s: the marked numbers, oldest first, lagged to the dolly's beat. */
  history: readonly Pocket[];
  spins: number;
  fresh?: boolean;
  className?: string;
}

function MarqueeStripInner({ history, spins, fresh = false, className }: MarqueeStripProps) {
  const shown = history.slice(-10).reverse();
  return (
    <div className={cn('flex items-center gap-[3px]', className)} role="img" aria-label={readAloud(shown)}>
      {shown.map((p, i) => (
        <PocketEgg
          key={spins - i}
          pocket={p}
          size={i === 0 ? 24 : 16}
          className={cn(i === 0 && fresh && 'marquee-fade', i > 0 && 'opacity-90')}
        />
      ))}
    </div>
  );
}

export const MarqueeStrip = React.memo(MarqueeStripInner);
