'use client';

/**
 * The racetrack: the wheel's numbers in wheel order round a stadium, for
 * betting a sector of the wheel rather than a patch of the layout.
 *
 * On the single-zero table it is the French track: the inner field divided by
 * S-curves into Tiers, the Orphelins, Voisins du Zéro and Jeu Zéro, each a
 * call bet a dealer places on the layout chip by chip. Every table gets the
 * band of numbers, where pointing at one means that number and its neighbours
 * either side, the count set elsewhere; on the double-zero wheel the track is
 * the Vegas regulators' "five adjacent numbers" wager in its own clothes, and
 * its inner field just says so. The geometry — equal lengths of the band's
 * centreline per pocket, 0 at the right apex — is `layout.ts`'s.
 *
 * Racetrack bets never leave chips on the track. Clicking a sector drops its
 * chips on the layout's own positions (`expandCall`), which is what a dealer
 * does, so this file only prints and lights; a pointer on it is answered by
 * `trackHit`.
 *
 * On the full table the track is printed on the cloth, inside the felt's SVG,
 * under the ink filter and the lamp like the rest of the print
 * (`TrackPrint`, `TrackLight`). On the compact table it opens as a sheet in an
 * SVG of its own (`Racetrack`), which also carries its own hit targets.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import { callPockets } from '@/lib/engine/bets';
import { fmt } from '@/lib/engine/money';
import type { CallBet, Pocket, WheelKind } from '@/lib/engine/types';
import { colourOf, pocketLabel } from '@/lib/engine/wheel';
import { BedDefs } from './Bed';
import { callTitle } from './hit';
import {
  FULL,
  SHEET_TRACK,
  SHEET_VIEW,
  trackCells,
  trackFieldCentre,
  trackHit,
  trackOutline,
  trackRegions,
  type TrackBox,
  type TrackHit,
  type TrackSection,
} from './layout';

/* ------------------------------------------------------------------ *
 * Paint shared with the grid
 * ------------------------------------------------------------------ */

/**
 * The fills a pocket is printed in: a lit, a mid and a shaded tone of red,
 * black or green from top to bottom, so an egg has a little roundness without
 * a colour that is not the cloth's. Bounding-box gradients, so one serves every
 * egg on the table. The stops read the cell tokens from `globals.css` through
 * `var()`, which is why those tokens live in a plain `:root` block.
 */
export function PocketDefs() {
  const grad = (id: string, tone: 'red' | 'black' | 'green') => (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" style={{ stopColor: `var(--cell-${tone}-hi)` }} />
      <stop offset="55%" style={{ stopColor: `var(--cell-${tone})` }} />
      <stop offset="100%" style={{ stopColor: `var(--cell-${tone}-lo)` }} />
    </linearGradient>
  );
  return (
    <>
      {grad('pocketRed', 'red')}
      {grad('pocketBlack', 'black')}
      {grad('pocketGreen', 'green')}
    </>
  );
}

/** The gradient id a pocket's egg (or a green's cell) is filled with. */
export function pocketFill(p: Pocket): string {
  const c = colourOf(p);
  return c === 'RED' ? 'url(#pocketRed)' : c === 'BLACK' ? 'url(#pocketBlack)' : 'url(#pocketGreen)';
}

/* ------------------------------------------------------------------ *
 * The print
 * ------------------------------------------------------------------ */

const REGION_LABEL: Readonly<Record<TrackSection, string>> = {
  TIERS: 'TIERS',
  ORPHELINS: 'ORPHELINS',
  VOISINS: 'VOISINS DU ZÉRO',
  JEU_ZERO: 'ZÉRO',
};

const FIELD_LINE: Readonly<Record<WheelKind, string>> = {
  EUROPEAN: '',
  AMERICAN: 'NEIGHBOURS · 0 AND 00 OPPOSITE',
  TRIPLE: 'NEIGHBOURS · 000 BETWEEN 0 AND 00',
};

function TrackPrintInner({
  box,
  wheel,
  digit = FULL.type.track,
  sector = FULL.type.sector,
}: {
  box: TrackBox;
  wheel: WheelKind;
  /** Type sizes, in the host SVG's units. */
  digit?: number;
  sector?: number;
}) {
  const cells = trackCells(box, wheel);
  const regions = trackRegions(box, wheel);
  const hb = box.band / 2;
  const field = trackFieldCentre(box);
  const egg = { w: 26, h: 22 };
  const xl = box.x + box.h / 2;
  const xr = box.x + box.w - box.h / 2;

  return (
    <g pointerEvents="none">
      {/* The band, cut into the cloth: a dark wash between its two edges. */}
      <path d={`${trackOutline(box, hb)} ${trackOutline(box, -hb)}`} fill="rgba(0,0,0,0.14)" fillRule="evenodd" />
      {/* The field inside it, a shade darker still where the sectors are printed. */}
      <path d={trackOutline(box, -hb)} fill="rgba(0,0,0,0.1)" />

      {/* Each number's cell. Its dividers are the cell outlines, drawn once
          each; the shared edges double up into a slightly firmer line, which
          is how a screen print lays down two passes. */}
      {cells.map((c) => (
        <path key={c.index} d={c.d} fill="none" stroke="var(--color-print-gold)" strokeWidth={1.2} opacity={0.7} />
      ))}

      {/* The field's sectors: gold S-curves between them, names in muted cream. */}
      {regions.map((r) => (
        <path key={r.section} d={r.d} fill="none" stroke="var(--color-print-gold)" strokeWidth={1.2} opacity={0.7} />
      ))}
      {regions.map((r) => (
        <text
          key={`${r.section}-label`}
          x={r.label.x}
          y={r.label.y}
          className="felt-text felt-text--muted"
          style={{ fontSize: sector, letterSpacing: '0.22em' }}
        >
          {REGION_LABEL[r.section]}
        </text>
      ))}
      {regions.length === 0 ? (
        <text x={field.x} y={field.y} className="felt-text felt-text--muted" style={{ fontSize: sector, letterSpacing: '0.22em' }}>
          {FIELD_LINE[wheel]}
        </text>
      ) : null}

      {/* The stadium's two edges, at the layout's boundary weight. */}
      <path d={trackOutline(box, hb)} fill="none" stroke="var(--color-print-gold)" strokeWidth={2.2} opacity={0.92} strokeLinejoin="round" />
      <path d={trackOutline(box, -hb)} fill="none" stroke="var(--color-print-gold)" strokeWidth={1.6} opacity={0.85} />
      {/* Where the lamp catches the top edge of the print. */}
      <path d={`M ${xl} ${box.y + 1.2} H ${xr}`} stroke="#fff" strokeWidth={1} opacity={0.14} />

      {/* The numbers, upright even round the ends: upright is how the grid
          prints them, and a digit turned along a curve is unreadable at a
          phone's scale. */}
      {cells.map((c) => (
        <g key={`n-${c.index}`}>
          <rect
            x={c.centre.x - egg.w / 2}
            y={c.centre.y - egg.h / 2}
            width={egg.w}
            height={egg.h}
            rx={7}
            fill={pocketFill(c.pocket)}
            stroke="rgba(217,184,90,0.55)"
            strokeWidth={0.8}
          />
          <path
            d={`M ${c.centre.x - egg.w / 2 + 5} ${c.centre.y - egg.h / 2 + 1} H ${c.centre.x + egg.w / 2 - 5}`}
            stroke="#fff"
            strokeWidth={0.9}
            opacity={0.2}
          />
          <text
            x={c.centre.x}
            y={c.centre.y + 0.5}
            className="felt-num"
            style={{ fontSize: c.pocket === 38 ? digit * 0.72 : digit, letterSpacing: c.pocket >= 37 ? '-0.03em' : undefined }}
          >
            {pocketLabel(c.pocket)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** The printed track. Memoised on its box and wheel, which is all it depends on. */
export const TrackPrint = React.memo(TrackPrintInner);

/* ------------------------------------------------------------------ *
 * The light
 * ------------------------------------------------------------------ */

/**
 * Light on the track: every cell a hovered bet covers, and a hovered sector in
 * its own printed shape.
 *
 * Every cell and region keeps its own element and only its class changes, so
 * a light arriving and leaving is a 110 ms opacity transition rather than an
 * element appearing — the craps table's hover timing. The whole layer is
 * cheap to re-render: forty groups whose attributes barely change.
 */
export function TrackLight({
  box,
  wheel,
  full,
  faint,
  section,
  blocked,
}: {
  box: TrackBox;
  wheel: WheelKind;
  full: ReadonlySet<Pocket>;
  faint: ReadonlySet<Pocket>;
  section?: TrackSection | null;
  blocked?: boolean;
}) {
  const cells = React.useMemo(() => trackCells(box, wheel), [box, wheel]);
  const regions = React.useMemo(() => trackRegions(box, wheel), [box, wheel]);
  return (
    <g pointerEvents="none" data-light="track">
      {regions.map((r) => (
        <g key={r.section} className={cn('felt-lit', section === r.section && 'felt-lit--on', blocked && 'felt-lit--blocked')}>
          <path d={r.d} className="felt-lit__wash" />
          <path d={r.d} className="felt-lit__edge" />
        </g>
      ))}
      {cells.map((c) => {
        const on = full.has(c.pocket);
        const dim = !on && faint.has(c.pocket);
        return (
          <g
            key={c.index}
            className={cn('felt-lit', on && 'felt-lit--on', dim && 'felt-lit--faint', blocked && 'felt-lit--blocked')}
          >
            <path d={c.d} className="felt-lit__wash" />
            <path d={c.d} className="felt-lit__edge" />
            <rect x={c.centre.x - 13} y={c.centre.y - 11} width={26} height={22} rx={7} className="felt-lit__egg" />
          </g>
        );
      })}
    </g>
  );
}

type Finale = Extract<CallBet, { kind: 'FINALE' }>;
const FINALES: Finale[] = Array.from({ length: 10 }, (_, digit) => ({ kind: 'FINALE', digit }));

/** The same native buttons on the full felt and under the compact track. */
export function FinaleStrip({
  wheel, chip, blocked, onHover, onPick,
}: {
  wheel: WheelKind;
  chip: number;
  blocked: boolean;
  onHover: (call: Finale | null) => void;
  onPick: (call: Finale) => void;
}) {
  // The sheet can unmount or close betting without a pointerleave.
  React.useEffect(() => () => onHover(null), [onHover, blocked, wheel]);
  if (wheel !== 'EUROPEAN') return null;
  return (
    <div role="group" aria-label="Finales en plein" className="finales flex h-full items-center gap-1 font-display">
      <span className="mr-1 tracking-widest text-brass-300 uppercase">Finales en plein</span>
      {FINALES.map((call) => {
        const pockets = callPockets(wheel, call).sort((a, b) => a - b);
        const label = `${callTitle(call)} · ${pockets.map(pocketLabel).join(', ')} · ${fmt(chip * pockets.length)} total`;
        return (
          <button
            key={call.digit}
            type="button"
            disabled={blocked}
            className="h-full flex-1 rounded-md border border-brass-400/40 bg-black/25 text-pit-100 hover:border-brass-300 hover:bg-brass-400/20 focus-visible:bg-brass-400/20 disabled:opacity-40"
            aria-label={label}
            title={label}
            onPointerEnter={() => onHover(call)}
            onPointerLeave={() => onHover(null)}
            onFocus={() => onHover(call)}
            onBlur={() => onHover(null)}
            onClick={() => onPick(call)}
          >
            {call.digit}
          </button>
        );
      })}
      <span className="ml-1 text-pit-200">{fmt(chip)} per number</span>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The sheet
 * ------------------------------------------------------------------ */

/**
 * The track on its own, for the compact table's bottom sheet: the full
 * table's track in an 820 by 150 SVG, on a panel of the same cloth, with a hit
 * target over every cell and sector. `onHover` hears what the pointer is over
 * (null when it leaves), `onPick` what was chosen; both get the `TrackHit`
 * `trackHit` would return, the call already built with `neighbours` either
 * side.
 */
export function Racetrack({
  wheel,
  neighbours,
  full,
  faint,
  section,
  blocked,
  onHover,
  onPick,
  className,
}: {
  wheel: WheelKind;
  /** Neighbours either side of a number, 1 to 4. */
  neighbours: number;
  full?: ReadonlySet<Pocket>;
  faint?: ReadonlySet<Pocket>;
  section?: TrackSection | null;
  blocked?: boolean;
  onHover?: (hit: TrackHit | null) => void;
  onPick?: (hit: TrackHit) => void;
  className?: string;
}) {
  React.useEffect(() => () => onHover?.(null), [onHover]);
  const box = SHEET_TRACK;
  const cells = React.useMemo(() => trackCells(box, wheel), [box, wheel]);
  const regions = React.useMemo(() => trackRegions(box, wheel), [box, wheel]);
  const none = React.useMemo(() => new Set<Pocket>(), []);

  const at = (x: number, y: number) => trackHit(box, wheel, x, y, neighbours);
  const target = (key: string, d: string, hit: TrackHit | null) =>
    hit ? (
      <path
        key={key}
        d={d}
        fill="transparent"
        className={cn('felt-hit', blocked && 'felt-hit--blocked')}
        role="button"
        tabIndex={blocked ? -1 : 0}
        aria-label={callTitle(hit.call)}
        aria-disabled={blocked || undefined}
        onPointerEnter={() => onHover?.(hit)}
        onPointerLeave={() => onHover?.(null)}
        onFocus={() => onHover?.(hit)}
        onBlur={() => onHover?.(null)}
        onClick={() => {
          if (!blocked) onPick?.(hit);
        }}
        onKeyDown={(e) => {
          if (blocked || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          onPick?.(hit);
        }}
      />
    ) : null;

  return (
    <svg
      viewBox={`0 0 ${SHEET_VIEW.w} ${SHEET_VIEW.h}`}
      className={cn('block h-auto w-full', className)}
      role="group"
      aria-label="Racetrack"
    >
      <defs>
        <BedDefs />
        <PocketDefs />
      </defs>
      <rect x={0} y={0} width={SHEET_VIEW.w} height={SHEET_VIEW.h} rx={14} fill="url(#cloth)" />
      <rect x={0} y={0} width={SHEET_VIEW.w} height={SHEET_VIEW.h} rx={14} fill="url(#weave)" />
      <g filter="url(#printInk)">
        <TrackPrint box={box} wheel={wheel} />
      </g>
      <TrackLight box={box} wheel={wheel} full={full ?? none} faint={faint ?? none} section={section} blocked={blocked} />
      <g>
        {regions.map((r) => target(r.section, r.d, at(r.label.x, r.label.y)))}
        {cells.map((c) => target(`c-${c.index}`, c.d, at(c.centre.x, c.centre.y)))}
      </g>
    </svg>
  );
}
