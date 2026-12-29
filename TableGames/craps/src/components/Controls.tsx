'use client';

/**
 * Compact header seat pills and the razor-slim single bottom rail holding the
 * chip rack, Undo, dealer calls popover, and the roll controls.
 */

import { AnimatePresence, motion } from 'motion/react';
import * as React from 'react';
import { DENOMS, RackChip } from './table/Chip';
import { Button, Segmented, cn, money } from './ui/primitives';
import { chipPick, uiClick } from '@/lib/audio';
import { atRisk, comeOddsStatus } from '@/lib/engine/table';
import { allStrategies, useGame, type NumberMode } from '@/lib/store/useGame';
import type { SeatId } from '@/lib/engine/types';

const SEAT_ACCENT: Record<SeatId, string> = {
  A: 'var(--color-seat-a)',
  B: 'var(--color-seat-b)',
};

const MODE_LABEL: Record<NumberMode, string> = {
  PLACE: 'Place',
  BUY: 'Buy',
  LAY: 'Lay',
};

const MODE_TONE: Record<NumberMode, string> = {
  PLACE: 'bg-brass-500/20 text-brass-300 border-brass-500/35',
  BUY: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35',
  LAY: 'bg-sky-500/20 text-sky-300 border-sky-400/35',
};

/* ------------------------------------------------------------------ *
 * Compact header seat / bankroll pills
 * ------------------------------------------------------------------ */

export function SeatPills({ onOpenStrategy }: { onOpenStrategy: (id: string | null) => void }) {
  const table = useGame((s) => s.table);
  const setActiveSeat = useGame((s) => s.setActiveSeat);
  const addChips = useGame((s) => s.addChips);
  const seatStrategy = useGame((s) => s.seatStrategy);
  const customStrategies = useGame((s) => s.customStrategies);
  const library = allStrategies(customStrategies);

  if (table.solo) {
    const seat = table.seats.A;
    const risk = atRisk(table, 'A');
    const net = seat.bankroll + risk - seat.buyIn;
    const assigned = seatStrategy.A;
    const strategy = library.find((x) => x.id === assigned.strategyId);

    return (
      <div className="seat-pills flex shrink-0 items-center gap-1.5 rounded-md border border-white/10 bg-pit-900/80 px-1.5 py-0.5 lg:gap-2 lg:px-2 lg:py-1">
        <span
          className="h-3.5 w-1 shrink-0 rounded-full"
          style={{ background: SEAT_ACCENT.A }}
          aria-hidden
        />
        <span className="tabular text-[11px] font-bold text-pit-100 lg:text-[13px]">
          {money(seat.bankroll)}
        </span>
        {risk > 0 ? (
          <span
            className="tabular text-[10px] text-amber-300/90 lg:text-[11px]"
            title={`${money(risk)} at risk`}
          >
            <span className="text-pit-500">·</span> {money(risk)}
            <span className="hidden lg:inline"> out</span>
          </span>
        ) : null}
        <span
          className={cn(
            'tabular text-[10px] font-semibold lg:text-[11px]',
            net > 0 ? 'text-win' : net < 0 ? 'text-lose' : 'text-pit-400',
          )}
          title={`Session net: ${money(net, { sign: true })}`}
        >
          {money(net, { sign: true })}
        </span>
        {strategy ? (
          <button
            type="button"
            onClick={() => onOpenStrategy(strategy.id)}
            title={`${strategy.name} (${assigned.auto ? 'AUTO' : 'ON CALL'}) — open workshop`}
            aria-label={`${strategy.name} — open strategy workshop`}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                assigned.auto ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]' : 'bg-brass-400',
              )}
            />
          </button>
        ) : null}
        {seat.bankroll < 5 ? (
          <button
            type="button"
            onClick={() => addChips('A', table.rules.rebuyAmount)}
            className="shrink-0 rounded bg-brass-500 px-1.5 py-0.5 text-[9px] font-bold text-pit-950 hover:bg-brass-400"
          >
            BUY IN
          </button>
        ) : null}
      </div>
    );
  }

  const ids: SeatId[] = ['A', 'B'];
  return (
    <div className="seat-pills flex shrink-0 items-center gap-1 lg:gap-1.5">
      {ids.map((id) => {
        const seat = table.seats[id];
        const active = table.activeSeat === id;
        const shooting = table.shooter === id;
        const risk = atRisk(table, id);
        const net = seat.bankroll + risk - seat.buyIn;
        const assigned = seatStrategy[id];
        const strategy = library.find((x) => x.id === assigned.strategyId);

        return (
          <button
            key={id}
            type="button"
            onClick={() => {
              setActiveSeat(id);
              uiClick();
            }}
            aria-pressed={active}
            title={`${seat.name}: ${money(seat.bankroll)} · ${money(risk)} at risk · ${money(net, { sign: true })}`}
            className={cn(
              'relative flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-left transition-all lg:gap-1.5 lg:px-2 lg:py-1',
              active
                ? 'border-white/25 bg-pit-850 ring-1'
                : 'border-white/10 bg-pit-900/70 opacity-70 hover:opacity-100',
            )}
            style={active ? ({ '--tw-ring-color': SEAT_ACCENT[id] } as React.CSSProperties) : undefined}
          >
            <span
              className="h-3.5 w-1 shrink-0 rounded-full"
              style={{ background: SEAT_ACCENT[id] }}
              aria-hidden
            />
            <span className="text-[10px] font-semibold text-pit-300 xl:hidden">{id}</span>
            <span className="hidden max-w-[72px] truncate text-[11px] font-semibold text-pit-200 xl:inline">
              {seat.name}
            </span>
            {shooting ? (
              <span className="shrink-0 rounded-sm bg-brass-500/25 px-1 py-px text-[8px] font-bold tracking-wider text-brass-300">
                SH
              </span>
            ) : null}
            <span className="tabular text-[11px] font-bold text-pit-100 lg:text-[12px]">
              {money(seat.bankroll)}
            </span>
            {strategy ? (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  onOpenStrategy(strategy.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    e.preventDefault();
                    onOpenStrategy(strategy.id);
                  }
                }}
                title={`${strategy.name} (${assigned.auto ? 'AUTO' : 'ON CALL'}) — open workshop`}
                aria-label={`${seat.name} strategy: ${strategy.name}`}
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full hover:bg-white/15"
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    assigned.auto
                      ? 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.75)]'
                      : 'bg-brass-400',
                  )}
                />
              </span>
            ) : null}
            {seat.bankroll < 5 ? (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  addChips(id, table.rules.rebuyAmount);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    addChips(id, table.rules.rebuyAmount);
                  }
                }}
                className="shrink-0 rounded bg-brass-500 px-1 py-0.5 text-[8px] font-bold text-pit-950 hover:bg-brass-400"
              >
                BUY IN
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Chip rack
 * ------------------------------------------------------------------ */

export function ChipRack() {
  const chip = useGame((s) => s.chip);
  const setChip = useGame((s) => s.setChip);
  const bankroll = useGame((s) => s.table.seats[s.table.activeSeat].bankroll);

  return (
    <div className="rail chip-rack flex shrink-0 items-center rounded-lg">
      {DENOMS.map((d) => {
        const affordable = bankroll >= d.value;
        const selected = chip === d.value;
        return (
          <motion.button
            key={d.value}
            type="button"
            whileTap={{ scale: 0.92 }}
            animate={{ y: selected ? -4 : 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 30 }}
            onClick={() => {
              setChip(d.value);
              chipPick();
            }}
            disabled={!affordable}
            aria-pressed={selected}
            aria-label={`${money(d.value)} chip`}
            title={`${money(d.value)} chip`}
            className={cn(
              'chip-rack-btn relative flex shrink-0 items-center justify-center rounded-full transition-opacity',
              !affordable && 'cursor-not-allowed opacity-25',
              selected && 'drop-shadow-[0_0_8px_rgba(240,180,41,0.55)]',
            )}
          >
            <RackChip denom={d} size={42} />
          </motion.button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Single razor-slim bottom rail + floating Dealer Calls popover
 * ------------------------------------------------------------------ */

const BOX_NUMBERS = [4, 5, 6, 8, 9, 10];

export function BottomRail({
  onOpenHop,
  onOpenStrategy,
}: {
  onOpenHop: () => void;
  onOpenStrategy: (id: string | null) => void;
}) {
  const [callsOpen, setCallsOpen] = React.useState(false);
  const callsRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const table = useGame((s) => s.table);
  const seatStrategy = useGame((s) => s.seatStrategy);
  const customStrategies = useGame((s) => s.customStrategies);
  const runSeatStrategy = useGame((s) => s.runSeatStrategy);
  const numberMode = useGame((s) => s.numberMode);
  const setNumberMode = useGame((s) => s.setNumberMode);
  const maxOdds = useGame((s) => s.maxOdds);
  const halfPress = useGame((s) => s.halfPress);
  const lastHits = useGame((s) => s.lastHits);
  const undo = useGame((s) => s.undo);
  const canUndo = useGame((s) => s.undoStack.length > 0);
  const regress = useGame((s) => s.regress);
  const toggleOdds = useGame((s) => s.toggleComeOddsWorking);
  const oddsStatus = comeOddsStatus(table, table.activeSeat);
  const press = useGame((s) => s.press);
  const powerPress = useGame((s) => s.powerPress);
  const betGroup = useGame((s) => s.betGroup);
  const allWorking = useGame((s) => s.allWorking);
  const clearAll = useGame((s) => s.clearAll);
  const repeat = useGame((s) => s.repeatLastAction);
  const rolling = useGame((s) => s.rolling);
  const lastRoll = useGame((s) => s.lastRoll);
  const chip = useGame((s) => s.chip);

  React.useEffect(() => {
    if (!callsOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!callsRef.current?.contains(e.target as Node)) setCallsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setCallsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [callsOpen]);

  const mine = table.bets.filter((b) => b.seat === table.activeSeat);
  const hasNumbers = mine.some((b) => b.kind === 'PLACE' || b.kind === 'BUY' || b.kind === 'HARDWAY');
  const hasOdds = mine.some(
    (b) => b.number !== undefined && ['PASS', 'DONT_PASS', 'COME', 'DONT_COME'].includes(b.kind),
  );
  const hasPlaceOrBuy = mine.some((b) => b.kind === 'PLACE' || b.kind === 'BUY');
  const canHalfPress = lastHits.some((s) => mine.some((b) => b.id === s.betId));

  const hit = lastRoll && BOX_NUMBERS.includes(lastRoll.total) ? lastRoll.total : null;
  const pressable =
    hit !== null &&
    mine.some((b) => b.number === hit && (b.kind === 'PLACE' || b.kind === 'BUY'));
  const armed = allStrategies(customStrategies).find(
    (x) => x.id === seatStrategy[table.activeSeat].strategyId,
  );

  const pressHint =
    hit === null
      ? 'Press works on the number that just hit'
      : pressable
        ? `Press your ${hit}`
        : `Nothing on the ${hit} to press`;

  const hasIndicator = Boolean(oddsStatus || armed);

  return (
    <div ref={callsRef} className="bottom-rail relative flex min-w-0 items-center justify-between gap-1.5 lg:gap-3">
      <ChipRack />

      <div className="bottom-center flex min-w-0 items-center gap-1 lg:gap-1.5">
        <Button
          size="sm"
          className={cn(
            'bottom-btn shrink-0 gap-1 px-2',
            canUndo && !rolling && 'border-[#ad913f80] bg-[#342d1c] text-brass-300',
          )}
          onClick={undo}
          disabled={rolling || !canUndo}
          title="Undo last bet (Z)"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 20 20"
            stroke="currentColor"
            fill="none"
            strokeWidth="2.2"
            aria-hidden
          >
            <path d="M7 2 2 7l5 5M2 7h10a5 5 0 0 1 0 10H8" />
          </svg>
          <span>Undo</span>
        </Button>

        {/* High-frequency 1-tap calls shown inline only on wide desktop heights */}
        <Button
          size="sm"
          className="bottom-btn desktop-quick-call shrink-0 px-2.5"
          onClick={maxOdds}
          disabled={rolling || !hasOdds}
          title="Take or lay the full odds behind every line bet (O)"
        >
          Max Odds
        </Button>
        <Button
          size="sm"
          className="bottom-btn desktop-quick-call shrink-0 px-2.5"
          onClick={() => press(1)}
          disabled={rolling || !pressable}
          title={pressHint}
        >
          {pressable ? `Press ${hit}` : 'Press'}
        </Button>
        <Button
          size="sm"
          className="bottom-btn desktop-quick-call shrink-0 px-2.5"
          onClick={repeat}
          disabled={rolling}
          title="Put back whatever came down last roll"
        >
          Same Action
        </Button>

        <Button
          ref={triggerRef}
          size="sm"
          aria-expanded={callsOpen}
          aria-controls="dealer-calls-sheet"
          onClick={() => {
            setCallsOpen((open) => !open);
            uiClick();
          }}
          className={cn(
            'bottom-btn shrink-0 gap-1.5 px-2.5',
            callsOpen && 'border-brass-500/60 bg-[#342d1c] text-brass-200',
          )}
          title="Open dealer calls"
        >
          <span
            className={cn(
              'rounded border px-1 py-px text-[9px] font-bold tracking-wider uppercase leading-none',
              MODE_TONE[numberMode],
            )}
          >
            {MODE_LABEL[numberMode]}
          </span>
          <span className="font-semibold">Calls</span>
          {hasIndicator ? (
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                armed && seatStrategy[table.activeSeat].auto ? 'bg-emerald-400' : 'bg-brass-400',
              )}
              aria-hidden
            />
          ) : null}
          <svg
            viewBox="0 0 10 10"
            className={cn('h-2.5 w-2.5 shrink-0 opacity-75 transition-transform', callsOpen && 'rotate-180')}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2 3.5 5 6.5 8 3.5" />
          </svg>
        </Button>
      </div>

      <RollButton />

      <AnimatePresence>
        {callsOpen ? (
          <motion.div
            id="dealer-calls-sheet"
            role="region"
            aria-label="Dealer calls"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="calls-sheet thin-scroll absolute bottom-full left-1/2 z-40 mb-1.5 w-[min(660px,calc(100vw-12px))] max-h-[calc(100dvh-90px)] -translate-x-1/2 overflow-y-auto rounded-xl border border-brass-500/35 bg-pit-950/96 p-2.5 shadow-[0_-8px_40px_rgba(0,0,0,0.85)] backdrop-blur-md"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Segmented<NumberMode>
                  value={numberMode}
                  onChange={(v) => {
                    setNumberMode(v);
                    uiClick();
                  }}
                  options={[
                    { value: 'PLACE', label: 'Place', title: 'Place the number at house odds' },
                    { value: 'BUY', label: 'Buy', title: 'True odds, five percent commission' },
                    { value: 'LAY', label: 'Lay', title: 'Bet the number does not come before a seven' },
                  ]}
                />
                <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
                <Button
                  size="sm"
                  onClick={() => betGroup('INSIDE')}
                  disabled={rolling}
                  title={`Place the 5, 6, 8 and 9 at ${money(chip)} each`}
                >
                  Inside
                </Button>
                <Button
                  size="sm"
                  onClick={() => betGroup('OUTSIDE')}
                  disabled={rolling}
                  title={`Place the 4, 5, 9 and 10 at ${money(chip)} each`}
                >
                  Outside
                </Button>
                <Button
                  size="sm"
                  onClick={() => betGroup('ACROSS')}
                  disabled={rolling}
                  title={`Place all six box numbers at ${money(chip)} each`}
                >
                  Across
                </Button>
                <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
                <Button size="sm" onClick={() => allWorking(true)} disabled={rolling || !hasNumbers}>
                  All ON
                </Button>
                <Button size="sm" onClick={() => allWorking(false)} disabled={rolling || !hasNumbers}>
                  All OFF
                </Button>
                {oddsStatus ? (
                  <Button
                    size="sm"
                    onClick={toggleOdds}
                    disabled={rolling}
                    aria-pressed={oddsStatus === 'Mixed' ? 'mixed' : oddsStatus === 'Working'}
                    className={cn(
                      oddsStatus === 'Working' && 'border-[#ad913f80] bg-[#342d1c] text-brass-300',
                    )}
                    title="Toggle Come and Don't Come odds together for this come-out"
                  >
                    Come odds · {oddsStatus}
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  onClick={maxOdds}
                  disabled={rolling || !hasOdds}
                  title="Take or lay the full odds behind every line bet (O)"
                >
                  Max Odds
                </Button>
                <Button
                  size="sm"
                  onClick={() => press(1)}
                  disabled={rolling || !pressable}
                  title={pressHint}
                >
                  {pressable ? `Press ${hit}` : 'Press'}
                </Button>
                <Button
                  size="sm"
                  onClick={halfPress}
                  title="Press half the last Place or Buy win, rounded to a unit"
                  disabled={rolling || !canHalfPress}
                >
                  Half Press
                </Button>
                <Button
                  size="sm"
                  onClick={powerPress}
                  disabled={rolling || !pressable}
                  title={pressable ? `Double your ${hit}` : pressHint}
                >
                  {pressable ? `Power ${hit}` : 'Power Press'}
                </Button>
                <Button
                  size="sm"
                  onClick={regress}
                  disabled={rolling || !hasPlaceOrBuy}
                  title="Return one unit from each Place and Buy above minimum"
                >
                  Regress
                </Button>
                <Button
                  size="sm"
                  onClick={repeat}
                  disabled={rolling}
                  title="Put back whatever came down last roll"
                >
                  Same Action
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setCallsOpen(false);
                    onOpenHop();
                  }}
                  disabled={rolling}
                  title="Hop and horn high bets"
                >
                  Hop / Horn…
                </Button>
                <Button
                  size="sm"
                  onClick={() => runSeatStrategy()}
                  disabled={rolling || !armed}
                  title={
                    armed
                      ? `Put ${armed.name} on the felt now (S)`
                      : 'No strategy on this seat — open the workshop to pick one'
                  }
                >
                  Run Strategy
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCallsOpen(false);
                    onOpenStrategy(armed?.id ?? null);
                  }}
                  title="Assign a strategy or edit rules in the workshop"
                >
                  Edit Strategy…
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  className="ml-auto"
                  onClick={clearAll}
                  disabled={rolling || mine.length === 0}
                >
                  Take Down
                </Button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The dice
 * ------------------------------------------------------------------ */

export function RollButton() {
  const throwDice = useGame((s) => s.throwDice);
  const rolling = useGame((s) => s.rolling);
  const fastRoll = useGame((s) => s.fastRoll);
  const toggleFastRoll = useGame((s) => s.toggleFastRoll);
  const table = useGame((s) => s.table);
  const shooter = table.seats[table.shooter];

  return (
    <div className="roll-controls flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => {
          toggleFastRoll();
          uiClick();
        }}
        aria-pressed={fastRoll}
        title="Skip the dice animation for rapid strategy testing"
        className={cn(
          'fast-btn flex shrink-0 items-center justify-center rounded-md border text-[10px] font-bold leading-none transition-colors',
          fastRoll
            ? 'border-brass-500/60 bg-brass-500/20 text-brass-300'
            : 'border-white/10 bg-pit-800 text-pit-400 hover:text-pit-100',
        )}
      >
        FAST
      </button>
      <Button
        variant="primary"
        size="md"
        onClick={throwDice}
        disabled={rolling}
        className="roll-button min-w-0 font-bold tracking-widest uppercase"
      >
        <span className="roll-label-compact truncate">{rolling ? 'OUT…' : 'ROLL'}</span>
        <span className="roll-label-wide truncate">
          {rolling ? 'Dice are out' : `Roll · ${shooter.name}`}
        </span>
      </Button>
    </div>
  );
}
