'use client';

/**
 * The single store the UI talks to.
 *
 * It owns the table (pure engine state), the wheel's clock, the round's
 * pacing, and the handful of preferences that decide how the table behaves.
 * Every money-moving call delegates to the engine and swaps in whatever table
 * comes back, so the store cannot invent a payout of its own.
 *
 * The one piece of real logic here is the spin driver. A roulette spin has a
 * rhythm a dealer keeps: the ball is lifted and released, the table goes on
 * betting while it circles, the dealer waves "no more bets" as it slows, it
 * drops and rattles and rests, and then the dolly goes down and the dealer
 * clears and pays the layout in a fixed order. The engine has no clock, so
 * that rhythm lives here as timers that call engine functions — timed off the
 * physics' own flight and `lib/choreography`'s beats, which the felt and the
 * mixer read too. Everything the driver does, a player could do by hand; it
 * is a metronome, not a second rulebook.
 */

import * as React from 'react';
import { create } from 'zustand';
import { persistKey } from '@/lib/casino/mode';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import {
  cancelSounds,
  initAudio,
  setAudioEnabled,
  sndBallClack,
  sndBallDrop,
  sndBallLaunch,
  sndBallRoll,
  sndBigWin,
  sndChip,
  sndClick,
  sndDeny,
  sndDolly,
  sndFloorTap,
  sndFretRattle,
  sndNoMoreBets,
  sndPay,
  sndSweep,
  sndWin,
  type RollSample,
} from '@/lib/audio';
import { settlementBeats, unanimatedFlight, type Beats, type Speed } from '@/lib/choreography';
import { callAvailable, callName, expandCall } from '@/lib/engine/bets';
import { fmt, fmtSigned } from '@/lib/engine/money';
import { createRng, randomSeed, type Rng } from '@/lib/engine/rng';
import { DEFAULT_PRESET, presetById, presetRules } from '@/lib/engine/rules';
import {
  abandonSpin,
  clearBets,
  closeBets,
  createTable,
  doubleBets,
  launch,
  layoutOf,
  nextRound,
  place,
  rebet,
  rebuy,
  remove,
  renameSeat,
  seatOf,
  seatPattern,
  setPrisonChoice,
  setRules,
  setSeatOccupied,
  settle,
  takeBack,
  type ActionResult,
} from '@/lib/engine/table';
import type {
  BetId,
  CallBet,
  Placement,
  Pocket,
  PrisonChoice,
  SeatId,
  Stake,
  StakeSettlement,
  Settlement,
  TableRules,
  TableState,
} from '@/lib/engine/types';
import { pocketCall } from '@/lib/engine/wheel';
import { betAnchor, FULL } from '@/components/table/layout';
import { DEALER_ANGLE } from '@/components/wheel/model';
import {
  FPS,
  IDLE_OMEGA,
  RIGHT_HANDED,
  idleLaw,
  restFor,
  rotorState,
  simulateSpin,
  type BallRest,
  type RotorLaw,
  type SpinAnimation,
  type SpinDir,
} from '@/lib/wheel/simulate';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

export type { Speed };

export type CloseUpPref = 'AUTO' | 'ALWAYS' | 'NEVER';

export interface Prefs {
  sound: boolean;
  speed: Speed;
  closeUp: CloseUpPref;
  /** The rack's selected chip, cents. */
  chip: number;
  /** The seat whose colour a click on the felt places. */
  armed: SeatId;
  /** The stats rail, open beside the felt on a wide screen. */
  panelOpen: boolean;
  /** How many neighbours either side a click on the racetrack's numbers takes. */
  neighbours: number;
  presetId: string;
}

export type DialogId = 'rules' | 'bets' | 'help';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'win';
}

/**
 * The wheel as the stage draws it: the rotor's law and the `performance.now()`
 * it is measured from, where the ball rests, and the flight in progress.
 * Never persisted — a reload starts a fresh, idling wheel.
 */
export interface WheelClock {
  law: RotorLaw;
  lawStart: number;
  rest: BallRest | null;
  spin: SpinAnimation | null;
}

/**
 * Where the round is, as the felt needs to know it. The engine's phase says
 * what may be bet; this says what the table should be *showing*.
 *
 * - IDLE: betting, nothing in the wheel.
 * - FLIGHT: the ball is on the track; bets may still be open.
 * - CLOSED: "no more bets", the ball still moving.
 * - LANDED: the ball rests; the settlement is being dealt out beat by beat.
 */
export type Stage = 'IDLE' | 'FLIGHT' | 'CLOSED' | 'LANDED';

/** Only the result beat reveals a new pocket. Keep it lit after the dolly lifts, including on reload. */
export function winningPocket({ stage, showing, table }: Pick<State, 'stage' | 'showing' | 'table'>): Pocket | null {
  if (stage === 'LANDED') return showing?.pocket ?? null;
  return stage === 'IDLE' ? table.history.at(-1) ?? null : null;
}

/** The dealer's order after the ball rests, one step at a time (rules.md §6.5). */
export const BEATS = ['RESULT', 'DOLLY', 'SWEPT_OUTSIDE', 'SWEPT_INSIDE', 'PAID_OUTSIDE', 'PAID_INSIDE', 'LIFT'] as const;
export type Beat = (typeof BEATS)[number];

/** Whether the settlement has reached `step` yet. */
export function reached(showing: { beat: Beat } | null, step: Beat): boolean {
  return showing !== null && BEATS.indexOf(showing.beat) >= BEATS.indexOf(step);
}

/**
 * One settlement as the felt plays it. `beat` walks through the dealer's
 * order; the felt reads it rather than keeping clocks of its own.
 */
export interface Showing {
  n: number;
  pocket: Pocket;
  /**
   * The table as it stood when the ball rested, before anything was paid.
   * The rail, the plates and the header read their money from here until the
   * inside winners are paid: the dealer touches nothing before the dolly is
   * down, and the numbers on screen should not either.
   */
  table: TableState;
  /** The layout as it stood when the ball rested, losers and all. */
  before: readonly Stake[];
  sequence: readonly StakeSettlement[];
  settlements: readonly Settlement[];
  beats: Beats;
  beat: Beat;
  /** Whether the close-up carried the drop, so the result plate has somewhere to be. */
  closeUp: boolean;
}

interface State {
  table: TableState;
  prefs: Prefs;
  wheel: WheelClock;
  stage: Stage;
  closeUp: boolean;
  showing: Showing | null;
  /**
   * The bets chips were just put on, and a stamp that changes each time, so
   * the felt drops those stacks in — and only those, and only when chips
   * arrive: a stack that shrinks, or is repainted, just stays put.
   */
  placed: { stamp: number; bets: readonly BetId[] };
  dialog: DialogId | null;
  toasts: Toast[];
  /** A seed the session was started on, for the rules dialog to print. */
  seed: string;

  // Betting
  addBet: (bet: BetId) => void;
  addCall: (call: CallBet) => void;
  removeBet: (bet: BetId) => void;
  undo: () => void;
  clear: () => void;
  sameBets: () => void;
  double: () => void;
  // The wheel
  spin: () => void;
  // Seats
  arm: (seat: SeatId) => void;
  cycleSeat: (step: 1 | -1) => void;
  sit: (seat: SeatId, occupied: boolean) => void;
  rename: (seat: SeatId, name: string) => void;
  topUp: (seat: SeatId, amount: number) => void;
  setPrison: (seat: SeatId, choice: PrisonChoice) => void;
  // The table
  applyRules: (rules: TableRules, presetId: string) => void;
  newSession: () => void;
  // Chrome
  setPref: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  openDialog: (id: DialogId | null) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
  dismissToast: (id: number) => void;
}

/* ------------------------------------------------------------------ *
 * Outside the store
 * ------------------------------------------------------------------ */

/**
 * The RNG lives outside the store: it is a stream, not a value. A persisted
 * generator that resumes from a stale position looks reproducible and is not.
 */
let seed = randomSeed();
let rng: Rng = createRng(seed);

/** Every timeout the driver has scheduled, so a reset can cancel all of them. */
let timers: Array<ReturnType<typeof setTimeout>> = [];
function later(ms: number, fn: () => void): void {
  timers.push(setTimeout(fn, Math.max(0, ms)));
}
function clearTimers(): void {
  for (const t of timers) clearTimeout(t);
  timers = [];
}

let roll: { stop(delay?: number): void } | null = null;

/**
 * Each seat's placements in the current betting window, newest last, so
 * Undo takes back one click — or one call bet, which is one click's worth of
 * chips. Not persisted: an undo stack that survives a reload undoes clicks
 * nobody remembers making.
 */
const undoStacks = new Map<SeatId, Placement[][]>();

/** The layout each seat had at the last spin, for "same bets". A Map, so never persisted. */
const lastBets = new Map<SeatId, Placement[]>();

/** Remember each seat's layout for "same bets": called when the layout closes. */
function rememberBets(table: TableState): void {
  for (const s of table.seats) {
    const pattern = seatPattern(table, s.id);
    if (pattern.length) lastBets.set(s.id, pattern);
    else lastBets.delete(s.id);
  }
}

/** A seat changing hands takes its predecessor's undo stack and "same bets" with it. */
function forgetSeat(seat: SeatId): void {
  undoStacks.delete(seat);
  lastBets.delete(seat);
}

let toastId = 0;

/** The European habit: the dealer reverses the ball every spin. A Vegas dealer spins one way. */
let lastDir: SpinDir = RIGHT_HANDED;

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A wheel nobody has spun yet this page: idling, with the ball in the pocket
 * the board says came up last — after a reload the ball and the reader board
 * have to agree — or in the 0 on a fresh table.
 */
function freshWheel(kind: TableState['rules']['wheel'], last: Pocket | null = null): WheelClock {
  // The idle law's t = 0 is the page's own time origin, so nothing reads a clock during render.
  return { law: idleLaw({ angle: 0, omega: IDLE_OMEGA }), lawStart: 0, rest: restFor(last ?? 0, kind, 1), spin: null };
}

/** A spin a reload finished, to be announced once the store is back. */
let finishedOnReload: { pocket: Pocket; nets: Array<{ seat: SeatId; net: number }> } | null = null;

function seatName(table: TableState, id: SeatId): string {
  return seatOf(table, id).name;
}

/**
 * The ball's speed curve for the mixer, from the frames: the world angular
 * speed, relative to the release, sampled every tenth of a second.
 */
function rollEnvelope(anim: SpinAnimation, fromT: number): RollSample[] {
  const out: RollSample[] = [];
  const { frames, index } = anim;
  const start = index.release;
  const end = anim.restIndex;
  const speedAt = (k: number) => {
    const a = frames[Math.max(0, k - 1)];
    const b = frames[k];
    return Math.abs(b.theta - a.theta) * FPS;
  };
  const top = Math.max(1e-6, speedAt(Math.min(end, start + 2)));
  for (let k = start; k <= end; k += 6) {
    const t = k / FPS - fromT;
    if (t < 0) continue;
    out.push({ t, speed: Math.max(0, Math.min(1, speedAt(k) / top)) });
  }
  out.push({ t: end / FPS - fromT, speed: 0 });
  return out;
}

/** Lays the flight's sounds out on the audio clock, from `fromT` seconds into it. */
function scoreFlight(anim: SpinAnimation, fromT: number): void {
  roll?.stop();
  roll = sndBallRoll(rollEnvelope(anim, fromT));
  for (const e of anim.events) {
    const d = e.t - fromT;
    if (d < 0) continue;
    switch (e.kind) {
      case 'release':
        sndBallLaunch(d);
        break;
      case 'diamond':
        sndBallClack(d, e.level);
        break;
      case 'drop':
        sndBallDrop(d, e.level);
        break;
      case 'fret':
        sndFretRattle(d, e.level);
        break;
      case 'floor':
        sndFloorTap(d, e.level);
        break;
      default:
        break;
    }
  }
}

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */

const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch {
      // Private mode or a full quota: the session simply does not persist.
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      // As above.
    }
  },
};

const WIDE_ENOUGH_FOR_PANEL = 1440;

function defaultPrefs(): Prefs {
  return {
    sound: true,
    speed: 'NORMAL',
    closeUp: 'AUTO',
    chip: 500,
    armed: 'S1',
    panelOpen: typeof window !== 'undefined' && window.innerWidth >= WIDE_ENOUGH_FOR_PANEL,
    neighbours: 2,
    presetId: DEFAULT_PRESET,
  };
}

/* ------------------------------------------------------------------ *
 * The store
 * ------------------------------------------------------------------ */

export const useGame = create<State>()(
  persist(
    (set, get) => {
      /** Swap in a table the engine returned, or say why it refused. */
      const apply = (r: ActionResult, quiet = false): boolean => {
        if (r.ok) {
          set({ table: r.table });
          if (r.note) get().toast(r.note);
          return true;
        }
        if (!quiet) {
          sndDeny();
          get().toast(r.reason, 'warn');
        }
        return false;
      };

      // Use the layout's relative positions even when the compact felt is in use.
      const panFor = (bets: readonly Pick<Placement, 'bet'>[]) => {
        const layout = layoutOf(get().table);
        const x = bets.reduce((sum, p) => sum + (betAnchor(FULL, layout, p.bet)?.x ?? FULL.w / 2), 0);
        return bets.length ? (x / bets.length / FULL.w - 0.5) * 1.6 : 0;
      };

      /**
       * An action that adds chips across the layout — same bets, double — as one
       * undo step: whatever it added, bet by bet, is what Undo takes back.
       */
      const applyUndoable = (seat: SeatId, act: (t: TableState) => ActionResult) => {
        const before = new Map(seatPattern(get().table, seat).map((p) => [p.bet, p.amount]));
        if (!apply(act(get().table))) return;
        const added = seatPattern(get().table, seat)
          .map((p) => ({ bet: p.bet, amount: p.amount - (before.get(p.bet) ?? 0) }))
          .filter((p) => p.amount > 0);
        if (added.length) {
          pushUndo(seat, added);
          markPlaced(added);
          sndChip(0, 3, panFor(added));
        }
      };

      const markPlaced = (placements: readonly Placement[]) =>
        set((s) => ({ placed: { stamp: s.placed.stamp + 1, bets: placements.map((p) => p.bet) } }));

      const pushUndo = (seat: SeatId, placements: Placement[]) => {
        const stack = undoStacks.get(seat) ?? [];
        stack.push(placements);
        undoStacks.set(seat, stack);
      };

      /** Where the chips a click puts down go: the armed seat, if anybody is sitting there. */
      const armedSeat = (): SeatId | null => {
        const { table, prefs } = get();
        const seat = table.seats.find((s) => s.id === prefs.armed);
        if (seat?.occupied) return seat.id;
        return table.seats.find((s) => s.occupied)?.id ?? null;
      };

      const putDown = (placements: Placement[]) => {
        const seat = armedSeat();
        if (!seat) {
          get().toast('Take a seat first.', 'warn');
          return;
        }
        if (apply(place(get().table, seat, placements))) {
          markPlaced(placements);
          pushUndo(seat, placements);
          sndChip(0, placements.length, panFor(placements));
        }
      };

      /* -------------------------------------------------------------- *
       * The spin
       * -------------------------------------------------------------- */

      /**
       * "No more bets": the layout locks and, if wanted, the wheel comes up.
       * The layout as it stands now — late bets and all — is what "same bets"
       * will put back next round, so it is remembered here rather than at the
       * release.
       */
      const noMoreBets = (closeUp: boolean) => {
        const { table } = get();
        if (table.phase === 'SPINNING') apply(closeBets(table), true);
        rememberBets(get().table);
        sndNoMoreBets();
        set({ stage: 'CLOSED', closeUp });
      };

      /** The ball rests: settle, then deal the settlement out beat by beat. */
      const land = (closeUpUsed: boolean) => {
        let { table } = get();
        if (table.phase === 'SPINNING') {
          const closed = closeBets(table);
          if (closed.ok) table = closed.table;
        }
        if (table.phase !== 'CLOSED' || !table.spin) return;
        const before = table.stakes;
        const result = settle(table);
        if (!result.record) return;
        const { speed } = get().prefs;
        const beats = settlementBeats(speed, closeUpUsed);
        const showing: Showing = {
          n: table.spin.n,
          pocket: table.spin.pocket,
          table,
          before,
          sequence: result.sequence,
          settlements: result.settlements,
          beats,
          beat: 'RESULT',
          closeUp: closeUpUsed,
        };
        set({ table: result.table, stage: 'LANDED', showing });

        const beat = (b: Beat) => set((s) => (s.showing?.n === showing.n ? { showing: { ...s.showing, beat: b } } : {}));
        later(beats.closeUpOut, () => set({ closeUp: false }));
        later(beats.dolly, () => {
          beat('DOLLY');
          sndDolly();
        });
        const byId = layoutOf(table).byId;
        const inside = (x: StakeSettlement) => byId.get(x.bet)?.inside ?? true;
        const losing = (x: StakeSettlement) => x.outcome === 'LOSE' || x.outcome === 'HALF' || x.outcome === 'CONFISCATED';
        const paying = (x: StakeSettlement) => x.outcome === 'WIN' || x.outcome === 'FREED';
        const sweepSound = (xs: StakeSettlement[]) =>
          [...new Set(xs.map((x) => x.seat))].forEach((seat, i) => sndSweep(i * 0.09, panFor(xs.filter((x) => x.seat === seat))));
        const paySound = (xs: StakeSettlement[]) => {
          if (xs.length) sndPay(0, Math.min(6, xs.length + 2), panFor(xs));
        };
        // The dealer's order: outside losers, inside losers, outside winners, inside winners.
        later(beats.sweepOutside, () => {
          beat('SWEPT_OUTSIDE');
          sweepSound(result.sequence.filter((x) => losing(x) && !inside(x)));
        });
        later(beats.sweepInside, () => {
          beat('SWEPT_INSIDE');
          sweepSound(result.sequence.filter((x) => losing(x) && inside(x)));
        });
        later(beats.payOutside, () => {
          beat('PAID_OUTSIDE');
          paySound(result.sequence.filter((x) => paying(x) && !inside(x)));
        });
        later(beats.payInside, () => {
          beat('PAID_INSIDE');
          paySound(result.sequence.filter((x) => paying(x) && inside(x)));
        });
        later(beats.seatNets, () => {
          const best = Math.max(0, ...result.settlements.map((x) => x.net));
          const minimum = get().table.rules.limits.minInside;
          if (best >= minimum * 100) sndBigWin();
          else if (best > 0) sndWin();
        });
        // The dolly comes off a moment before the layout opens, so it can be seen to lift.
        later(beats.clear - 240, () => beat('LIFT'));
        later(beats.clear, () => {
          const r = nextRound(get().table);
          if (r.ok) set({ table: r.table });
          set({ stage: 'IDLE', showing: null });
          for (const s of get().table.seats) undoStacks.delete(s.id);
        });
      };

      return {
        table: createTable(presetRules(DEFAULT_PRESET)),
        prefs: defaultPrefs(),
        wheel: freshWheel(presetById(DEFAULT_PRESET).rules.wheel),
        stage: 'IDLE',
        closeUp: false,
        showing: null,
        placed: { stamp: 0, bets: [] },
        dialog: null,
        toasts: [],
        seed,

        addBet: (bet) => putDown([{ bet, amount: get().prefs.chip }]),

        addCall: (call) => {
          const { table, prefs } = get();
          if (!callAvailable(table.rules.wheel, call)) {
            get().toast(`${callName(call)} is not booked on this table.`, 'warn');
            return;
          }
          putDown(expandCall(table.rules.wheel, call, prefs.chip));
        },

        removeBet: (bet) => {
          const seat = armedSeat();
          if (!seat) return;
          // The undo stack survives: an entry for chips no longer there is refused
          // on its turn and the stack is dropped then, with nothing moved.
          if (apply(remove(get().table, seat, bet))) sndClick();
        },

        undo: () => {
          const seat = armedSeat();
          if (!seat) return;
          const stack = undoStacks.get(seat);
          const last = stack?.[stack.length - 1];
          if (!stack || !last) {
            get().toast('Nothing to undo.');
            return;
          }
          // Popped only once the chips are really back: a refused undo keeps its place.
          if (apply(takeBack(get().table, seat, last))) {
            stack.pop();
            sndClick();
          } else {
            undoStacks.delete(seat);
          }
        },

        clear: () => {
          const seat = armedSeat();
          if (!seat) return;
          if (apply(clearBets(get().table, seat))) {
            undoStacks.delete(seat);
            sndClick();
          }
        },

        sameBets: () => {
          const seat = armedSeat();
          if (!seat) return;
          const previous = lastBets.get(seat);
          if (!previous?.length) {
            get().toast('No previous spin to repeat.');
            return;
          }
          applyUndoable(seat, (t) => rebet(t, seat, previous));
        },

        double: () => {
          const seat = armedSeat();
          if (!seat) return;
          applyUndoable(seat, (t) => doubleBets(t, seat));
        },

        spin: () => {
          initAudio();
          const state = get();
          if (state.table.phase !== 'BETTING' || state.stage !== 'IDLE') return;
          const before = state.table;
          const r = launch(before, rng);
          if (!r.ok) {
            sndDeny();
            state.toast(r.reason, 'warn');
            return;
          }
          const table = r.table;
          const spin = table.spin!;
          const { speed, closeUp: closeUpPref } = state.prefs;
          const still = reducedMotion();
          const animate = speed !== 'FAST' && !still;
          const closeUp = animate && closeUpPref !== 'NEVER';

          clearTimers();
          set({ table, stage: 'FLIGHT', closeUp: false, showing: null });

          if (!animate) {
            // FAST, or reduced motion: no flight. The layout closes at once, and
            // after a beat the ball is simply in its pocket, the rotor turning on.
            if (table.phase === 'SPINNING') apply(closeBets(table), true);
            rememberBets(get().table);
            set({ stage: 'CLOSED' });
            later(unanimatedFlight(speed), () => {
              set((s) => ({ wheel: { ...s.wheel, rest: restFor(spin.pocket, table.rules.wheel, spin.physicsSeed), spin: null } }));
              land(false);
            });
            return;
          }

          const now = performance.now();
          const { wheel } = get();
          const kind = table.rules.wheel;
          const dir: SpinDir = kind === 'AMERICAN' || kind === 'TRIPLE' ? RIGHT_HANDED : ((-lastDir) as SpinDir);
          lastDir = dir;
          const anim = simulateSpin(
            spin.pocket,
            kind,
            {
              dir,
              releaseAngle: DEALER_ANGLE,
              rotorNow: rotorState(wheel.law, (now - wheel.lawStart) / 1000),
              ballRest: wheel.rest,
            },
            spin.physicsSeed,
          );
          set({ wheel: { law: anim.rotor, lawStart: now, rest: anim.rest, spin: anim } });
          scoreFlight(anim, 0);

          const lateBets = table.phase === 'SPINNING';
          later(anim.times.noMoreBets * 1000, () => noMoreBets(closeUp));
          if (!lateBets) set({ stage: 'CLOSED' });
          later(anim.times.rest * 1000, () => land(closeUp));
        },

        arm: (seat) => {
          set((s) => ({ prefs: { ...s.prefs, armed: seat } }));
          sndClick();
        },

        cycleSeat: (step) => {
          const { table, prefs } = get();
          const seated = table.seats.filter((s) => s.occupied);
          if (seated.length < 2) return;
          const i = seated.findIndex((s) => s.id === prefs.armed);
          const next = seated[(i + step + seated.length) % seated.length];
          get().arm(next.id);
        },

        sit: (seat, occupied) => {
          if (apply(setSeatOccupied(get().table, seat, occupied))) {
            forgetSeat(seat);
            if (occupied) get().arm(seat);
            else if (get().prefs.armed === seat) {
              const other = get().table.seats.find((s) => s.occupied);
              if (other) get().arm(other.id);
            }
          }
        },

        rename: (seat, name) => apply(renameSeat(get().table, seat, name)),

        topUp: (seat, amount) => {
          if (apply(rebuy(get().table, seat, amount))) get().toast(`${seatName(get().table, seat)} buys in for ${fmt(amount)}.`, 'ok');
        },

        setPrison: (seat, choice) => apply(setPrisonChoice(get().table, seat, choice)),

        applyRules: (rules, presetId) => {
          const { table } = get();
          if (table.phase !== 'BETTING' || get().stage !== 'IDLE') {
            get().toast('The house rules can change between spins.', 'warn');
            return;
          }
          const wheelChanged = rules.wheel !== table.rules.wheel;
          const layoutChanged = wheelChanged || rules.topLine !== table.rules.topLine;
          if (apply(setRules(table, rules))) {
            set((s) => ({
              prefs: { ...s.prefs, presetId },
              wheel: wheelChanged ? freshWheel(rules.wheel) : s.wheel,
            }));
            // Only a new layout makes the remembered bets meaningless; a new limit or zero rule does not.
            if (layoutChanged) {
              undoStacks.clear();
              lastBets.clear();
            }
          }
        },

        newSession: () => {
          clearTimers();
          cancelSounds();
          roll = null;
          seed = randomSeed();
          rng = createRng(seed);
          undoStacks.clear();
          lastBets.clear();
          const rules = get().table.rules;
          set((st) => ({
            prefs: { ...st.prefs, armed: 'S1' },
            table: createTable(rules),
            wheel: freshWheel(rules.wheel),
            stage: 'IDLE',
            closeUp: false,
            showing: null,
            seed,
          }));
        },

        setPref: (key, value) => {
          set((s) => ({ prefs: { ...s.prefs, [key]: value } }));
          if (key === 'sound') setAudioEnabled(Boolean(value));
        },

        openDialog: (id) => set({ dialog: id }),

        toast: (text, tone = 'ok') => {
          const id = ++toastId;
          set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
          setTimeout(() => get().dismissToast(id), tone === 'ok' ? 2400 : 4200);
        },

        dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      };
    },
    {
      name: persistKey('knotz-roulette'),
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      // The stats drawer's state is the window's business, not the session's: a
      // phone that inherits "open" from a desktop starts with the table covered.
      partialize: (s) => ({ table: s.table, prefs: { ...s.prefs, panelOpen: undefined } }),
      /*
       * A session saved mid-spin is finished, not voided. The pocket was
       * drawn at the release, so the spin already has a result; voiding it
       * would make the reload button a free way out of a ball seen settling
       * into a losing pocket. So a table saved in flight closes, settles on
       * the pocket it was always going to, and opens the next round. One
       * saved after the ball rested but before the dolly lifted is simply
       * finished.
       */
      merge: (persisted, current) => {
        const p = persisted as Partial<Pick<State, 'table' | 'prefs'>> | undefined;
        if (!p?.table) return current;
        let table = p.table;
        if (table.phase === 'SPINNING') {
          const r = closeBets(table);
          table = r.ok ? r.table : abandonSpin(table);
        }
        if (table.phase === 'CLOSED') {
          const pocket = table.spin?.pocket ?? null;
          const settled = settle(table);
          table = settled.record ? settled.table : abandonSpin(table);
          if (settled.record && pocket !== null) {
            finishedOnReload = { pocket, nets: settled.settlements.map((x) => ({ seat: x.seat, net: x.net })) };
          }
        }
        if (table.phase === 'SETTLED') {
          const r = nextRound(table);
          if (r.ok) table = r.table;
        }
        const prefs = { ...current.prefs, ...p.prefs, panelOpen: current.prefs.panelOpen };
        // The mixer starts enabled; a saved mute has to reach it, or the icon says 🔇 while the ball clacks.
        if (!prefs.sound) setAudioEnabled(false);
        return {
          ...current,
          table,
          prefs,
          wheel: freshWheel(table.rules.wheel, table.history.at(-1) ?? null),
        };
      },
      onRehydrateStorage: () => () => {
        if (finishedOnReload === null) return;
        const { pocket, nets } = finishedOnReload;
        finishedOnReload = null;
        // The table settled without anybody watching; say what the ball did, and what it came to.
        setTimeout(() => {
          const { table, toast } = useGame.getState();
          const said = nets.map(({ seat, net }) => `${table.seats.find((x) => x.id === seat)?.name ?? seat} ${net === 0 ? 'broke even' : fmtSigned(net)}`);
          toast(`While the page reloaded the ball landed on ${pocketCall(pocket)}${said.length ? ` — ${said.join(', ')}` : ''}.`, 'win');
        }, 0);
      },
    },
  ),
);

/** Whether the armed seat can put chips down right now. */
export function betsAreOpen(s: Pick<State, 'table' | 'stage'>): boolean {
  return s.table.phase === 'BETTING' || (s.table.phase === 'SPINNING' && s.stage === 'FLIGHT');
}

/**
 * The table whose *money* the screen should show: the one the ball rested on
 * until the inside winners are paid, then the settled one. The felt reads the
 * stakes beat by beat itself; this is for the plates, the rail and the header.
 */
export function useShownTable(): TableState {
  const table = useGame((s) => s.table);
  const showing = useGame((s) => s.showing);
  return React.useMemo(() => shownTable(table, showing), [table, showing]);
}

/**
 * The snapshot's money on today's seats: a rebuy, a rename or a new prison
 * answer made while the dealer is paying shows at once, and only the
 * settlement itself waits for its beat.
 */
export function shownTable(table: TableState, showing: Showing | null): TableState {
  if (!showing || reached(showing, 'PAID_INSIDE')) return table;
  const snap = showing.table;
  return {
    ...snap,
    seats: table.seats.map((live) => {
      const was = snap.seats.find((x) => x.id === live.id);
      if (!was) return live;
      const bought = live.boughtIn - was.boughtIn;
      return { ...live, bankroll: was.bankroll + bought, stats: was.stats };
    }),
  };
}
