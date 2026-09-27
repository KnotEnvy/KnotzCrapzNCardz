'use client';

/**
 * What the table does as a settlement is dealt out: money crossing the felt,
 * the outside boxes answering in their printed shapes, a burst at a
 * straight-up hit, the wash for a win that stops the pit, and the dealer's
 * wave at "no more bets".
 *
 * Every effect is derived from the settlement and the beat the store has
 * reached — nothing here keeps a clock — and each is keyed on the spin, so a
 * re-render in the middle of an animation leaves it alone. The recipes are
 * three-card-poker's (which took them from craps): a win blooms and a loss is
 * one hard frame; a payout arcs through the air and a loss slides flat to the
 * tray; the burst is reserved for the moment that is worth one.
 */

import * as React from 'react';
import { ChipGlyph, WheelStackSvg, stackBox } from '@/components/table/Chip';
import { bettingArea, betAnchor, outsideBoxes, plateRects, type Point, type RouletteGeometry } from '@/components/table/layout';
import type { Layout } from '@/lib/engine/bets';
import type { SeatId, StakeSettlement, WheelKind } from '@/lib/engine/types';
import { pocketLabel } from '@/lib/engine/wheel';
import { reached, type Showing } from '@/lib/store/useGame';

const WIN_INK = '#45d98a';
const LOSE_INK = '#f2726a';

/** Beyond this many chips in the air at once it reads as confetti, not money. */
const MAX_TOSSES = 6;

const losing = (x: StakeSettlement) => x.outcome === 'LOSE' || x.outcome === 'HALF' || x.outcome === 'CONFISCATED';
const paying = (x: StakeSettlement) => x.outcome === 'WIN' || x.outcome === 'FREED';

export interface Flight {
  key: string;
  from: Point;
  to: Point;
  win: boolean;
  delay: number;
  /** A rake is the seat's own colour; a toss is value chips. */
  colour: number;
  cents: number;
}

/**
 * The flights for the beats reached so far. A losing seat's chips are raked
 * once per sweep, from the middle of what it lost to the dealer's tray; the
 * biggest payouts are tossed to their seat's plate, or off the foot of the
 * table on a phone, where the seats live in the control bar.
 */
export function flightsFor(
  showing: Showing,
  g: RouletteGeometry,
  layout: Layout,
  seats: ReadonlyArray<{ id: SeatId; colour: number; occupied: boolean }>,
): Flight[] {
  const out: Flight[] = [];
  const colourOf = (id: SeatId) => seats.find((s) => s.id === id)?.colour ?? 0;
  const inside = (x: StakeSettlement) => layout.byId.get(x.bet)?.inside ?? true;

  const rake = (group: StakeSettlement[], tag: string) => {
    const bySeat = new Map<SeatId, Point[]>();
    for (const x of group) {
      const at = betAnchor(g, layout, x.bet);
      if (at) bySeat.set(x.seat, [...(bySeat.get(x.seat) ?? []), at]);
    }
    [...bySeat].forEach(([seat, points], i) => {
      const from = { x: points.reduce((n, p) => n + p.x, 0) / points.length, y: points.reduce((n, p) => n + p.y, 0) / points.length };
      out.push({ key: `rake-${tag}-${seat}`, from, to: g.bank, win: false, delay: i * 90, colour: colourOf(seat), cents: 0 });
    });
  };
  if (reached(showing, 'SWEPT_OUTSIDE')) rake(showing.sequence.filter((x) => losing(x) && !inside(x)), 'out');
  if (reached(showing, 'SWEPT_INSIDE')) rake(showing.sequence.filter((x) => losing(x) && inside(x)), 'in');

  const seated = seats.filter((s) => s.occupied);
  const rects = plateRects(g, Math.min(5, seated.length + (seated.length < 5 ? 1 : 0)));
  const plateOf = (seat: SeatId): Point => {
    const i = seated.findIndex((s) => s.id === seat);
    const r = rects[i];
    return r ? { x: r.x + 26, y: r.y + r.h / 2 } : { x: g.w * 0.62, y: g.h + 40 };
  };
  const toss = (group: StakeSettlement[], tag: string, base: number) => {
    group
      .filter((x) => x.won > 0)
      .sort((a, b) => b.won - a.won)
      .slice(0, MAX_TOSSES)
      .forEach((x, i) => {
        const from = betAnchor(g, layout, x.bet);
        if (!from) return;
        out.push({ key: `toss-${tag}-${x.seat}-${x.bet}`, from, to: plateOf(x.seat), win: true, delay: base + i * 70, colour: 0, cents: x.won });
      });
  };
  if (reached(showing, 'PAID_OUTSIDE')) toss(showing.sequence.filter((x) => paying(x) && !inside(x)), 'out', 0);
  if (reached(showing, 'PAID_INSIDE')) toss(showing.sequence.filter((x) => paying(x) && inside(x)), 'in', 0);
  return out;
}

/** Money crossing the felt: HTML in felt units, on the layer above the chips. */
export function Flights({
  showing,
  g,
  layout,
  seats,
}: {
  showing: Showing;
  g: RouletteGeometry;
  layout: Layout;
  seats: ReadonlyArray<{ id: SeatId; colour: number; occupied: boolean }>;
}) {
  const flights = flightsFor(showing, g, layout, seats);
  if (!flights.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible" data-fx="flights" aria-hidden style={{ zIndex: 27 }}>
      {flights.map((f) => {
        const box = stackBox(f.cents, g.chipR * 0.8);
        return (
          <div
            key={`${showing.n}-${f.key}`}
            className={f.win ? 'fx-toss absolute' : 'fx-rake absolute'}
            style={
              {
                left: f.from.x,
                top: f.from.y,
                '--fx-dx': `${f.to.x - f.from.x}px`,
                '--fx-dy': `${f.to.y - f.from.y}px`,
                // A custom property, not animationDelay: the toss is two elements that must start on one frame.
                '--fx-delay': `${f.delay}ms`,
              } as React.CSSProperties
            }
          >
            <div className={f.win ? 'fx-toss__lift' : undefined}>
              {f.win ? (
                <svg
                  width={box.w}
                  height={box.h}
                  viewBox={`${box.minX} ${box.minY} ${box.w} ${box.h}`}
                  className="block overflow-visible"
                  style={{ marginLeft: -box.w / 2, marginTop: box.minY }}
                >
                  <ChipGlyph cents={f.cents} r={g.chipR * 0.8} />
                </svg>
              ) : (
                <WheelStackSvg segments={[{ colour: f.colour, chips: 3 }]} r={g.chipR * 0.8} style={{ marginLeft: -g.chipR, marginTop: -g.chipR * 2 }} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The outside boxes that carried money, lit in their printed shape — the
 * lozenge for red and black, not the box around it — when the dealer reaches
 * them: losers on the outside sweep, winners on the outside payout.
 * SVG, drawn on the cloth with the felt's own coordinates.
 */
/**
 * Which outside boxes light, and whether as a win: a box that carried money
 * lights on its own beat — a loss at the outside sweep, a win at the outside
 * payout — and a box where one seat won and another lost lights as the win,
 * since the dealer pays that box rather than clearing it.
 */
export function boxResults(showing: Showing, outsideBets: readonly string[]): Map<string, boolean> {
  const results = new Map<string, boolean>();
  for (const x of showing.sequence) {
    if (!outsideBets.includes(x.bet)) continue;
    const win = paying(x);
    if (win ? !reached(showing, 'PAID_OUTSIDE') : !reached(showing, 'SWEPT_OUTSIDE')) continue;
    if (losing(x) || win) results.set(x.bet, results.get(x.bet) || win);
  }
  return results;
}

export function BoxFlashes({ showing, g, wheel }: { showing: Showing; g: RouletteGeometry; wheel: WheelKind }) {
  const boxes = outsideBoxes(g, wheel);
  const results = boxResults(
    showing,
    boxes.map((b) => b.bet),
  );
  if (!results.size) return null;
  return (
    <g data-fx="flashes">
      {boxes
        .filter((b) => results.has(b.bet))
        .map((b, i) => {
          const win = results.get(b.bet)!;
          const ink = win ? WIN_INK : LOSE_INK;
          const d = b.diamond
            ? `M ${b.diamond.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`
            : `M ${b.rect.x + 3} ${b.rect.y + 3} h ${b.rect.w - 6} v ${b.rect.h - 6} h ${-(b.rect.w - 6)} Z`;
          return (
            <g
              key={`${showing.n}-${b.bet}-${win ? 'w' : 'l'}`}
              className={win ? 'fx-flash-win' : 'fx-flash-lose'}
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <path d={d} fill={ink} fillOpacity={win ? 0.2 : 0.08} />
              <path d={d} fill="none" stroke={ink} strokeWidth={win ? 4 : 2.4} filter="url(#fxGlow)" />
              <path d={d} fill="none" stroke={ink} strokeWidth={win ? 2.2 : 1.8} />
            </g>
          );
        })}
    </g>
  );
}

/** How many sparks fly off a loud burst. */
const SPARKS = 14;

/** Spark geometry from the index, not at random, so a re-render mid-animation cannot re-scatter them. */
function sparkAt(i: number) {
  return { deg: (360 * i) / SPARKS + (i % 3) * 7, reach: 52 + ((i * 37) % 30), delay: (i % 4) * 35 };
}

/**
 * The burst at the dolly, on a straight-up hit — the one moment in roulette
 * that earns one, 1 in 38 for a player holding a number. Loud, with sparks and
 * a wash over the cloth, when a seat's win reaches a hundred times the table
 * minimum.
 */
export function StraightUpBurst({ showing, at, loud }: { showing: Showing; at: Point; loud: boolean }) {
  const hit = showing.sequence.some((x) => x.outcome === 'WIN' && x.bet.startsWith('straight:'));
  if (!hit || !reached(showing, 'PAID_INSIDE')) return null;
  const ink = loud ? '#ffe9a3' : '#f2c14e';
  return (
    <div className="pointer-events-none absolute" style={{ left: at.x, top: at.y, zIndex: 28 }} data-fx={loud ? 'burst-jackpot' : 'burst-gold'}>
      <div className="fx-burst-core absolute" style={{ '--fx-ink': ink, width: loud ? 84 : 62, height: loud ? 84 : 62 } as React.CSSProperties} />
      {[0, 1].map((k) => (
        <div
          key={k}
          className="fx-burst-ring absolute"
          style={{ '--fx-ink': ink, animationDelay: `${k * 120}ms`, borderWidth: k ? 1.5 : 2.5, width: 44, height: 44 } as React.CSSProperties}
        />
      ))}
      {loud
        ? Array.from({ length: SPARKS }, (_, i) => {
            const sp = sparkAt(i);
            return (
              <div key={i} className="absolute" style={{ transform: `rotate(${sp.deg}deg)`, transformOrigin: '0 0' }}>
                <div className="fx-burst-spark" style={{ '--fx-ink': ink, '--fx-reach': `${sp.reach}px`, animationDelay: `${sp.delay}ms` } as React.CSSProperties} />
              </div>
            );
          })
        : null}
      <div className={loud ? 'fx-burst-label fx-burst-label--loud' : 'fx-burst-label'} style={{ animationDelay: '60ms' }}>
        {pocketLabel(showing.pocket)} straight up · 35 to 1
      </div>
    </div>
  );
}

/** Light over the whole cloth, for the win that stops the pit. */
export function Wash({ g }: { g: RouletteGeometry }) {
  return (
    <div
      className="fx-wash pointer-events-none absolute inset-0"
      data-fx="wash"
      style={{ zIndex: 26, background: `radial-gradient(60% 70% at ${((g.grid.x + g.w) / 2 / g.w) * 100}% 40%, rgba(255,233,163,.22), transparent 70%)` }}
    />
  );
}

/**
 * The dealer's hand passing over the layout at "no more bets": a faint band
 * of light sweeping from the head of the table outward. It fires every spin,
 * so it stays under .14 alpha — a heartbeat, not a flash.
 */
export function Wave({ g, wheel }: { g: RouletteGeometry; wheel: WheelKind }) {
  const area = bettingArea(g, wheel);
  return (
    <div
      className="pointer-events-none absolute overflow-hidden"
      data-fx="wave"
      style={{ left: area.x, top: area.y, width: area.w, height: area.h, zIndex: 24 }}
    >
      <div className="fx-wave absolute inset-y-0" style={{ width: 200, left: -200, '--fx-dx': `${area.w + 200}px` } as React.CSSProperties} />
    </div>
  );
}
