'use client';

/**
 * What the table does when a round settles.
 *
 * Read-only decoration. It is handed a table and the round's settlements and
 * draws what just happened; it decides nothing about the game and moves no
 * money. `deriveFx` is the only part with a decision in it, and every one is a
 * rule about blackjack rather than about animation, which is why it is pure and
 * has a test file to itself.
 *
 * It draws in two places. `FxUnder` is on the cloth: the circles lighting up,
 * and the wash. `FxOverlay` is over the cards: chips crossing the table, and
 * the burst on a natural. A flash painted over the chips it belongs to would
 * look like a bug, and a chip that flew under them would look like nothing.
 *
 * All of it is CSS keyframes in `globals.css`, driven by custom properties set
 * here, and each piece carries a `data-fx` hook so that "the win flash fired"
 * can be asserted from outside rather than caught by a well-timed screenshot.
 *
 * Under `prefers-reduced-motion` the stylesheet splits these three ways: what
 * decorates stops, what is only travel goes, and what is information carried as
 * light stays.
 */

import * as React from 'react';
import { ChipGlyph } from './Chip';
import {
  handSpot,
  insuranceSpot,
  payPoint,
  sideSpot,
  tableShape,
  tableViewBox,
  type FeltGeometry,
  type Point,
} from './layout';
import { handIsBlackjack } from '@/lib/engine/hand';
import { enabledSideBets } from '@/lib/engine/sidebets';
import { seatSettleDelay, seatSweepDelay } from '@/lib/settleClock';
import type { Settlement, TableState } from '@/lib/engine/types';

/* ------------------------------------------------------------------ *
 * What just happened
 * ------------------------------------------------------------------ */

export type FlashTone = 'blackjack' | 'win' | 'lose';

/** A betting circle lighting up. */
export interface CircleFlash {
  key: string;
  seat: number;
  tone: FlashTone;
  delay: number;
}

/** A side-bet box that paid. A losing one has already gone dim. */
export interface SideFlash {
  key: string;
  at: Point;
  delay: number;
}

/** The dealer's hand clearing a circle. */
export interface Sweep {
  seat: number;
  delay: number;
  /** Cents left in the circle afterwards: a split that won one, or half a surrender. */
  stays: number;
}

export interface Flight {
  key: string;
  kind: 'pay' | 'rake';
  from: Point;
  to: Point;
  cents: number;
  delay: number;
  /** Set down beside the bet and left there, as a payoff is, until the felt clears. */
  rests: boolean;
}

export interface Burst {
  key: string;
  at: Point;
  delay: number;
}

export interface TableFx {
  round: number;
  flashes: readonly CircleFlash[];
  sides: readonly SideFlash[];
  sweeps: readonly Sweep[];
  flights: readonly Flight[];
  bursts: readonly Burst[];
  /** Light over the whole cloth. For a natural, and for nothing else. */
  wash: boolean;
}

export const NO_FX: TableFx = {
  round: -1,
  flashes: [],
  sides: [],
  sweeps: [],
  flights: [],
  bursts: [],
  wash: false,
};

/** Beyond this many stacks in the air at once it reads as confetti, not money. */
export const MAX_FLIGHTS = 10;

/**
 * Everything the felt should do about this settlement.
 *
 * Derived from state rather than fired as events, so a render in the middle of
 * an animation cannot ask for a different set from the one already playing:
 * each effect's key is stable for the round, which is what lets React leave a
 * running animation alone.
 */
export function deriveFx(table: TableState, settlements: readonly Settlement[], g: FeltGeometry): TableFx {
  if (settlements.length === 0) return { ...NO_FX, round: table.round };

  const flashes: CircleFlash[] = [];
  const sides: SideFlash[] = [];
  const sweeps: Sweep[] = [];
  const bursts: Burst[] = [];
  // Kept apart so the cap below drops the least important thing in the air.
  const main: Flight[] = [];
  const sidePaid: Flight[] = [];
  const sideLost: Flight[] = [];

  const tray: Point = { x: g.tray.x, y: g.tray.y };
  const kinds = enabledSideBets(table.rules.sideBets);

  table.seats.forEach((seat, i) => {
    const own = settlements.filter((s) => s.seat === seat.id);
    if (own.length === 0) return;

    const circle = g.seats[i];
    const lit = seatSettleDelay(i);
    const moved = seatSweepDelay(i);

    /* ---- the circle: every hand at the seat, as one event ---- */
    let won = 0;
    let lost = 0;
    let stays = 0;
    for (const s of own) {
      if (s.kind !== 'MAIN') continue;
      const bet = seat.hands[s.handIndex ?? 0]?.bet ?? 0;
      if (s.net > 0) won += s.net;
      if (s.net < 0) lost -= s.net;
      stays += bet + Math.min(0, s.net);
    }

    const insurance = own.find((s) => s.kind === 'INSURANCE');
    let net = won - lost;
    if (insurance && seat.tookEvenMoney) {
      /*
       * Even money is booked as insurance, and it always comes to exactly the
       * bet. Read separately it would flash a loss beside a win on one hole
       * card and leave the circle dark on the other, for a hand that was paid
       * the same either way.
       */
      net += insurance.net;
      won = net;
    } else if (insurance && insurance.net !== 0) {
      const at = insuranceSpot(g, i);
      const paid = insurance.net > 0;
      main.push({
        key: `${i}-insurance`,
        kind: paid ? 'pay' : 'rake',
        from: paid ? tray : at,
        to: paid ? at : tray,
        cents: Math.abs(insurance.net),
        delay: moved,
        rests: false,
      });
    }

    const natural = seat.hands.length === 1 && handIsBlackjack(seat.hands[0]) && net > 0;

    // Nothing at all for a push: nothing moved, and a light would say it had.
    if (net !== 0) {
      flashes.push({ key: `${i}`, seat: i, tone: natural ? 'blackjack' : net > 0 ? 'win' : 'lose', delay: lit });
    }
    if (lost > 0) {
      sweeps.push({ seat: i, delay: moved, stays });
      main.push({ key: `${i}-rake`, kind: 'rake', from: circle, to: tray, cents: lost, delay: moved, rests: false });
    }
    if (won > 0) {
      main.push({ key: `${i}-pay`, kind: 'pay', from: tray, to: payPoint(g, i), cents: won, delay: moved, rests: true });
    }
    if (natural) {
      const hand = handSpot(g, i);
      bursts.push({ key: `${i}`, at: { x: hand.x, y: hand.y - 26 - g.seatCard * 0.72 }, delay: lit + 100 });
    }

    /* ---- the side bets ---- */
    for (const s of own) {
      if (s.kind !== 'SIDE' || !s.sideKind || s.net === 0) continue;
      const slot = kinds.indexOf(s.sideKind);
      if (slot < 0) continue;
      const at = sideSpot(g, i, slot, kinds.length);
      const key = `${i}-${s.sideKind}`;
      const paid = s.net > 0;
      if (paid) sides.push({ key, at, delay: lit });
      (paid ? sidePaid : sideLost).push({
        key,
        kind: paid ? 'pay' : 'rake',
        from: paid ? tray : at,
        to: paid ? at : tray,
        cents: Math.abs(s.net),
        delay: moved,
        rests: false,
      });
    }
  });

  return {
    round: table.round,
    flashes,
    sides,
    sweeps,
    flights: [...main, ...sidePaid, ...sideLost].slice(0, MAX_FLIGHTS),
    bursts,
    wash: bursts.length > 0,
  };
}

/** What the dealer takes from this seat's circle, or null if they leave it. */
export function sweepFor(fx: TableFx, seat: number): Sweep | null {
  return fx.sweeps.find((s) => s.seat === seat) ?? null;
}

/* ------------------------------------------------------------------ *
 * On the cloth
 * ------------------------------------------------------------------ */

const INK: Record<FlashTone, string> = { win: '#5df0a0', blackjack: '#ffd566', lose: '#f8716a' };

/**
 * A circle reacting.
 *
 * Win and loss are opposite gestures rather than one flash in two colours. A
 * win is light arriving: it blooms well past the ring. A loss is light being
 * taken: a thin ring, no spread, that runs out like water. They stay legible to
 * a player who cannot tell the two colours apart.
 */
function CircleFlashGlyph({ flash, g }: { flash: CircleFlash; g: FeltGeometry }) {
  const c = g.seats[flash.seat];
  const ink = INK[flash.tone];
  const style = { '--fx-delay': `${flash.delay}ms` } as React.CSSProperties;

  if (flash.tone === 'lose') {
    return (
      <g className="fx-flash-lose" style={style} data-fx="flash-lose">
        <circle
          cx={c.x}
          cy={c.y}
          r={g.circle}
          pathLength={1}
          className="fx-drain"
          fill="none"
          stroke={ink}
          strokeWidth={3}
          transform={`rotate(-90 ${c.x} ${c.y})`}
        />
      </g>
    );
  }

  const loud = flash.tone === 'blackjack';
  return (
    <g className="fx-flash-win" style={style} data-fx={`flash-${flash.tone}`}>
      <circle cx={c.x} cy={c.y} r={g.circle + (loud ? 34 : 24)} fill={`url(#fxBloom-${flash.tone})`} />
      <circle cx={c.x} cy={c.y} r={g.circle} fill="none" stroke={ink} strokeWidth={loud ? 7 : 5} filter="url(#fxGlow)" />
      <circle cx={c.x} cy={c.y} r={g.circle} fill="none" stroke={ink} strokeWidth={2.6} />
    </g>
  );
}

/**
 * Drawn after the lamp and its falloff, because this is light being added to
 * the room. Under the falloff a win at an outside seat would come out grey.
 */
export function FxUnder({ fx, g }: { fx: TableFx; g: FeltGeometry }) {
  if (!fx.flashes.length && !fx.sides.length && !fx.wash) return null;
  const box = g.sideBox;

  return (
    <svg viewBox={tableViewBox(g)} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <filter id="fxGlow" x="-70%" y="-70%" width="240%" height="240%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        {(['win', 'blackjack'] as const).map((tone) => (
          <radialGradient key={tone} id={`fxBloom-${tone}`}>
            <stop offset="0%" stopColor={INK[tone]} stopOpacity={tone === 'win' ? 0.3 : 0.42} />
            <stop offset="52%" stopColor={INK[tone]} stopOpacity={tone === 'win' ? 0.2 : 0.3} />
            <stop offset="100%" stopColor={INK[tone]} stopOpacity="0" />
          </radialGradient>
        ))}
        <radialGradient id="fxWash" cx="50%" cy="60%" r="70%">
          <stop offset="0%" stopColor="#ffe9a3" stopOpacity="0.22" />
          <stop offset="60%" stopColor="#d4af37" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#d4af37" stopOpacity="0" />
        </radialGradient>
      </defs>

      {fx.wash ? (
        <path key={`wash-${fx.round}`} d={tableShape(g)} fill="url(#fxWash)" className="fx-wash" data-fx="wash" />
      ) : null}
      {fx.flashes.map((f) => (
        <CircleFlashGlyph key={`${fx.round}-${f.key}`} flash={f} g={g} />
      ))}
      {fx.sides.map((s) => (
        <g
          key={`${fx.round}-${s.key}`}
          className="fx-flash-win"
          style={{ '--fx-delay': `${s.delay}ms` } as React.CSSProperties}
          data-fx="flash-side"
        >
          {[true, false].map((glow) => (
            <rect
              key={String(glow)}
              x={s.at.x - box.w / 2 - 1}
              y={s.at.y - box.h / 2 - 1}
              width={box.w + 2}
              height={box.h + 2}
              rx={7}
              fill="none"
              stroke={INK.win}
              strokeWidth={glow ? 6 : 2}
              filter={glow ? 'url(#fxGlow)' : undefined}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ *
 * Over the table
 * ------------------------------------------------------------------ */

export function FxOverlay({ fx, g }: { fx: TableFx; g: FeltGeometry }) {
  if (!fx.flights.length && !fx.bursts.length) return null;
  const r = g.chip * 0.42;

  return (
    <div className="pointer-events-none absolute inset-0 z-30" aria-hidden>
      {fx.flights.map((f) => (
        <div
          key={`${fx.round}-${f.key}`}
          className={f.kind === 'rake' ? 'absolute fx-rake' : `absolute fx-toss${f.rests ? ' fx-toss--rests' : ''}`}
          data-fx={f.kind}
          style={
            {
              left: f.from.x,
              top: f.from.y,
              '--fx-dx': `${f.to.x - f.from.x}px`,
              '--fx-dy': `${f.to.y - f.from.y}px`,
              // A custom property and not `animationDelay`, because a toss is
              // two elements that have to start on the same frame.
              '--fx-delay': `${f.delay}ms`,
            } as React.CSSProperties
          }
        >
          {/* A payoff is tossed and a loss is raked. The arc is this element's
              job: across at one ease, up and over at another. */}
          <div className={f.kind === 'pay' ? 'fx-toss__lift' : undefined}>
            <svg width={r * 2} height={r * 2} viewBox={`${-r} ${-r} ${r * 2} ${r * 2}`} className="fx-chip block overflow-visible">
              <ChipGlyph cents={f.cents} r={r} />
            </svg>
          </div>
        </div>
      ))}

      {fx.bursts.map((b) => (
        <NaturalBurst key={`${fx.round}-${b.key}`} burst={b} />
      ))}
    </div>
  );
}

/** Beyond about twenty it reads as glitter. */
const SPARKS = 14;

/** A natural. The one thing at this table allowed to be loud. */
function NaturalBurst({ burst }: { burst: Burst }) {
  const from = (ms: number) => ({ '--fx-delay': `${burst.delay + ms}ms` }) as React.CSSProperties;

  return (
    <div className="absolute" style={{ left: burst.at.x, top: burst.at.y }} data-fx="burst">
      <div className="fx-burst-core absolute" style={from(0)} />
      {/* Two rings, so the shock has a leading and a trailing edge. */}
      <div className="fx-burst-ring absolute" style={from(0)} />
      <div className="fx-burst-ring absolute" style={from(120)} />
      {Array.from({ length: SPARKS }, (_, i) => (
        // From the index and not at random: this can re-render mid-flight. The
        // skew stops evenly spaced spokes from reading as a mechanical star.
        <div key={i} className="absolute" style={{ rotate: `${(360 * i) / SPARKS + (i % 3) * 7}deg`, transformOrigin: '0 0' }}>
          <div
            className="fx-burst-spark"
            style={{ ...from((i % 4) * 35), '--fx-reach': `${58 + ((i * 37) % 30)}px` } as React.CSSProperties}
          />
        </div>
      ))}
      <div className="fx-burst-label absolute" style={from(60)}>
        Blackjack
      </div>
    </div>
  );
}
