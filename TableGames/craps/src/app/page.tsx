'use client';

import { AnimatePresence, motion } from 'motion/react';
import * as React from 'react';
import { BottomRail, SeatPills } from '@/components/Controls';
import { HopDialog, NewSessionDialog, SettingsDialog } from '@/components/Dialogs';
import { BetInspector, QuickHelp, StickmanRail } from '@/components/TableGuide';
import { VIEW, anchorFor } from '@/components/table/layout';
import type { Bet, BetLocation, SeatId } from '@/lib/engine/types';
import type { BetSpec } from '@/lib/engine/table';
import { StartScreen } from '@/components/Setup';
import { StrategyWorkshop } from '@/components/strategy/Workshop';
import { DiceStage } from '@/components/dice/DiceStage';
import { Hud } from '@/components/hud/Hud';
import { Felt } from '@/components/table/Felt';
import { Button, cn } from '@/components/ui/primitives';
import {
  chipDrop,
  chipSlide,
  comeTravel,
  natural,
  payout,
  pointMade,
  puckOff,
  puckOn,
  rake,
  refuse,
  setSoundEnabled,
  setAmbienceEnabled,
  sevenOut,
  uiClick,
} from '@/lib/audio';
import { onCasinoFloor } from '@/lib/casino/mode';
import { atRisk } from '@/lib/engine/table';
import { DENOMS } from '@/components/table/Chip';
import { allStrategies, useGame } from '@/lib/store/useGame';

/*
 * The beats of a roll, in seconds after it settles.
 *
 * Read against Fx.tsx: the loss flights are the shortest thing on the felt and
 * the rake has to be over before they are, the win flash runs longest and the
 * payout sits inside it, and the puck lands late enough that it is heard as a
 * separate event rather than as part of the sting.
 */
const RAKE_AT = 0.09;
const PAYOUT_AT = 0.17;
const TRAVEL_AT = 0.3;
const PUCK_OFF_AT = 0.55;
/** A bot's chips go down after the roll's own sounds have had the floor. */
const BOT_AT = 0.45;

/**
 * How tall a drop of chips sounds.
 *
 * A dollar figure is not a chip count, but the felt draws a stack the same way:
 * more money, more chips. Doubling the money adds one chip to the sound, which
 * keeps a $5 place bet and a $200 one audibly different without letting the
 * second turn into a landslide.
 */
function stackFor(amount: number, unit: number): number {
  const units = Math.max(1, amount / Math.max(1, unit));
  return Math.max(1, Math.min(5, Math.round(1 + Math.log2(units))));
}

/**
 * How many calls a strategy actually landed on a given roll.
 *
 * Only successful entries count. A rule refused for want of chips has not moved
 * anything and should not sound like it has — the toast already says so.
 */
function countCalls(log: ReadonlyArray<{ roll: number; ok: boolean }>, roll: number): number {
  let n = 0;
  for (const entry of log) if (entry.roll === roll && entry.ok) n += 1;
  return n;
}

function panAt(location: BetLocation) {
  return anchorFor(location).x * 2 / VIEW.w - 1;
}

/** Average changed stacks, including stacks taken down entirely. */
function chipPan(before: Bet[], after: Bet[]) {
  const bets = new Map(before.map((b) => [b.id, b]));
  let sum = 0;
  let count = 0;
  for (const bet of after) {
    if (bets.get(bet.id) !== bet) {
      sum += panAt(bet);
      count++;
    }
    bets.delete(bet.id);
  }
  for (const bet of bets.values()) {
    sum += panAt(bet);
    count++;
  }
  return sum / Math.max(1, count);
}

function subscribeToNarrowScreen(change: () => void) {
  const query = window.matchMedia('(width < 80rem)');
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

export default function Page() {
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [spot, setSpot] = React.useState<BetSpec | null>(null);
  const [hopOpen, setHopOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [newOpen, setNewOpen] = React.useState(false);
  const [newSessionKey, setNewSessionKey] = React.useState(0);
  const [strategyOpen, setStrategyOpen] = React.useState(false);
  /** Which system the workshop should land on — a seat badge names its own. */
  const [strategyFocus, setStrategyFocus] = React.useState<string | null>(null);
  const [strategyKey, setStrategyKey] = React.useState(0);

  const openStrategy = React.useCallback((id: string | null = null) => {
    setStrategyFocus(id);
    // Bumping the key remounts the workshop, which is how it lands on the
    // strategy the caller named without an effect syncing it afterwards.
    setStrategyKey((k) => k + 1);
    setStrategyOpen(true);
  }, []);

  // The saved session only exists on the client, so the first paint waits for
  // the store to rehydrate rather than flashing a default table and correcting
  // itself. Subscribing to persist's own signal avoids a cascading re-render.
  const hydrated = React.useSyncExternalStore(
    (onChange) => useGame.persist.onFinishHydration(onChange),
    () => useGame.persist.hasHydrated(),
    () => false,
  );

  const initPhysics = useGame((s) => s.initPhysics);
  const sessionStarted = useGame((s) => s.sessionStarted);
  const table = useGame((s) => s.table);
  const solo = table.solo;
  const undo = useGame((s) => s.undo);
  const undoCount = useGame((s) => s.undoCount);
  const ambience = useGame((s) => s.ambienceOn);
  const modalOpen = hopOpen || settingsOpen || strategyOpen || newOpen || helpOpen;
  const soundOn = useGame((s) => s.soundOn);
  // The roll score and the chip cues both need what the last roll actually did
  // with the money, and settlements carry their own location and amount.
  const settlements = useGame((s) => s.settlements);
  const strategyMemory = useGame((s) => s.strategyMemory);
  const throwDice = useGame((s) => s.throwDice);
  const setChip = useGame((s) => s.setChip);
  const setActiveSeat = useGame((s) => s.setActiveSeat);
  const maxOdds = useGame((s) => s.maxOdds);
  const runSeatStrategy = useGame((s) => s.runSeatStrategy);
  const rolling = useGame((s) => s.rolling);
  // A saved desktop sidebar should never cover the touch controls on load.
  const narrow = React.useSyncExternalStore(subscribeToNarrowScreen,
    () => window.matchMedia('(width < 80rem)').matches, () => false);
  const [drawer, setDrawer] = React.useState(false);
  const sidebar = useGame((s) => s.showHud);
  const toggleSidebar = useGame((s) => s.toggleHud);
  const hudOpen = narrow ? drawer : sidebar;
  const toggleHud = React.useCallback(() => {
    if (narrow) setDrawer((open) => !open);
    else toggleSidebar();
  }, [narrow, toggleSidebar]);

  React.useEffect(() => void initPhysics(), [initPhysics]);
  React.useEffect(() => setSoundEnabled(soundOn), [soundOn]);
  React.useEffect(() => {
    setAmbienceEnabled(ambience && sessionStarted);
    return () => setAmbienceEnabled(false);
  }, [ambience, sessionStarted]);

  /*
   * The score for a roll.
   *
   * A settled roll is not one sound, it is four beats in the order a real table
   * plays them: the call, the stick clearing the losers, the dealers paying the
   * winners, and the puck coming off. The offsets below are picked against the
   * effect layers in Fx rather than by feel — the rake sits under the loss
   * flights, the payout under the win flash, and the puck lands after both.
   *
   * This is the only place in the app that decides what a roll sounds like.
   * Fx.tsx is read-only decoration by design and stays that way; it is handed a
   * settlement list and draws it, and this is handed the same list and plays it.
   */
  const lastAnnounced = React.useRef<number | null>(null);
  React.useEffect(() => {
    const rec = table.history[table.history.length - 1];
    const index = rec?.index ?? -1;

    /*
     * A restored session arrives with its last roll already in history. Taking
     * the index present at mount as already-announced is the audio half of
     * Felt's `openingRoll`: without it, reopening the tab replays yesterday's
     * seven out into an empty room.
     */
    if (lastAnnounced.current === null) {
      lastAnnounced.current = index;
      return;
    }
    if (!rec) { lastAnnounced.current = -1; return; }
    if (index === lastAnnounced.current) return;
    lastAnnounced.current = index;

    let wins = 0;
    let losses = 0;
    let winPan = 0;
    let lossPan = 0;
    let travelled = false;
    for (const s of settlements) {
      if (s.type === 'WIN' && s.credit > 0) {
        wins += 1;
        winPan += panAt(s.at);
      } else if (s.type === 'LOSE' && s.debit > 0) {
        losses += 1;
        lossPan += panAt(s.at);
      } else if (s.type === 'MOVE') travelled = true;
    }

    if (rec.outcome === 'SEVEN_OUT') sevenOut();
    else if (rec.outcome === 'POINT_MADE') pointMade();
    else if (rec.outcome === 'NATURAL') natural();
    else if (rec.outcome === 'POINT_ESTABLISHED') puckOn();

    if (losses > 0) rake(losses, RAKE_AT, lossPan / losses);
    if (wins > 0) payout(wins, PAYOUT_AT, winPan / wins);
    if (travelled) comeTravel(TRAVEL_AT);
    // The point coming down: made, or sevened off. Both end with the puck
    // flipped over, and neither is the same event as the sting that preceded it.
    if (rec.pointBefore !== null && rec.pointAfter === null) puckOff(PUCK_OFF_AT);
  }, [table.history, settlements]);

  /*
   * Chips hitting the felt, and chips coming back off it.
   *
   * Bets are placed from four different places — a click on the layout, the
   * grouped dealer calls, the hop dialog and a strategy — and only one of those
   * is in this file. Rather than sprinkling a call site into each, this watches
   * the one thing they all move: how much money the seats have at risk. A rise
   * between rolls is chips going down whoever put them there, and a fall is
   * chips coming back.
   *
   * The roll itself is excluded, because a roll moves money for reasons the
   * score above has already spoken for. The one thing that leaves uncovered is
   * a bot betting in the same commit as the roll it is reacting to, which is
   * exactly what autoplay does, so that case is read off the strategy log and
   * lands after the sting has cleared.
   */
  const chipsRef = React.useRef<{
    bets: Bet[];
    undoCount: number;
    rolls: number;
    risk: number;
    tailA: unknown;
    tailB: unknown;
  } | null>(null);
  React.useEffect(() => {
    const risk = atRisk(table, 'A') + atRisk(table, 'B');
    const rolls = table.stats.rolls;
    const tailA = strategyMemory.A.log.at(-1);
    const tailB = strategyMemory.B.log.at(-1);

    const prev = chipsRef.current;
    chipsRef.current = { bets: table.bets, undoCount, rolls, risk, tailA, tailB };
    if (!prev) return;

    const spoke = tailA !== prev.tailA || tailB !== prev.tailB;

    if (rolls !== prev.rolls) {
      if (!spoke) return;
      const calls =
        countCalls(strategyMemory.A.log, table.rollCount) +
        countCalls(strategyMemory.B.log, table.rollCount);
      // One rule that spoke is one chip. chipDrop caps the stack itself.
      if (calls > 0) chipDrop(calls, BOT_AT, chipPan(prev.bets, table.bets));
      return;
    }

    const delta = risk - prev.risk;
    if (!delta && undoCount === prev.undoCount) return;
    const pan = chipPan(prev.bets, table.bets);
    const stack = stackFor(Math.abs(delta), table.rules.minBet);
    if (delta < 0 || undoCount !== prev.undoCount) chipSlide(stack, 0, pan);
    else chipDrop(stack, 0, pan);
  }, [table, strategyMemory, undoCount]);

  /* Escape closes the narrow stats drawer when no modal is open. */
  React.useEffect(() => {
    if (!narrow || !drawer || modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [narrow, drawer, modalOpen]);

  /* Keyboard: the shortcuts a regular would want. */
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sessionStarted || modalOpen || e.defaultPrevented || e.isComposing ||
          e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return;

      if (e.key === ' ' || e.key === 'Enter') {
        if (el?.closest('button, a, [role="button"], [role="switch"], [tabindex]')?.matches(':focus-visible')) return;
        e.preventDefault();
        if (!e.repeat) throwDice();
      } else if (e.key >= '1' && e.key <= '7') {
        const d = DENOMS[Number(e.key) - 1];
        if (d && d.value <= table.seats[table.activeSeat].bankroll) setChip(d.value);
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen(true);
      } else if (e.key.toLowerCase() === 'z' && !e.repeat) undo();
      else if (e.key.toLowerCase() === 'a') setActiveSeat('A');
      else if (e.key.toLowerCase() === 'b' && !solo) setActiveSeat('B');
      else if (e.key.toLowerCase() === 'o') maxOdds();
      else if (e.key.toLowerCase() === 'h') toggleHud();
      // The call a player on a strategy makes most: put my system on the felt.
      else if (e.key.toLowerCase() === 's') runSeatStrategy();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [throwDice, setChip, setActiveSeat, maxOdds, toggleHud, runSeatStrategy, solo, sessionStarted, modalOpen, undo, table]);

  if (!hydrated) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-pit-400">
        Setting the table…
      </div>
    );
  }

  // Nobody has sat down yet: the setup screen is the whole page until they do.
  if (!sessionStarted) return <StartScreen />;

  return (
    <div className="flex h-full flex-col">
      <TopBar
        onHelp={() => setHelpOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        onStrategies={openStrategy}
        onNew={() => {
          setNewSessionKey((k) => k + 1);
          setNewOpen(true);
        }}
        hudOpen={hudOpen}
        onToggleHud={toggleHud}
      />

      <main
        className={cn(
          'table-floor grid min-h-0 flex-1',
          hudOpen ? 'xl:grid-cols-[minmax(0,1fr)_352px]' : 'grid-cols-1',
        )}
      >
        <div className="play-area">
          <div className="felt-stage relative min-h-0">
            <div className="absolute inset-0">
              <Felt onInspect={setSpot} onOpenHop={() => setHopOpen(true)} />
            </div>
            <DiceStage />
            <div className="pointer-events-none absolute inset-x-0 top-1 z-30 flex justify-center">
              <BetInspector spot={spot} />
            </div>
            <div className="table-notice pointer-events-none absolute inset-x-0 z-30 flex justify-center">
              {rolling ? (
                <span className="rounded-full bg-black/60 px-3 py-1 text-[11px] tracking-widest text-brass-300 uppercase backdrop-blur">
                  Dice are out
                </span>
              ) : (
                <Toasts />
              )}
            </div>
          </div>

          <BottomRail
            onOpenHop={() => setHopOpen(true)}
            onOpenStrategy={openStrategy}
          />
        </div>

        {/* Wide: a column beside the felt. Narrower: a slide-over drawer with
            backdrop dismissal and an explicit close button, docked flush below
            the slim header so the table stays full-bleed on load. */}
        {hudOpen ? (
          <>
            {narrow ? (
              <div
                className="hud-drawer-narrow fixed inset-x-0 bottom-0 z-30 bg-black/50 backdrop-blur-[1px] xl:hidden"
                onClick={() => setDrawer(false)}
                aria-hidden
              />
            ) : null}
            <aside
              className={cn(
                'thin-scroll min-h-0 overflow-y-auto',
                'max-xl:hud-drawer-narrow max-xl:fixed max-xl:right-0 max-xl:bottom-0 max-xl:z-40 max-xl:w-[min(360px,calc(100vw-24px))]',
                'max-xl:border-l max-xl:border-white/10 max-xl:bg-pit-950/96 max-xl:p-2.5',
                'max-xl:shadow-[0_0_60px_rgba(0,0,0,0.75)] max-xl:backdrop-blur',
              )}
              aria-label="Session statistics"
            >
              {narrow ? (
                <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                  <span className="stat-label text-brass-300">Session stats</span>
                  <button
                    type="button"
                    onClick={() => setDrawer(false)}
                    aria-label="Close statistics"
                    className="flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-pit-850 text-sm leading-none text-pit-200 hover:bg-pit-700 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              ) : null}
              <Hud />
            </aside>
          </>
        ) : null}
      </main>

      <QuickHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      <HopDialog open={hopOpen} onClose={() => setHopOpen(false)} />
      <StrategyWorkshop
        key={`workshop-${strategyKey}`}
        open={strategyOpen}
        initialId={strategyFocus}
        onClose={() => setStrategyOpen(false)}
      />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {/* Keyed on each opening so its fields start from the current table
          without an effect having to reset them. The key is prefixed because
          these remount counters are siblings in one children array and both
          start at zero -- two bare counters collide on `0` at first mount. */}
      <NewSessionDialog
        key={`new-session-${newSessionKey}`}
        open={newOpen}
        onClose={() => setNewOpen(false)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Unified ultra-slim top header
 * ------------------------------------------------------------------ */

function TopBar({
  onHelp,
  onSettings,
  onStrategies,
  onNew,
  hudOpen,
  onToggleHud,
}: {
  onHelp: () => void;
  onSettings: () => void;
  onStrategies: (id?: string | null) => void;
  onNew: () => void;
  hudOpen: boolean;
  onToggleHud: () => void;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const table = useGame((s) => s.table);
  const onPoint = table.point !== null;
  const sound = useGame((s) => s.soundOn);
  const toggleSound = useGame((s) => s.toggleSound);
  const ambience = useGame((s) => s.ambienceOn);
  const toggleAmbience = useGame((s) => s.toggleAmbience);
  const seatStrategy = useGame((s) => s.seatStrategy);
  const customStrategies = useGame((s) => s.customStrategies);
  const library = allStrategies(customStrategies);
  const inCasino = onCasinoFloor();

  const seatIds: SeatId[] = table.solo ? ['A'] : ['A', 'B'];
  const seatSummaries = seatIds.map((id) => {
    const assigned = seatStrategy[id];
    const strategy = library.find((x) => x.id === assigned.strategyId) ?? null;
    return { id, seatName: table.seats[id].name, assigned, strategy };
  });
  const anyStrategy = seatSummaries.some((s) => s.strategy !== null);
  const anyAuto = seatSummaries.some((s) => s.strategy !== null && s.assigned.auto);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  return (
    <header className={cn('topbar relative z-30 flex shrink-0 items-center', inCasino && 'in-casino-frame')}>
      <h1 className="topbar-brand shrink-0">
        <span
          className="text-xs font-bold tracking-[0.16em] text-brass-400 uppercase xl:text-base xl:tracking-[0.2em]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <span className="xl:hidden">Craps</span>
          <span className="hidden xl:inline">Knotz Craps</span>
        </span>
      </h1>

      <span
        className={cn(
          'shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase leading-none lg:px-2 lg:py-1 lg:text-[10px]',
          onPoint
            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
            : 'border-brass-500/35 bg-brass-500/15 text-brass-300',
        )}
      >
        {onPoint ? `PT ${table.point}` : 'Come out'}
      </span>

      <SeatPills onOpenStrategy={(id) => onStrategies(id)} />

      <StickmanRail />

      <div className="top-actions flex shrink-0 items-center gap-1 lg:gap-1.5">
        <Button
          size="sm"
          aria-pressed={sound}
          onClick={toggleSound}
          title={sound ? 'Mute table sound' : 'Unmute table sound'}
          aria-label={sound ? 'Mute table sound' : 'Unmute table sound'}
          className="px-1.5"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden stroke="currentColor" fill="none" strokeWidth="2">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            <path d={sound ? 'M15 8q4 4 0 8m3-11q7 7 0 14' : 'M16 9l6 6m0-6-6 6'} />
          </svg>
        </Button>

        <Button
          size="sm"
          variant={hudOpen ? 'secondary' : 'ghost'}
          aria-pressed={hudOpen}
          onClick={onToggleHud}
          title={hudOpen ? 'Hide statistics (H)' : 'Show statistics (H)'}
        >
          Stats
        </Button>

        <Button
          size="sm"
          onClick={onHelp}
          title="Odds, procedure and shortcuts (?)"
          aria-label="Quick help"
          className="px-1.5"
        >
          ?
        </Button>

        <Button
          size="sm"
          onClick={() => onStrategies(null)}
          className="desktop-strategies-btn relative gap-1.5"
          title="Assign a system to a seat, or build your own"
        >
          <span>Strategies</span>
          {anyStrategy ? (
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                anyAuto ? 'bg-emerald-400' : 'bg-brass-400',
              )}
              aria-hidden
            />
          ) : null}
        </Button>

        <div ref={menuRef} className="relative shrink-0">
          <Button
            ref={triggerRef}
            size="sm"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setMenuOpen((open) => !open);
              uiClick();
            }}
            className={cn(
              'gap-1',
              menuOpen && 'border-brass-500/60 bg-[#342d1c] text-brass-200',
            )}
            title="Table menu: strategies, house rules, ambience, new session"
          >
            <span>Menu</span>
            {anyStrategy ? (
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  anyAuto ? 'bg-emerald-400' : 'bg-brass-400',
                )}
                aria-hidden
              />
            ) : null}
            <svg
              viewBox="0 0 10 10"
              className={cn('h-2.5 w-2.5 shrink-0 opacity-75 transition-transform', menuOpen && 'rotate-180')}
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

          <AnimatePresence>
            {menuOpen ? (
              <motion.div
                role="menu"
                aria-label="Table menu"
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.12 }}
                className="thin-scroll absolute top-full right-0 z-50 mt-1 max-h-[calc(100dvh-44px)] w-64 overflow-y-auto rounded-xl border border-brass-500/35 bg-pit-950/96 p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.85)] backdrop-blur-md"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onStrategies(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-pit-100 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <span>Strategies</span>
                    {anyStrategy ? (
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full',
                          anyAuto ? 'bg-emerald-400' : 'bg-brass-400',
                        )}
                        aria-hidden
                      />
                    ) : null}
                  </span>
                  <span className="text-[10px] text-pit-400">Workshop</span>
                </button>

                <div className="mb-1 space-y-0.5 border-b border-white/10 px-2 pb-1.5">
                  {seatSummaries.map(({ id, seatName, assigned, strategy }) => (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onStrategies(strategy?.id ?? null);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-[10px] hover:bg-white/5"
                    >
                      <span className="min-w-0 truncate text-pit-300">
                        {table.solo ? 'Strategy' : `${seatName}`}
                        {' · '}
                        <span className={strategy ? 'text-brass-300' : 'text-pit-400'}>
                          {strategy ? strategy.name : 'By hand'}
                        </span>
                      </span>
                      {strategy ? (
                        <span
                          className={cn(
                            'shrink-0 rounded-sm px-1 py-px text-[8px] font-bold tracking-wider',
                            assigned.auto
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-white/10 text-pit-300',
                          )}
                        >
                          {assigned.auto ? 'AUTO' : 'CALL'}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSettings();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-pit-100 hover:bg-white/10"
                >
                  <span>House rules</span>
                  <span className="text-[10px] text-pit-400">{table.rules.oddsScheme} odds</span>
                </button>

                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={ambience && sound}
                  disabled={!sound}
                  onClick={() => {
                    toggleAmbience();
                    uiClick();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-pit-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Ambience</span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
                      ambience && sound
                        ? 'bg-brass-500/25 text-brass-300'
                        : 'bg-white/10 text-pit-400',
                    )}
                  >
                    {!sound ? 'Muted' : ambience ? 'On' : 'Off'}
                  </span>
                </button>

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onNew();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-pit-100 hover:bg-white/10"
                >
                  <span>New session</span>
                  <span className="text-[10px] text-pit-400">{table.stats.rolls}r</span>
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ *
 * Toasts
 * ------------------------------------------------------------------ */

function Toasts() {
  const toast = useGame((s) => s.toast);
  const dismiss = useGame((s) => s.dismissToast);

  React.useEffect(() => {
    if (!toast) return;
    if (toast.tone === 'warn') refuse();
    const t = setTimeout(dismiss, toast.tone === 'win' ? 2600 : 2000);
    return () => clearTimeout(t);
  }, [toast, dismiss]);

  return (
    <AnimatePresence>
      {toast ? (
        <motion.div
          key={toast.id}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          className={cn(
            'rounded-full border px-4 py-2 text-sm font-semibold shadow-xl backdrop-blur',
            toast.tone === 'win' && 'border-emerald-400/40 bg-emerald-950/85 text-emerald-200',
            toast.tone === 'warn' && 'border-rose-400/40 bg-rose-950/85 text-rose-200',
            toast.tone === 'ok' && 'border-white/10 bg-pit-900/90 text-pit-100',
          )}
        >
          {toast.text}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
