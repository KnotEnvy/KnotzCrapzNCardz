'use client';

/**
 * The table surface: the felt, and everything that sits on it.
 *
 * The table is a stack of SVGs in one viewBox — `Bed`, `Felt`, the light, and
 * whatever `Fx` has to say on the cloth. Everything that moves — cards, chips,
 * totals, settlement figures — is HTML positioned in the same coordinate
 * space, scaled by one transform on a wrapper. That split is deliberate: SVG
 * draws the print far better, and CSS animates a card flip far better, and
 * this is the seam that lets each do what it is good at while sharing one set
 * of coordinates.
 *
 * The scale is measured from the container rather than driven by CSS, because
 * the children need to know it: a card at 62px is right at full size and
 * illegible at a third of it, so the card size is a function of the scale
 * rather than a constant.
 */

import * as React from 'react';
import { cn } from '@/components/ui/primitives';
import { BedLight, TableBed } from './Bed';
import { CardFan, PlayingCard } from './Card';
import { ChipStack } from './Chip';
import { Felt } from './Felt';
import { deriveFx, FxOverlay, FxUnder, sweepFor, type Sweep } from './Fx';
import { geometryFor, handSpot, insuranceSpot, outerSize, sideSpot, type FeltGeometry } from './layout';
import { Shoe } from './Shoe';
import { displayTotal, handValue, isBlackjack } from '@/lib/engine/hand';
import { fmt, fmtSigned } from '@/lib/engine/money';
import { SIDE_BET_SPECS } from '@/lib/engine/sidebets';
import { enabledSideBets, sideBetEdge, sideBetEdgeIsExact } from '@/lib/engine/sidebets';
import { seatSettleDelay } from '@/lib/settleClock';
import type { Hand, Seat, Settlement, SideBetKind, TableState } from '@/lib/engine/types';

/* ------------------------------------------------------------------ *
 * Scaling
 * ------------------------------------------------------------------ */

/**
 * Measure the container, choose a geometry, and report the scale between them.
 *
 * The geometry comes first: a window with no height to spare wants a shallower
 * table rather than the same table shrunk, so `geometryFor` picks one and the
 * scale is computed against whichever was chosen. `contain`, not `cover` — the
 * whole layout has to be on screen, and a felt with its betting circles
 * cropped off is not a felt.
 */
function useFelt(ref: React.RefObject<HTMLDivElement | null>): {
  g: FeltGeometry;
  scale: number;
} {
  const [box, setBox] = React.useState({ width: 0, height: 0 });

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setBox((prev) =>
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return React.useMemo(() => {
    const g = geometryFor(box.width, box.height);
    // The rail is part of what has to fit.
    const outer = outerSize(g);
    const scale = box.width === 0 ? 1 : Math.min(box.width / outer.w, box.height / outer.h);
    return { g, scale };
  }, [box]);
}

/* ------------------------------------------------------------------ *
 * Surface
 * ------------------------------------------------------------------ */

export function Surface({
  table,
  settlements,
  onSeatClick,
  onSideBetClick,
  className,
}: {
  table: TableState;
  settlements: readonly Settlement[];
  onSeatClick?: (seatIndex: number) => void;
  onSideBetClick?: (seatIndex: number, kind: SideBetKind) => void;
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const { g, scale } = useFelt(ref);
  const sideKinds = React.useMemo(() => enabledSideBets(table.rules.sideBets), [table.rules.sideBets]);

  const fx = React.useMemo(() => deriveFx(table, settlements, g), [table, settlements, g]);
  const seatsIn = table.seats.reduce((bits, seat, i) => bits | (seat.hands.length > 0 ? 1 << i : 0), 0);
  const outer = outerSize(g);

  return (
    <div ref={ref} className={cn('relative flex h-full w-full items-center justify-center', className)}>
      <div
        className="relative isolate"
        style={{
          width: outer.w * scale,
          height: outer.h * scale,
        }}
      >
        <TableBed g={g} />
        <Felt rules={table.rules} g={g} seatsIn={seatsIn} dealerIn={table.dealer.cards.length > 0} />
        <BedLight g={g} />
        <FxUnder fx={fx} g={g} />

        {/* Everything below is in felt units, scaled as one block and pushed in
            by the rail, so (0, 0) is the corner of the cloth and not of the
            wood. The translate comes first and so is in screen pixels. */}
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: g.w,
            height: g.h,
            transform: `translate(${g.rail * scale}px, ${g.rail * scale}px) scale(${scale})`,
          }}
        >
          <Shoe shoe={table.shoe} x={g.shoe.x} y={g.shoe.y} compact={g.namePlate === null} />

          <DealerArea table={table} g={g} />

          {table.seats.map((seat, i) => (
            <SeatArea
              key={seat.id}
              seat={seat}
              index={i}
              table={table}
              g={g}
              sweep={sweepFor(fx, i)}
              settlements={settlements}
              sideKinds={sideKinds}
              onClick={() => onSeatClick?.(i)}
              onSideClick={(kind) => onSideBetClick?.(i, kind)}
            />
          ))}

          <FxOverlay fx={fx} g={g} />
        </div>
      </div>
    </div>
  );
}

/** From a hand to the mouth of the shoe, which is where its cards come from. */
function shoeFrom(g: FeltGeometry, x: number, y: number): { x: number; y: number } {
  return { x: g.shoe.x - x, y: g.shoe.y - y };
}

/* ------------------------------------------------------------------ *
 * The dealer
 * ------------------------------------------------------------------ */

function DealerArea({ table, g }: { table: TableState; g: FeltGeometry }) {
  const { cards, holeDown } = table.dealer;
  const shown = holeDown ? cards.slice(0, 1) : cards;
  const v = handValue(shown);
  const natural = !holeDown && isBlackjack(cards);

  return (
    <div className="absolute -translate-x-1/2" style={{ left: g.w / 2, top: g.dealerY }}>
      <div className="flex flex-col items-center gap-1.5">
        {cards.length > 0 ? (
          <>
            <CardFan
              cards={cards}
              holeDown={holeDown}
              size={g.dealerCard}
              from={shoeFrom(g, g.w / 2, g.dealerY + g.dealerCard * 0.7)}
            />
            <TotalPill
              label={holeDown ? displayTotal(shown) : displayTotal(cards)}
              tone={natural ? 'gold' : v.busted && !holeDown ? 'bad' : 'neutral'}
              suffix={natural ? 'blackjack' : !holeDown && handValue(cards).busted ? 'bust' : undefined}
            />
          </>
        ) : (
          <span
            className="text-[13px] tracking-[0.3em] text-white/25 uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Dealer
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * A seat
 * ------------------------------------------------------------------ */

function SeatArea({
  seat,
  index,
  table,
  g,
  sweep,
  settlements,
  sideKinds,
  onClick,
  onSideClick,
}: {
  seat: Seat;
  index: number;
  table: TableState;
  g: FeltGeometry;
  /** Set once this seat has lost chips: when the dealer takes them, and what is left. */
  sweep: Sweep | null;
  settlements: readonly Settlement[];
  sideKinds: readonly SideBetKind[];
  onClick: () => void;
  onSideClick: (kind: SideBetKind) => void;
}) {
  const spot = g.seats[index];
  const hands = handSpot(g, index);
  const focused = table.focus?.seat === seat.id;
  const betting = table.phase === 'BETTING';
  const bonusCard = seat.pendingSideBets.find((sb) => sb.bonus)?.bonus ?? null;
  // The shallow table has no nameplate, and no room for full-size side-bet
  // spots at an outside seat either.
  const tight = g.namePlate === null;
  // Every hand's stake: a split or a double puts more chips in the same circle.
  const riding = seat.hands.length > 0 ? seat.hands.reduce((n, h) => n + h.bet, 0) : seat.pendingBet;
  const ins = insuranceSpot(g, index);

  if (!seat.occupied) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/15 px-4 py-3 text-[11px] tracking-[0.2em] text-white/30 uppercase transition-colors hover:border-brass-500/50 hover:text-brass-300"
        style={{ left: spot.x, top: spot.y, fontFamily: 'var(--font-display)' }}
      >
        Sit
      </button>
    );
  }

  return (
    <>
      {/* The hands. A split fans them out sideways from the seat's centre. */}
      <div
        className="absolute flex -translate-x-1/2 -translate-y-full items-end justify-center gap-3"
        style={{ left: hands.x, top: hands.y }}
      >
        {seat.hands.map((hand, i) => (
          <HandView
            key={hand.id}
            hand={hand}
            active={focused && table.focus?.hand === i}
            settlement={settlements.find((s) => s.seat === seat.id && s.handIndex === i)}
            compact={seat.hands.length > 2 || g.namePlate === null}
            size={g.seatCard}
            from={shoeFrom(g, hands.x, hands.y - g.seatCard)}
            settleDelay={seatSettleDelay(index)}
          />
        ))}
        {/*
          Super Sevens draws a bonus card off the shoe when the first two are
          both sevens, and it decides 50:1 against 5000:1. It is dealt face up
          beside the circle at a real table, so it is drawn here — a card that
          leaves the shoe unseen is one the counting trainer would be counting
          behind the player's back.
        */}
        {bonusCard ? (
          <div className="flex flex-col items-center gap-1 opacity-90">
            <PlayingCard card={bonusCard} className="w-[42px]" />
            <span className="rounded bg-black/50 px-1 text-[8px] tracking-wider text-white/60 uppercase">
              7·7·7
            </span>
          </div>
        ) : null}
      </div>

      {/* The betting circle. */}
      <button
        type="button"
        onClick={onClick}
        disabled={!betting}
        aria-label={`${seat.name} betting circle, ${fmt(riding)}`}
        className={cn(
          'bet-spot absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full',
          focused && 'focus-ring',
        )}
        style={{ left: spot.x, top: spot.y, width: g.circle * 2, height: g.circle * 2 }}
      >
        {riding > 0 ? (
          <>
            {/* What the dealer will leave, under what they are about to take. */}
            {sweep && sweep.stays > 0 ? (
              <span className="absolute">
                <ChipStack cents={sweep.stays} size={g.chip} />
              </span>
            ) : null}
            {/*
              Keyed on the amount, so adding a chip, doubling or splitting
              remounts the stack and replays its drop, and nothing else does: a
              stack already down must not twitch when a card lands. The sweep
              has a key of its own, so the bet is seen to go back down when the
              felt clears.
            */}
            <span
              key={sweep ? 'swept' : riding}
              className={cn('relative', sweep ? 'chip-swept' : 'chip-drop')}
              style={sweep ? ({ '--sweep-delay': `${sweep.delay}ms` } as React.CSSProperties) : undefined}
            >
              <ChipStack cents={riding} size={g.chip} />
            </span>
          </>
        ) : betting ? (
          <span className="text-[10px] tracking-[0.2em] text-white/30 uppercase">Bet</span>
        ) : null}
      </button>

      {/* Insurance, beside the circle so it never sits under the cards. */}
      {seat.insurance > 0 ? (
        <div
          className="absolute -translate-x-full -translate-y-1/2 rounded-full border border-white/20 bg-black/50 px-2 py-0.5 text-[10px] whitespace-nowrap text-pit-100"
          style={{ left: ins.x, top: ins.y }}
        >
          {seat.tookEvenMoney ? 'Even money' : `Ins ${fmt(seat.insurance)}`}
          {seat.insuranceNet !== null ? (
            <span className={seat.insuranceNet > 0 ? ' text-win' : ' text-lose'}>
              {' '}
              {fmtSigned(seat.insuranceNet)}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* The side-bet boxes, in a row under the circle. `layout` bends the row
          to keep an outside seat's far corner off the rail. */}
      {sideKinds.map((kind, slot) => {
        const wager = seat.pendingSideBets.find((sb) => sb.kind === kind);
        const spec = SIDE_BET_SPECS[kind];
        const settled = wager?.net ?? null;
        const at = sideSpot(g, index, slot, sideKinds.length);
        return (
          <button
            key={kind}
            type="button"
            onClick={() => onSideClick(kind)}
            disabled={!betting}
            title={`${spec.name} — ${spec.blurb} House edge ${sideBetEdge(kind, table.rules.decks).toFixed(2)}%${
              sideBetEdgeIsExact(kind) ? '' : ' (measured at six decks)'
            } at this shoe size.`}
            /*
              The price goes in the label, not only the tooltip. A
              `title` reaches a mouse and nothing else, and this game's
              whole argument is that a bad bet should be offered with its
              number attached — which is worth least to the player who
              cannot hover to see it.
            */
            aria-label={`${spec.name} side bet, ${fmt(wager?.amount ?? 0)}. House edge ${sideBetEdge(
              kind,
              table.rules.decks,
            ).toFixed(2)} percent${sideBetEdgeIsExact(kind) ? '' : ', measured at six decks'}.`}
            className={cn(
              'sidebet-box absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-px rounded-md border leading-none font-medium tracking-wide transition-colors',
              tight ? 'text-[6px]' : 'text-[8px]',
              wager
                ? 'border-white/40 bg-black/50 text-white'
                : 'border-white/12 bg-black/25 text-white/35',
              settled !== null && settled > 0 && 'border-win/70 bg-win/15 text-win',
              settled !== null && settled < 0 && 'opacity-45',
            )}
            style={
              {
                left: at.x,
                top: at.y,
                width: g.sideBox.w,
                height: g.sideBox.h,
                borderTopColor: wager ? spec.accent : undefined,
                '--spot-ink': spec.accent,
              } as React.CSSProperties
            }
          >
            <span style={{ fontFamily: 'var(--font-display)' }}>{spec.short}</span>
            {wager ? (
              <span className={cn('font-mono text-white', tight ? 'text-[7px]' : 'text-[9px]')}>
                {Math.round(wager.amount / 100)}
              </span>
            ) : null}
            {/*
              A side bet that paid used to show only a green border. On a
              hand where the main bet lost and Lucky Ladies hit for two
              thousand dollars, the felt said nothing about the two
              thousand dollars.
            */}
            {settled !== null && settled > 0 ? (
              <span className="settle-chip pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded-full bg-[#062417]/90 px-1.5 py-px font-mono text-[10px] font-semibold whitespace-nowrap text-win">
                {fmtSigned(settled)}
              </span>
            ) : null}
          </button>
        );
      })}

      {/* The nameplate, beside the circle where there is room for one. On the
          shallow table the header already carries the bankroll. */}
      {g.namePlate ? (
        <div
          className="pointer-events-none absolute max-w-[104px] -translate-y-1/2"
          style={{ left: spot.x + g.namePlate.dx, top: spot.y + g.namePlate.dy }}
        >
          <div
            className={cn('truncate text-[11px] tracking-[0.16em] uppercase', focused ? 'text-brass-300' : 'text-white/55')}
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {seat.name}
          </div>
          <div className="font-mono text-[11px] tabular-nums text-white/70">{fmt(seat.bankroll)}</div>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * One hand
 * ------------------------------------------------------------------ */

function HandView({
  hand,
  active,
  settlement,
  compact,
  size: base,
  from,
  settleDelay,
}: {
  hand: Hand;
  active: boolean;
  settlement?: Settlement;
  compact: boolean;
  size: number;
  from: { x: number; y: number };
  /** When the dealer gets to this seat. */
  settleDelay: number;
}) {
  const v = handValue(hand.cards);
  const natural = isBlackjack(hand.cards, hand.splitDepth);
  const size = compact ? Math.round(base * 0.78) : base;

  return (
    <div
      className={cn(
        'relative flex flex-col items-center gap-1 rounded-lg p-1 transition-all',
        active && 'focus-ring bg-white/6 ring-1 ring-brass-400/50',
        hand.surrendered && 'opacity-40',
      )}
    >
      <CardFan cards={hand.cards} size={size} from={from} />

      <div className="flex items-center gap-1">
        <TotalPill
          label={displayTotal(hand.cards)}
          tone={natural ? 'gold' : v.busted ? 'bad' : active ? 'active' : 'neutral'}
          suffix={natural ? 'BJ' : v.busted ? 'bust' : undefined}
          small
        />
        {hand.doubled ? (
          <span className="rounded bg-brass-500/25 px-1 text-[9px] tracking-wider text-brass-300 uppercase">
            2x
          </span>
        ) : null}
        {hand.surrendered ? (
          <span className="rounded bg-white/10 px-1 text-[9px] tracking-wider text-pit-300 uppercase">
            surr
          </span>
        ) : null}
      </div>

      {settlement ? (
        <div
          className={cn(
            'settle-chip pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 font-mono text-xs font-semibold whitespace-nowrap tabular-nums',
            settlement.net > 0 && 'bg-[#062417]/90 text-win',
            settlement.net < 0 && 'bg-[#260d0b]/90 text-lose',
            settlement.net === 0 && 'bg-[#0a1c28]/90 text-push',
          )}
          style={{ animationDelay: `${settleDelay}ms` }}
        >
          {fmtSigned(settlement.net)}
        </div>
      ) : null}
    </div>
  );
}

function TotalPill({
  label,
  tone,
  suffix,
  small,
}: {
  label: string;
  tone: 'neutral' | 'active' | 'bad' | 'gold';
  suffix?: string;
  small?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono tabular-nums',
        small ? 'text-[11px]' : 'text-[13px]',
        tone === 'neutral' && 'border-white/15 bg-black/45 text-pit-100',
        tone === 'active' && 'border-brass-400/60 bg-black/60 text-brass-300',
        tone === 'bad' && 'border-lose/50 bg-lose/15 text-lose',
        tone === 'gold' && 'border-brass-400/70 bg-brass-500/20 text-brass-300',
      )}
    >
      {label}
      {suffix ? <span className="text-[9px] tracking-wider uppercase opacity-80">{suffix}</span> : null}
    </span>
  );
}
