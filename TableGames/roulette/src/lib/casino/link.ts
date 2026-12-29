'use client';

/**
 * Knotz Roulette, on the casino floor.
 *
 * The only file at this table that knows a casino exists. It reads the store,
 * writes the store, and replaces the actions that would otherwise create money.
 * Nothing in `engine/`, nothing in the ball simulation and nothing on the felt
 * changes, and outside the casino this returns a no-op.
 */

import { createCasinoClient, type CasinoClient } from './client';
import { onCasinoFloor } from './mode';
import { fmt } from '@/lib/engine/money';
import { layoutOf } from '@/lib/engine/table';
import type { SeatId, TableState } from '@/lib/engine/types';
import { pocketLabel } from '@/lib/engine/wheel';
import { reached, useGame } from '@/lib/store/useGame';

/** The slug this table is registered under in the floor's catalog. */
export const GAME_SLUG = 'roulette';

/** A win worth putting on the ticker, in cents. */
const SHOUT_FROM = 40_000;

/**
 * Everything the player has at this table.
 *
 * Placing a stake in roulette deducts it from `seat.bankroll` immediately, so
 * the table total is every seat's bankroll plus every stake on the layout
 * (both free stakes and stakes held en prison).
 */
export function held(table: TableState): number {
  let total = 0;
  for (const seat of table.seats) total += seat.bankroll;
  for (const stake of table.stakes) total += stake.amount;
  return total;
}

/** What is committed on the layout right now, free and en prison. */
export function exposure(table: TableState): number {
  let total = 0;
  for (const stake of table.stakes) total += stake.amount;
  return total;
}

/** True only while betting is open and nothing sits on the layout. */
export function quiet(table: TableState): boolean {
  return table.phase === 'BETTING' && table.stakes.length === 0;
}

function occupiedSeats(table: TableState): SeatId[] {
  return table.seats.filter((s) => s.occupied).map((s) => s.id);
}

/**
 * Spread `total` cents across the occupied seats (falling back to `S1` when
 * none are occupied), putting any remainder on the first occupied seat and
 * zeroing unoccupied seats. Each seat's `boughtIn` moves by the same delta as
 * its bankroll so `bankroll + onLayout - boughtIn` stays equal to its recorded
 * session net.
 */
export function spread(table: TableState, total: number): TableState {
  const open = occupiedSeats(table);
  const boxes = open.length > 0 ? open : (['S1'] as SeatId[]);
  const safeTotal = Math.max(0, total);
  const each = Math.floor(safeTotal / boxes.length);
  const remainder = safeTotal - each * boxes.length;

  return {
    ...table,
    seats: table.seats.map((seat) => {
      if (!boxes.includes(seat.id)) {
        return { ...seat, bankroll: 0, boughtIn: seat.boughtIn - seat.bankroll };
      }
      const share = each + (seat.id === boxes[0] ? remainder : 0);
      return {
        ...seat,
        bankroll: share,
        boughtIn: seat.boughtIn + (share - seat.bankroll),
      };
    }),
  };
}

/**
 * Apply an authoritative table chip total (`bankroll + stakes`).
 *
 * When the layout is empty, `spread` distributes the full total across the
 * occupied seats. When stakes are already down (free or en prison), only the
 * shortfall above `held(table)` is added to the active (or first occupied)
 * seat's bankroll so chips already on the layout are never double-counted.
 */
export function applyFunds(table: TableState, total: number, armed: SeatId = 'S1'): TableState {
  if (table.stakes.length === 0) return spread(table, total);

  const delta = Math.max(0, total - held(table));
  if (delta === 0) return table;

  const open = occupiedSeats(table);
  const target = open.includes(armed) ? armed : (open[0] ?? 'S1');

  return {
    ...table,
    seats: table.seats.map((seat) =>
      seat.id === target
        ? { ...seat, bankroll: seat.bankroll + delta, boughtIn: seat.boughtIn + delta }
        : seat,
    ),
  };
}

export function linkToFloor(): () => void {
  if (!onCasinoFloor()) return () => {};

  let client: CasinoClient | null = null;
  let settled = false;

  const original = {
    newSession: useGame.getState().newSession,
    sit: useGame.getState().sit,
  };

  const fund = (total: number) => {
    useGame.setState((s) => ({ table: applyFunds(s.table, total, s.prefs.armed) }));
  };

  const position = () => {
    const { table } = useGame.getState();
    const stats = table.seats.reduce(
      (acc, s) => ({
        wagered: acc.wagered + s.stats.wagered,
        won: acc.won + Math.max(0, s.stats.returned - s.stats.wagered),
      }),
      { wagered: 0, won: 0 },
    );
    return {
      chips: held(table),
      atRisk: exposure(table),
      wagered: stats.wagered,
      won: stats.won,
      rounds: table.spins,
    };
  };

  client = createCasinoClient({
    game: GAME_SLUG,
    title: 'Knotz Roulette',
    capabilities: ['chip-sync', 'cash-out', 'busy-signal', 'events', 'top-up'],

    onSeat: (table) => {
      if (!table.resumed) original.newSession();
      useGame.getState().rename('S1', table.player.handle);
      fund(table.chips);

      /*
       * Close the money taps. Outside the casino each of these is correct.
       *
       * `topUp` mints chips locally; on the floor it asks the cashier and real
       * chips come back through `onCredit`.
       *
       * `newSession` resets every bankroll to the default; keep the table's
       * existing chips instead.
       *
       * `sit` splits the single casino stack across open seats when the layout
       * is quiet.
       */
      useGame.setState({
        topUp: (_seat: SeatId, cents: number) => client?.needChips(Math.max(0, cents)),
        newSession: () => {
          const chips = held(useGame.getState().table);
          original.newSession();
          fund(chips);
        },
        sit: (seat: SeatId, occupied: boolean) => {
          const chips = held(useGame.getState().table);
          original.sit(seat, occupied);
          if (quiet(useGame.getState().table)) fund(chips);
        },
      });
    },

    onCredit: ({ total }) => fund(total),

    onCashOutRequest: () => {
      if (settled) return;
      settled = true;
      const owed = held(useGame.getState().table);
      // Clear stakes and bankrolls before replying so nothing remains bettable
      // while the frame closes.
      useGame.setState((s) => ({
        table: spread({ ...s.table, stakes: [] }, 0),
        stage: 'IDLE',
        showing: null,
      }));
      client?.cashedOut(owed);
    },

    onStandalone: () => {
      /* Framed and flagged but nobody answered: play on the local save. */
    },
  });

  const unsubscribe = useGame.subscribe((state, previous) => {
    if (settled) return;

    const live = state.stage !== 'IDLE' || state.table.phase !== 'BETTING';
    const wasLive = previous.stage !== 'IDLE' || previous.table.phase !== 'BETTING';
    if (live !== wasLive) client?.setBusy(live);

    if (state.stage === 'IDLE' && previous.stage !== 'IDLE') {
      client?.report(position());
      if (held(state.table) === 0) client?.needChips(state.table.rules.limits.minInside * 20);
    } else if (
      state.stage === 'IDLE' &&
      state.table.phase === 'BETTING' &&
      exposure(state.table) !== exposure(previous.table)
    ) {
      client?.report(position());
    }

    /* --- the ticker --- */

    if (reached(state.showing, 'PAID_INSIDE') && !reached(previous.showing, 'PAID_INSIDE')) {
      const showing = state.showing!;
      const net = showing.settlements.reduce((sum, s) => sum + s.net, 0);
      if (net >= SHOUT_FROM) {
        client?.announce('big-win', `took ${fmt(net)} off roulette`, net);
      }

      const layout = layoutOf(showing.table);
      const hit = showing.sequence.find((s) => {
        if (s.outcome !== 'WIN') return false;
        const spec = layout.byId.get(s.bet);
        return spec?.kind === 'STRAIGHT' && spec.pays === 35;
      });
      if (hit) {
        client?.announce('feature', `hit ${pocketLabel(showing.pocket)} straight up at roulette`, hit.won);
      }
    }
  });

  return () => {
    unsubscribe();
    client?.dispose();
    client = null;
  };
}
