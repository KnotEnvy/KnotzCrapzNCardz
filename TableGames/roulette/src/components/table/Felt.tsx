'use client';

/**
 * The print.
 *
 * An SVG print of a Strip roulette layout, laid out the way the real one is
 * seen from the players' rail: the wheel in its well at the head, the zeros
 * pointing at it, the thirty-six numbers in red and black eggs inside a gold
 * grid, "2 TO 1" at the foot, the dozens and the even-money boxes below with
 * the red and black printed as lozenges and not as words, and — on the full
 * table — the racetrack under it all and "STRAIGHT UP PAYS 35 TO 1" arced over
 * the wheel. The zeros follow each wheel's own layout exactly: two pentagons
 * for 0 and 00 on the double-zero table, one on the single-zero table, and on
 * the triple-zero table the logo box beyond them.
 *
 * This file is only the ink and the light that answers a pointer. The table it
 * is printed on is `Bed`, the numbers that decide where any of it goes are in
 * `layout`, and what the felt does when a spin settles is the effects layer,
 * which the surface passes in as `children` so it paints last. All of them
 * share one coordinate space and one SVG, so a cell lighting up lands exactly
 * on the cell that was printed.
 *
 * The print is cut into the cloth rather than drawn on it — a dark wash inside
 * each shape, the gold line over it, and a hairline of light along its top
 * edge where the lamp catches the paint — and the whole of it sits under one
 * ink filter whose shadow is the cloth's own green-black. Three-card-poker
 * learned all three of those in its visual pass; they are most of why a layout
 * reads as printed rather than pasted.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import type { Layout } from '@/lib/engine/bets';
import { fmt } from '@/lib/engine/money';
import type { BetId, Pocket, WheelKind } from '@/lib/engine/types';
import { pocketLabel, wheelOf } from '@/lib/engine/wheel';
import { BedClips, BedDefs, ColourTray, TableBed, TableLight, TrayClip } from './Bed';
import { lightSets, type BetInfo } from './hit';
import {
  cellShapes,
  frameOf,
  outsideBoxes,
  signatureArc,
  tableShape,
  trackOutline,
  zeroPolygon,
  type GridFrame,
  type PrintedBox,
  type RouletteGeometry,
  type TrackSection,
} from './layout';
import { PocketEgg } from './Marquee';
import { PocketDefs, pocketFill, TrackLight, TrackPrint } from './Racetrack';

/** What the pointer is over, for the light: the bets a click would place, and whether it can. */
export interface FeltLight {
  /** One bet, or every bet a call places. */
  bets: readonly BetId[];
  /** Pockets to light at full strength as well, whatever bets there are: a number pointed at on the reader board, say. */
  pockets?: readonly Pocket[];
  /** The layout is closed, or the bet cannot be taken: the light goes dark instead of gold. */
  blocked?: boolean;
  /** A racetrack sector under the pointer, lit in its own printed shape. */
  section?: TrackSection | null;
}

export interface FeltProps {
  g: RouletteGeometry;
  /** The catalogue in force; its wheel decides the zeros, and the light reads its bets. */
  layout: Layout;
  light?: FeltLight | null;
  /**
   * "No more bets": a faint veil over the betting area and the racetrack,
   * faded in over 220 ms, so a closed layout looks closed before anybody
   * reaches for it. The effects passed as `children` paint over it.
   */
  veiled?: boolean;
  /** Palette indices of the seated colours, for the dealer's tray. */
  trayColours?: readonly number[];
  /** Extra definitions for layers passed as children (the effects' filters). */
  defs?: React.ReactNode;
  /** Layers on the cloth, painted after the light so the corner falloff cannot grey them out. */
  children?: React.ReactNode;
  className?: string;
}

const NO_COLOURS: readonly number[] = [];

export function Felt({ g, layout, light, veiled = false, trayColours = NO_COLOURS, defs, children, className }: FeltProps) {
  const m = g.rail;
  const arc = signatureArc(g);

  return (
    <svg
      // The playing surface keeps its own coordinate space; the viewBox is
      // opened by the rail's width on every side so the furniture has
      // somewhere to be, and nothing printed has to know there is a rail.
      viewBox={`${-m} ${-m} ${g.w + m * 2} ${g.h + m * 2}`}
      className={cn('absolute inset-0 h-full w-full', className)}
      aria-hidden
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <BedDefs />
        <BedClips g={g} />
        <TrayClip g={g} />
        <PocketDefs />
        {arc ? <path id="signatureArc" d={arc} fill="none" /> : null}
        {defs}
      </defs>

      <TableBed g={g} />

      <PrintedLayout g={g} wheel={layout.wheel} />

      <TableLight g={g} />

      {/* After the light, like the chips on the layout: the tray is an object
          standing on the table, not ink in its cloth, and under the corner
          falloff its columns went to mud. */}
      <ColourTray g={g} colours={trayColours} />

      <FeltLightLayer g={g} layout={layout} light={light ?? null} />

      <BettingVeil g={g} wheel={layout.wheel} on={veiled} />

      {children}
    </svg>
  );
}

/* ------------------------------------------------------------------ *
 * The print
 * ------------------------------------------------------------------ */

const GOLD = 'var(--color-print-gold)';

/** The layout's outer boundary: the greens' points, the grid, the "2 to 1" column and the boxes below. */
function outlinePath(g: RouletteGeometry, f: GridFrame): string {
  const { zx, nx0, nx1, cx1, gy0, gy1, oy1, mid, ch } = f;
  const zp = g.grid.zeroPoint;
  const tail = `H ${cx1} V ${gy1} H ${nx1} V ${oy1} H ${nx0} V ${gy1}`;
  if (f.wheel === 'TRIPLE') {
    const s = zx - g.grid.logoW + g.grid.logoPoint;
    return `M ${s} ${gy0} ${tail} H ${s} L ${zx - g.grid.logoW} ${mid} Z`;
  }
  if (f.wheel === 'EUROPEAN') return `M ${zx + zp} ${gy0} ${tail} H ${zx + zp} L ${zx} ${mid} Z`;
  return `M ${zx + zp} ${gy0} ${tail} H ${zx + zp} L ${zx} ${gy0 + 2.25 * ch} L ${zx + zp} ${mid} L ${zx} ${gy0 + 0.75 * ch} Z`;
}

/** The thin bright line along a box's top edge, a finger in from its corners. */
function litTop(x: number, y: number, w: number, key?: string) {
  return <path key={key} d={`M ${x + 4} ${y + 2} H ${x + w - 4}`} stroke="#fff" strokeWidth={1} opacity={0.12} />;
}

/** "1st 12", with the suffix raised and small, the way the classic cloth sets it. */
function Dozen({ box, size }: { box: PrintedBox; size: number }) {
  const d = Number(box.bet.split(':')[1]);
  const suffix = ['st', 'nd', 'rd'][d - 1];
  return (
    <text x={box.centre.x} y={box.centre.y + 1} className="felt-text" style={{ fontSize: size, letterSpacing: '0.18em' }}>
      {d}
      <tspan style={{ fontSize: size * 0.6 }} dy={-size * 0.3}>
        {suffix}
      </tspan>
      <tspan dy={size * 0.3}> 12</tspan>
    </text>
  );
}

const OUTSIDE_WORD: Readonly<Record<string, string>> = { low: '1-18', even: 'EVEN', odd: 'ODD', high: '19-36' };

/** A red, black or green lozenge: shaded like the eggs, keylined in gold, lit along its upper edges. */
function Lozenge({ box, fill, note }: { box: PrintedBox; fill: string; note?: string }) {
  const [t, r, b, l] = box.diamond!;
  const pts = `${t.x},${t.y} ${r.x},${r.y} ${b.x},${b.y} ${l.x},${l.y}`;
  return (
    <g>
      <polygon points={pts} fill={fill} stroke={GOLD} strokeWidth={1.4} strokeLinejoin="round" opacity={0.95} />
      <path
        d={`M ${l.x + 3} ${l.y} L ${t.x} ${t.y + 2} L ${r.x - 3} ${r.y}`}
        fill="none"
        stroke="#fff"
        strokeWidth={1}
        opacity={0.18}
      />
      {note ? (
        <text x={box.centre.x} y={box.centre.y + 1} className="felt-text" style={{ fontSize: 9, letterSpacing: '0.1em', fill: 'var(--print-cream)' }}>
          {note}
        </text>
      ) : null}
    </g>
  );
}

function PrintedLayoutInner({ g, wheel }: { g: RouletteGeometry; wheel: WheelKind }) {
  const f = frameOf(g, wheel);
  const cells = cellShapes(g, wheel);
  const boxes = outsideBoxes(g, wheel);
  const zeros = wheelOf(wheel).zeros;
  const zp = g.grid.zeroPoint;
  const { zx, nx0, nx1, cx1, gy0, gy1, dy1, cw, ch, mid } = f;

  return (
    <g pointerEvents="none" filter="url(#printInk)">
      {/*
        The boundary of the playing surface, a finger's width inside the
        cloth's edge the way a real felt has it. It tells the eye where the
        table ends independently of the wood, and it gives the empty cloth
        round the head something to be.
      */}
      <path d={tableShape(g, -g.rail * 0.52)} fill="none" stroke="rgba(243,236,216,0.14)" strokeWidth={1.3} />

      {g.signature ? (
        <text className="felt-text felt-text--gold" style={{ fontSize: g.type.signature, letterSpacing: '0.14em' }}>
          <textPath href="#signatureArc" startOffset="50%">
            STRAIGHT UP PAYS 35 TO 1
          </textPath>
        </text>
      ) : null}

      {/* ---- Washes: every shape cut into the cloth ---- */}
      {cells
        .filter((c) => c.egg)
        .map((c) => (
          <rect
            key={`w-${c.pocket}`}
            x={c.rect.x + 1.5}
            y={c.rect.y + 1.5}
            width={c.rect.w - 3}
            height={c.rect.h - 3}
            fill="rgba(0,0,0,0.12)"
          />
        ))}
      {boxes.map((b) => (
        <rect
          key={`w-${b.bet}`}
          x={b.rect.x + 1.5}
          y={b.rect.y + 1.5}
          width={b.rect.w - 3}
          height={b.rect.h - 3}
          fill="rgba(0,0,0,0.12)"
        />
      ))}

      {/* ---- The greens: the colour fills the whole cell ---- */}
      {zeros.map((p) => {
        const pts = zeroPolygon(g, f, p);
        const top = pts.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
        return (
          <g key={`z-${p}`}>
            <path d={cells.find((c) => c.pocket === p)!.d} fill={pocketFill(p)} opacity={0.94} />
            {litTop(top.x, top.y, nx0 - top.x - (p === 38 ? nx0 - zx : 0))}
          </g>
        );
      })}

      {/* ---- The eggs ---- */}
      {cells
        .filter((c) => c.egg)
        .map((c) => {
          const { x, y } = c.centre;
          const { rx, ry } = c.egg!;
          const lx = rx * 0.866;
          const ly = ry * 0.5;
          return (
            <g key={`e-${c.pocket}`}>
              <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={pocketFill(c.pocket)} stroke="rgba(217,184,90,0.55)" strokeWidth={1} />
              {/* The upper third of its rim, lit. */}
              <path
                d={`M ${x - lx} ${y - ly} A ${rx} ${ry} 0 0 1 ${x + lx} ${y - ly}`}
                fill="none"
                stroke="#fff"
                strokeWidth={1}
                opacity={0.18}
              />
            </g>
          );
        })}

      {/* ---- Lines ---- */}
      <g stroke={GOLD} strokeLinecap="round" fill="none">
        {/* The streets, the zero edge and the edge against "2 TO 1". */}
        <g strokeWidth={1.6} opacity={0.85}>
          {Array.from({ length: 13 }, (_, k) => (
            <path key={`v-${k}`} d={`M ${nx0 + k * cw} ${gy0} V ${gy1}`} />
          ))}
          <path d={`M ${nx0} ${gy0 + ch} H ${cx1} M ${nx0} ${gy0 + 2 * ch} H ${cx1}`} />
          {wheel === 'AMERICAN' ? <path d={`M ${zx + zp} ${mid} H ${nx0}`} /> : null}
          {wheel === 'TRIPLE' ? <path d={`M ${zx} ${gy0} V ${gy1} M ${zx} ${mid} H ${nx0}`} /> : null}
        </g>
        {/* The dozens' marks in the grid, a second line beside the 12|13 and
            24|25 boundaries, as the regulator's drawing doubles them. */}
        <g strokeWidth={1} opacity={0.55}>
          <path d={`M ${nx0 + 4 * cw + 3.4} ${gy0 + 3} V ${gy1 - 3} M ${nx0 + 8 * cw + 3.4} ${gy0 + 3} V ${gy1 - 3}`} />
        </g>
        {/* The dozens and the even-money row. */}
        <g strokeWidth={2} opacity={0.9}>
          <path d={`M ${nx0} ${gy1} H ${nx1} M ${nx0} ${dy1} H ${nx1}`} />
          {boxes
            .filter((b) => b.kind !== 'COLUMN' && b.rect.x > nx0 + 1)
            .map((b) => (
              <path key={`s-${b.bet}`} d={`M ${b.rect.x} ${b.rect.y} V ${b.rect.y + b.rect.h}`} />
            ))}
        </g>
        {/* The boundary of the whole betting area, at its heaviest. */}
        <path d={outlinePath(g, f)} strokeWidth={2.6} opacity={0.95} strokeLinejoin="round" />
      </g>

      {/* ---- Where the lamp catches each box's top edge ---- */}
      {boxes.map((b) => litTop(b.rect.x, b.rect.y, b.rect.w, `l-${b.bet}`))}

      {/* ---- Lettering ---- */}
      {cells.map((c) => {
        const label = pocketLabel(c.pocket);
        if (c.pocket === 38) {
          // The logo box: "000" turned along the box, with a diamond each end —
          // the Sands prints its logo here, and a long narrow box reads as a
          // brand mark when its lettering runs the length of it.
          const { x, y } = c.centre;
          const d = 4.5;
          return (
            <g key={`n-${c.pocket}`}>
              <text
                x={x}
                y={y}
                transform={`rotate(-90 ${x} ${y})`}
                className="felt-num felt-num--zero"
                style={{ fontSize: g.type.zero * 0.9, letterSpacing: '0.08em' }}
              >
                000
              </text>
              {[-1, 1].map((s) => (
                <polygon
                  key={s}
                  points={`${x},${y + s * ch * 0.95 - d} ${x + d},${y + s * ch * 0.95} ${x},${y + s * ch * 0.95 + d} ${x - d},${y + s * ch * 0.95}`}
                  fill={GOLD}
                  opacity={0.85}
                />
              ))}
            </g>
          );
        }
        return (
          <text
            key={`n-${c.pocket}`}
            x={c.centre.x}
            y={c.centre.y + 1}
            className={cn('felt-num', !c.egg && 'felt-num--zero')}
            style={{
              fontSize: c.egg ? g.type.number : g.type.zero,
              letterSpacing: label.length > 1 && !c.egg ? '-0.02em' : undefined,
            }}
          >
            {label}
          </text>
        );
      })}

      {boxes.map((b) => {
        if (b.kind === 'COLUMN') {
          return (
            <text
              key={`t-${b.bet}`}
              x={b.centre.x}
              y={b.centre.y + 1}
              className="felt-text felt-text--gold"
              style={{ fontSize: g.type.twoToOne, letterSpacing: '0.12em' }}
            >
              2 TO 1
            </text>
          );
        }
        if (b.kind === 'DOZEN') return <Dozen key={`t-${b.bet}`} box={b} size={g.type.dozen} />;
        if (b.bet === 'red') return <Lozenge key="red" box={b} fill="url(#pocketRed)" />;
        if (b.bet === 'black') return <Lozenge key="black" box={b} fill="url(#pocketBlack)" />;
        if (b.bet === 'green') return <Lozenge key="green" box={b} fill="url(#pocketGreen)" note="11 TO 1" />;
        return (
          <text
            key={`t-${b.bet}`}
            x={b.centre.x}
            y={b.centre.y + 1}
            className="felt-text"
            style={{ fontSize: g.type.outside, letterSpacing: '0.2em' }}
          >
            {OUTSIDE_WORD[b.bet]}
          </text>
        );
      })}

      {g.racetrack ? <TrackPrint box={g.racetrack} wheel={wheel} digit={g.type.track} sector={g.type.sector} /> : null}
    </g>
  );
}

/**
 * The print, memoised on the geometry and the wheel — the only two things it
 * depends on. The felt re-renders on every pointer move over the layout, and
 * this is two hundred shapes under a filter the browser would otherwise be
 * asked to re-rasterise each time.
 */
export const PrintedLayout = React.memo(PrintedLayoutInner);

/* ------------------------------------------------------------------ *
 * The light that answers the pointer
 * ------------------------------------------------------------------ */

/**
 * Every cell the hovered bet covers, lit: a warm wash, a gold keyline and the
 * egg brightened. Warm gold, not win-green, because green light on a green
 * cloth disappears. An outside bet lights its own box fully and its numbers
 * faintly; a racetrack call lights its numbers on the grid and on the track at
 * once, so a player sees both where the sector is on the wheel and where its
 * chips will land. A blocked bet goes dark instead.
 *
 * Every cell keeps its element and only its class changes, so the light
 * arrives and leaves over 110 ms rather than blinking (`.felt-lit` in
 * `felt.css`; immediate under reduced motion).
 */
function FeltLightLayer({ g, layout, light }: { g: RouletteGeometry; layout: Layout; light: FeltLight | null }) {
  const wheel = layout.wheel;
  const cells = React.useMemo(() => cellShapes(g, wheel), [g, wheel]);
  const boxes = React.useMemo(() => outsideBoxes(g, wheel), [g, wheel]);
  const bets = light?.bets;
  const pockets = light?.pockets;
  const sets = React.useMemo(() => {
    const base = lightSets(layout, bets ?? []);
    if (!pockets?.length) return base;
    const full = new Set(base.full);
    for (const p of pockets) full.add(p);
    const faint = new Set([...base.faint].filter((p) => !full.has(p)));
    return { full, faint, boxes: base.boxes };
  }, [layout, bets, pockets]);
  const blocked = !!light?.blocked;

  return (
    <g pointerEvents="none" data-light="layout">
      {boxes.map((b) => (
        <g key={b.bet} className={cn('felt-lit', sets.boxes.has(b.bet) && 'felt-lit--on', blocked && 'felt-lit--blocked')}>
          <rect x={b.rect.x + 1} y={b.rect.y + 1} width={b.rect.w - 2} height={b.rect.h - 2} className="felt-lit__wash" />
          <rect x={b.rect.x + 1} y={b.rect.y + 1} width={b.rect.w - 2} height={b.rect.h - 2} className="felt-lit__edge" />
          {b.diamond ? <polygon points={b.diamond.map((p) => `${p.x},${p.y}`).join(' ')} className="felt-lit__egg" /> : null}
        </g>
      ))}
      {cells.map((c) => {
        const on = sets.full.has(c.pocket);
        const dim = !on && sets.faint.has(c.pocket);
        return (
          <g
            key={c.pocket}
            className={cn('felt-lit', on && 'felt-lit--on', dim && 'felt-lit--faint', blocked && 'felt-lit--blocked')}
          >
            <path d={c.d} className="felt-lit__wash" />
            <path d={c.d} className="felt-lit__edge" />
            {c.egg ? <ellipse cx={c.centre.x} cy={c.centre.y} rx={c.egg.rx} ry={c.egg.ry} className="felt-lit__egg" /> : null}
          </g>
        );
      })}
      {g.racetrack ? (
        <TrackLight box={g.racetrack} wheel={wheel} full={sets.full} faint={sets.faint} section={light?.section} blocked={blocked} />
      ) : null}
    </g>
  );
}

/**
 * The dealer's "no more bets", on the cloth: the betting area and the
 * racetrack dim a little, in their own printed outlines, and stay dim until
 * the layout reopens. Always mounted and faded by class, so it arrives over
 * 220 ms instead of snapping (`.felt-veil` in `felt.css`).
 */
function BettingVeilInner({ g, wheel, on }: { g: RouletteGeometry; wheel: WheelKind; on: boolean }) {
  const f = frameOf(g, wheel);
  const hb = g.racetrack ? g.racetrack.band / 2 : 0;
  const d = `${outlinePath(g, f)}${g.racetrack ? ` ${trackOutline(g.racetrack, hb)}` : ''}`;
  return <path d={d} className={cn('felt-veil', on && 'felt-veil--on')} pointerEvents="none" data-light="veil" />;
}

const BettingVeil = React.memo(BettingVeilInner);

/* ------------------------------------------------------------------ *
 * The tooltip
 * ------------------------------------------------------------------ */

/** Whose chips a hovered position holds, and what a click would do to it. */
export interface TooltipSeat {
  name: string;
  /** Palette index; the dot is drawn in `--seat-{colour + 1}`. */
  colour: number;
  /** Cents this seat already has on the bet. */
  on: number;
  /** Cents a click adds, or null when it cannot — with `reason` saying why. */
  adds: number | null;
  reason?: string | null;
}

/**
 * The hover card: what the bet is, the numbers it covers, what it pays, how
 * often it wins and exactly what it costs, and what a click will do. Screen
 * pixels, rendered outside the scaled table by whoever positions it; this is
 * only its face. `info` comes from `describeBet` or `describeCall`.
 */
export function BetTooltip({
  info,
  seat,
  className,
  style,
}: {
  info: BetInfo;
  seat?: TooltipSeat | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const few = info.pockets.length <= 6;
  return (
    <div
      role="tooltip"
      className={cn(
        'pointer-events-none max-w-[240px] rounded-lg border border-white/10 bg-pit-900/95 px-2.5 py-2 shadow-xl backdrop-blur',
        className,
      )}
      style={style}
    >
      <div className="font-display text-[11px] uppercase tracking-[0.16em] text-brass-300">{info.title}</div>
      <div className="mt-1 flex flex-wrap items-center gap-[3px]">
        {few ? (
          info.pockets.map((p: Pocket) => <PocketEgg key={p} pocket={p} size={16} />)
        ) : (
          <span className="text-[11px] text-pit-300">{info.pockets.length} numbers</span>
        )}
      </div>
      <div className="mt-1 text-[11px] leading-snug text-pit-100">
        {info.pays} · {info.chance}
      </div>
      <div className="text-[11px] leading-snug text-pit-400">{info.edge}</div>
      {info.note ? <div className="text-[11px] leading-snug text-pit-400">{info.note}</div> : null}
      {seat ? (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-snug text-pit-200">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-full"
            style={{ background: `var(--seat-${seat.colour + 1})` }}
            aria-hidden
          />
          <span>
            {seat.name}: {seat.on > 0 ? `${fmt(seat.on)} on it` : 'nothing on it'}
            {' · '}
            {seat.adds !== null ? `click adds ${fmt(seat.adds)}` : (seat.reason ?? 'closed')}
          </span>
        </div>
      ) : null}
    </div>
  );
}
