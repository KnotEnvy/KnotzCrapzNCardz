/**
 * The table, and every legal move on it.
 *
 * This is the state machine. Each exported action takes the table and returns
 * either a new one or a refusal carrying a reason the UI shows as a toast —
 * never a thrown error, never a mutation, never a partially applied move. That
 * shape is what lets the same functions drive the felt, the betting systems
 * and the measurement suite: a bot physically cannot make a bet a player
 * could not, because there is no second path into the state.
 *
 * A spin runs the way a Strip dealer runs it:
 *
 *   BETTING   the layout is open; chips go down and come back up freely
 *   SPINNING  the ball is on the track. The pocket was drawn at the release
 *             and nothing may show it; bets stay open, as they do at every
 *             live table, until the dealer waves off
 *   CLOSED    "no more bets": the layout is locked until the ball rests
 *   SETTLED   the dolly is on the number and resolve.ts has paid the table;
 *             the winners are still up, and the dolly lifts on `nextRound`
 *
 * Chips leave a bankroll the moment they go down, exactly as they leave a
 * player's stack, and come back when they are picked up — or, if the ball
 * says so, in `settle`. Nothing in this file pays anybody; the one thing here
 * that returns more or less than a player put down is `setRules` or a seat
 * standing up while a stake is held en prison, and that is resolve.ts's
 * `releasePrison` doing it.
 *
 * Written as plain structural updates throughout. Every seat, stake and list
 * that an action does not touch is shared with the table it came from.
 */

import { layoutFor, type Layout } from './bets';
import { fmt } from './money';
import { releasePrison } from './resolve';
import type { Rng } from './rng';
import { maxStakeFor, validateRules } from './rules';
import {
  POCKET_SLOTS,
  SEAT_IDS,
  type BetId,
  type Placement,
  type Pocket,
  type PrisonChoice,
  type Seat,
  type SeatId,
  type SeatStats,
  type Stake,
  type TableRules,
  type TableState,
} from './types';
import { pocketLabel, wheelOf } from './wheel';

export { settle, type SettleResult } from './resolve';

/* ------------------------------------------------------------------ *
 * Results
 * ------------------------------------------------------------------ */

/**
 * The return shape of every legal move.
 *
 * A refusal is a first-class outcome with a sentence in it, not an exception
 * and not a silent no-op. The felt turns `reason` straight into a toast, which
 * is why every one of them below is written as something a dealer would say.
 * `note` is for a move that went through but did something the player should
 * hear about — chips that came back, a prison settled at half.
 */
export type ActionResult = { ok: true; table: TableState; note?: string } | { ok: false; reason: string };

export function ok(table: TableState, note?: string): ActionResult {
  return { ok: true, table, note };
}

export function refuse(reason: string): ActionResult {
  return { ok: false, reason };
}

/* ------------------------------------------------------------------ *
 * Construction
 * ------------------------------------------------------------------ */

export const DEFAULT_BANKROLL = 100_000; // $1,000 in cents.

/** Wheel-chip colours the felt can draw (design.md's `--seat-1` … `--seat-6`). One per seated player. */
export const SEAT_COLOUR_COUNT = 6;

/** The physics seed is one 32-bit word. */
export const PHYSICS_SEED_RANGE = 2 ** 32;

export function emptyStats(): SeatStats {
  return { spins: 0, wagered: 0, returned: 0, expectedLoss: 0, biggestWin: 0, winningSpins: 0, netHistory: [] };
}

/** A seat at position `index` (0 for S1). Its colour is its position, so the defaults never clash. */
export function createSeat(id: SeatId, index: number, occupied: boolean, bankroll = DEFAULT_BANKROLL): Seat {
  return {
    id,
    name: `Seat ${index + 1}`,
    occupied,
    bankroll,
    boughtIn: bankroll,
    colour: index % SEAT_COLOUR_COUNT,
    prisonChoice: 'PRISON',
    stats: emptyStats(),
  };
}

/**
 * A fresh table: five seats, the first `seats` of them occupied (one by
 * default), each with its own bankroll and wheel-chip colour.
 *
 * The rules are taken as given — they come from a preset or through
 * `setRules`, both of which are validated — and copied, so a preset's object
 * is never shared with a live table.
 */
export function createTable(rules: TableRules, options: { seats?: number; bankroll?: number } = {}): TableState {
  const count = Math.min(SEAT_IDS.length, Math.max(1, Math.floor(options.seats ?? 1)));
  const bankroll = options.bankroll ?? DEFAULT_BANKROLL;
  return {
    rules: { ...rules, limits: { ...rules.limits } },
    seats: SEAT_IDS.map((id, i) => createSeat(id, i, i < count, bankroll)),
    phase: 'BETTING',
    stakes: [],
    spin: null,
    settled: false,
    dolly: null,
    history: [],
    counts: new Array<number>(POCKET_SLOTS).fill(0),
    spins: 0,
    records: [],
  };
}

/* ------------------------------------------------------------------ *
 * Lookups
 * ------------------------------------------------------------------ */

/** The table's layout: the catalogue its wheel and top line book. Memoised by `layoutFor`. */
export function layoutOf(table: TableState): Layout {
  return layoutFor(table.rules.wheel, table.rules.topLine);
}

/** A seat by id. Throws on an unknown one, which is a programming error rather than a move. */
export function seatOf(table: TableState, id: SeatId): Seat {
  const seat = table.seats.find((s) => s.id === id);
  if (!seat) throw new Error(`No seat ${id}`);
  return seat;
}

/** Replace one seat, sharing every other seat by reference. */
function updateSeat(table: TableState, id: SeatId, fn: (seat: Seat) => Seat): TableState {
  return { ...table, seats: table.seats.map((s) => (s.id === id ? fn(s) : s)) };
}

/** Every stake a seat has down, free and en prison. */
export function stakesOf(table: TableState, seat: SeatId): Stake[] {
  return table.stakes.filter((s) => s.seat === seat);
}

/** The seat's free stake on a bet: what it can add to, pick up, or double. */
export function freeStake(table: TableState, seat: SeatId, bet: BetId): number {
  return table.stakes.find((s) => s.seat === seat && s.bet === bet && !s.prison)?.amount ?? 0;
}

/** The seat's stake held en prison on a bet, if any. */
export function prisonStake(table: TableState, seat: SeatId, bet: BetId): number {
  return table.stakes.find((s) => s.seat === seat && s.bet === bet && s.prison)?.amount ?? 0;
}

/** Everything a seat has on the layout, free and en prison. Its net is `bankroll + onLayout − boughtIn`. */
export function onLayout(table: TableState, seat: SeatId): number {
  let total = 0;
  for (const s of table.stakes) if (s.seat === seat) total += s.amount;
  return total;
}

/**
 * The seat's free stakes as placements: its pattern. The store takes this at
 * the release as "last spin's bets" for `rebet`; prison stakes are not part of
 * a pattern, because nobody chose to put them down.
 */
export function seatPattern(table: TableState, seat: SeatId): Placement[] {
  return table.stakes.filter((s) => s.seat === seat && !s.prison).map((s) => ({ bet: s.bet, amount: s.amount }));
}

/** Whether chips may go down or come up right now: the layout is open, or the ball is up and late bets are on. */
export function betsOpen(table: TableState): boolean {
  return closedReason(table) === null;
}

function closedReason(table: TableState): string | null {
  switch (table.phase) {
    case 'BETTING':
      return null;
    case 'SPINNING':
      return table.rules.lateBets ? null : 'No more bets.';
    case 'CLOSED':
      return 'No more bets.';
    case 'SETTLED':
      return 'Wait for the dolly to come off the layout.';
  }
}

type Gate = { seat: Seat; reason?: undefined } | { seat?: undefined; reason: string };

/** The checks every chip movement starts with: the layout is open, and the seat is there. */
function openFor(table: TableState, seatId: SeatId): Gate {
  const closed = closedReason(table);
  if (closed) return { reason: closed };
  const seat = table.seats.find((s) => s.id === seatId);
  if (!seat) return { reason: 'There is no such seat.' };
  if (!seat.occupied) return { reason: 'That seat is empty.' };
  return { seat };
}

/** Placements added up by bet, in the order they were first named. */
function byBet(placements: readonly Placement[]): Map<BetId, number> {
  const out = new Map<BetId, number>();
  for (const p of placements) out.set(p.bet, (out.get(p.bet) ?? 0) + p.amount);
  return out;
}

/** The layout with a seat's free stakes changed by `delta` per bet: added to, reduced, created or removed at zero. */
function adjust(stakes: readonly Stake[], seat: SeatId, delta: ReadonlyMap<BetId, number>): Stake[] {
  const seen = new Set<BetId>();
  const next: Stake[] = [];
  for (const s of stakes) {
    const d = s.seat === seat && !s.prison ? delta.get(s.bet) : undefined;
    if (d === undefined) {
      next.push(s);
      continue;
    }
    seen.add(s.bet);
    if (s.amount + d > 0) next.push({ ...s, amount: s.amount + d });
  }
  for (const [bet, d] of delta) if (!seen.has(bet) && d > 0) next.push({ seat, bet, amount: d });
  return next;
}

/* ------------------------------------------------------------------ *
 * Betting
 * ------------------------------------------------------------------ */

/**
 * Put chips down: one or more placements for one seat, all or nothing.
 *
 * Each placement *adds* to the seat's free stake on that bet — a click puts a
 * chip on top of whatever is there — and a call bet or a doubled layout
 * arrives as one call of many placements, so a refusal leaves every chip
 * where it was. Checked here: the layout is open, the bet is booked, the
 * amount is whole wheel chips, the stake stays within the bet's maximum, and
 * the bankroll covers the lot.
 *
 * The minimums are *not* checked here. A dealer lets a player build a $10
 * inside bet from ten $1 chips, and refusing the first $1 because it is not
 * yet $10 would make that impossible; they are checked when the ball is
 * released (`launch`) and again at "no more bets" (`closeBets`).
 */
export function place(table: TableState, seatId: SeatId, placements: readonly Placement[]): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  if (placements.length === 0) return refuse('Nothing to place.');

  const layout = layoutOf(table);
  const { limits } = table.rules;
  for (const p of placements) {
    if (!layout.byId.has(p.bet)) return refuse('That bet is not on this layout.');
    if (!Number.isInteger(p.amount) || p.amount <= 0) return refuse('A bet has to be at least one chip.');
    if (p.amount % limits.minChip !== 0) return refuse(`Bets go down in multiples of ${fmt(limits.minChip)}.`);
  }

  const adds = byBet(placements);
  let total = 0;
  for (const [bet, add] of adds) {
    const spec = layout.byId.get(bet)!;
    const max = maxStakeFor(limits, spec.kind);
    if (freeStake(table, seatId, bet) + add > max) return refuse(`${spec.name} takes at most ${fmt(max)}.`);
    total += add;
  }
  if (total > gate.seat.bankroll) return refuse('That is more than the bankroll.');

  return ok({
    ...updateSeat(table, seatId, (s) => ({ ...s, bankroll: s.bankroll - total })),
    stakes: adjust(table.stakes, seatId, adds),
  });
}

/**
 * Pick chips back up: the exact inverse of `place`, all or nothing.
 *
 * What the store's undo calls with the placements it is undoing, so one undo
 * of a call bet lifts the whole call. A prison stake is never touched: it is
 * the free stake on the bet that comes down.
 */
export function takeBack(table: TableState, seatId: SeatId, placements: readonly Placement[]): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  if (placements.length === 0) return refuse('Nothing to take back.');
  const { minChip } = table.rules.limits;
  for (const p of placements) {
    if (!Number.isInteger(p.amount) || p.amount <= 0) return refuse('Those chips are not on the layout.');
    // Half a wheel chip cannot be picked up, and leaving one behind would leave a stake the release refuses.
    if (p.amount % minChip !== 0) return refuse(`Chips come up in multiples of ${fmt(minChip)}.`);
  }
  const subs = byBet(placements);
  let total = 0;
  for (const [bet, sub] of subs) {
    if (sub > freeStake(table, seatId, bet)) return refuse('Those chips are not on the layout.');
    total += sub;
  }
  const delta = new Map([...subs].map(([bet, sub]) => [bet, -sub]));
  return ok({
    ...updateSeat(table, seatId, (s) => ({ ...s, bankroll: s.bankroll + total })),
    stakes: adjust(table.stakes, seatId, delta),
  });
}

/** Pick one bet's free stake up, whole. A stake held en prison is locked until the next spin decides it. */
export function remove(table: TableState, seatId: SeatId, bet: BetId): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  const amount = freeStake(table, seatId, bet);
  if (amount === 0) {
    return refuse(prisonStake(table, seatId, bet) > 0 ? 'That bet is en prison until the next spin.' : 'There is nothing on that bet.');
  }
  return takeBack(table, seatId, [{ bet, amount }]);
}

/** Every free stake the seat has, back to its bankroll. Prison stakes stay under their markers. */
export function clearBets(table: TableState, seatId: SeatId): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  const pattern = seatPattern(table, seatId);
  if (pattern.length === 0) {
    return refuse(
      stakesOf(table, seatId).length > 0 ? 'Only the bets en prison are down, and they stay until the next spin.' : 'There are no bets to take down.',
    );
  }
  return takeBack(table, seatId, pattern);
}

/**
 * Put last spin's pattern back up, as a level rather than a helping.
 *
 * Each bet is topped up to what it was, never added to: a winner that stayed
 * up is already there and gets nothing, and pressing the button twice is the
 * same as pressing it once. It goes through the same gates `place` applies,
 * and what no longer fits — a bet this layout does not book, a stake above a
 * lowered maximum, chips the bankroll cannot cover — is skipped rather than
 * refusing the whole pattern, because a player who has just lost most of a
 * stack still wants what they can afford back on the layout. Skipped in the
 * pattern's own order, so the bets the player made first are the ones kept.
 */
export function rebet(table: TableState, seatId: SeatId, previous: readonly Placement[]): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  if (previous.length === 0) return refuse('Nothing to re-bet.');

  const layout = layoutOf(table);
  const { limits } = table.rules;
  let left = gate.seat.bankroll;
  let skipped = false;
  const adds: Placement[] = [];
  for (const [bet, target] of byBet(previous)) {
    const spec = layout.byId.get(bet);
    const fits =
      spec !== undefined && Number.isInteger(target) && target > 0 && target % limits.minChip === 0 && target <= maxStakeFor(limits, spec.kind);
    if (!fits) {
      skipped = true;
      continue;
    }
    const add = target - freeStake(table, seatId, bet);
    if (add <= 0) continue;
    if (add > left) {
      skipped = true;
      continue;
    }
    left -= add;
    adds.push({ bet, amount: add });
  }

  if (adds.length === 0) return refuse(skipped ? 'Last spin’s bets no longer fit.' : 'Those bets are already down.');
  const res = place(table, seatId, adds);
  if (!res.ok || !skipped) return res;
  return ok(res.table, 'Some of last spin’s bets no longer fit and were left off.');
}

/** Double every free stake the seat has, all or nothing, through `place`'s gates. */
export function doubleBets(table: TableState, seatId: SeatId): ActionResult {
  const gate = openFor(table, seatId);
  if (gate.reason !== undefined) return refuse(gate.reason);
  const pattern = seatPattern(table, seatId);
  if (pattern.length === 0) return refuse('Nothing to double.');
  return place(table, seatId, pattern);
}

/* ------------------------------------------------------------------ *
 * Minimums
 * ------------------------------------------------------------------ */

/**
 * Whether a seat's layout meets the table minimum, as the sentence a dealer
 * would say if it does not — or null.
 *
 * Inside, the *sum* of the seat's inside bets must reach the minimum, spread
 * however the player likes; outside, *each* bet must reach it alone. "If the
 * table minimum is $5, that means the player must play $5 on each of the
 * outside bets as well as five $1 chips on the inside." Stakes held en prison
 * are not new bets and count toward neither.
 */
export function checkMinimums(table: TableState, seatId: SeatId): string | null {
  const seat = table.seats.find((s) => s.id === seatId);
  if (!seat || !seat.occupied) return null;
  const layout = layoutOf(table);
  const { minInside, minOutside } = table.rules.limits;
  let inside = 0;
  for (const s of table.stakes) {
    if (s.seat !== seatId || s.prison) continue;
    const spec = layout.byId.get(s.bet);
    if (!spec) continue;
    if (spec.inside) inside += s.amount;
    else if (s.amount < minOutside) {
      return `${seat.name}: ${fmt(s.amount)} on ${spec.name} is ${fmt(minOutside - s.amount)} short of the ${fmt(minOutside)} outside minimum.`;
    }
  }
  if (inside > 0 && inside < minInside) {
    return `${seat.name}: the inside bets come to ${fmt(inside)}, ${fmt(minInside - inside)} short of the ${fmt(minInside)} inside minimum.`;
  }
  return null;
}

/**
 * The sentence `launch` would refuse with, or null when the ball can go.
 *
 * The last gate before a spin, and the UI can ask it to explain a dead Spin
 * button. It re-checks what `place` already refuses — a bet the layout does
 * not book, a stake above its maximum or off the chip — because this is the
 * last moment before money is decided, and one door left open upstream, or
 * one hand-edited saved session, would otherwise spin on a bet nobody could
 * have made.
 */
export function launchRefusal(table: TableState): string | null {
  if (table.phase !== 'BETTING') return 'The ball is already in the wheel.';
  if (table.stakes.length === 0) return 'There are no bets on the layout.';
  const layout = layoutOf(table);
  const { limits } = table.rules;
  for (const s of table.stakes) {
    const seat = table.seats.find((x) => x.id === s.seat);
    if (!seat || !seat.occupied) return 'There is a bet down for an empty seat.';
    const spec = layout.byId.get(s.bet);
    if (!spec) return 'There is a bet down that this layout does not book.';
    if (!Number.isInteger(s.amount) || s.amount <= 0) return 'There is a bet down that is not a whole stake.';
    if (s.prison) continue;
    if (s.amount % limits.minChip !== 0) return `${seat.name}: ${spec.name} is not whole ${fmt(limits.minChip)} chips.`;
    const max = maxStakeFor(limits, spec.kind);
    if (s.amount > max) return `${seat.name}: ${spec.name} takes at most ${fmt(max)}.`;
  }
  for (const seat of table.seats) {
    const short = checkMinimums(table, seat.id);
    if (short) return short;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * The spin
 * ------------------------------------------------------------------ */

/**
 * Release the ball.
 *
 * The only action that takes an `Rng`, because this is where the pocket is
 * decided: exactly two draws, the pocket and then a 32-bit seed for the
 * ball's physics, and none at all if the spin is refused. The pocket goes
 * into `table.spin` and must not reach the screen — or a screen reader —
 * before the ball rests; the physics is told where to land.
 */
export function launch(table: TableState, rng: Rng): ActionResult {
  const refusal = launchRefusal(table);
  if (refusal) return refuse(refusal);
  const wheel = wheelOf(table.rules.wheel);
  const pocket = wheel.order[rng.int(wheel.size)];
  const physicsSeed = rng.int(PHYSICS_SEED_RANGE);
  return launchWith(table, pocket, physicsSeed);
}

/**
 * The release, with the pocket and the physics seed already chosen.
 *
 * Everything `launch` does after the draws. It is its own export so a test
 * can say "the ball lands in 00" rather than hunting for a seed that happens
 * to spin it — which is how every settlement branch is pinned. The game
 * itself only ever reaches it through `launch`.
 *
 * With late bets on, the table goes to SPINNING and the layout stays open
 * until `closeBets`; with them off, straight to CLOSED.
 */
export function launchWith(table: TableState, pocket: Pocket, physicsSeed: number): ActionResult {
  const refusal = launchRefusal(table);
  if (refusal) return refuse(refusal);
  if (!wheelOf(table.rules.wheel).order.includes(pocket)) return refuse(`There is no ${pocketLabel(pocket)} on this wheel.`);
  if (!Number.isInteger(physicsSeed) || physicsSeed < 0 || physicsSeed >= PHYSICS_SEED_RANGE) {
    return refuse('The physics seed has to be a 32-bit word.');
  }
  return ok({
    ...table,
    phase: table.rules.lateBets ? 'SPINNING' : 'CLOSED',
    spin: { n: table.spins + 1, pocket, physicsSeed },
    settled: false,
    dolly: null,
  });
}

/**
 * "No more bets." The layout locks until the ball rests.
 *
 * The dealer's call cannot be refused, so the minimums are enforced here by
 * handing back what falls short rather than by refusing: bets placed or taken
 * down while the ball was on the track can leave a seat under the minimum
 * the release checked, and a dealer pushes a short bet back to the player
 * before the ball drops. Inside, that is every inside bet of a seat whose
 * inside total falls short; outside, each short box. The note names them.
 *
 * Already CLOSED — the table that dealt without late bets — is a no-op, so
 * the store can call this at the physics' moment whatever the rules are.
 */
export function closeBets(table: TableState): ActionResult {
  if (table.phase === 'CLOSED') return ok(table);
  if (table.phase !== 'SPINNING') return refuse('The ball is not in the wheel.');

  const layout = layoutOf(table);
  const { minInside, minOutside } = table.rules.limits;
  const back = new Map<SeatId, number>();
  const notes: string[] = [];
  const shortStakes = new Set<Stake>();

  for (const seat of table.seats) {
    const free = table.stakes.filter((s) => s.seat === seat.id && !s.prison);
    const inside = free.filter((s) => layout.byId.get(s.bet)?.inside);
    const insideTotal = inside.reduce((n, s) => n + s.amount, 0);
    if (insideTotal > 0 && insideTotal < minInside) {
      for (const s of inside) shortStakes.add(s);
      notes.push(`${seat.name}: ${fmt(insideTotal)} inside is under the ${fmt(minInside)} minimum and came back.`);
    }
    for (const s of free) {
      const spec = layout.byId.get(s.bet);
      if (spec && !spec.inside && s.amount < minOutside) {
        shortStakes.add(s);
        notes.push(`${seat.name}: ${fmt(s.amount)} on ${spec.name} is under the ${fmt(minOutside)} minimum and came back.`);
      }
    }
  }
  for (const s of shortStakes) back.set(s.seat, (back.get(s.seat) ?? 0) + s.amount);

  return ok(
    {
      ...table,
      phase: 'CLOSED',
      stakes: shortStakes.size > 0 ? table.stakes.filter((s) => !shortStakes.has(s)) : table.stakes,
      seats: back.size > 0 ? table.seats.map((s) => (back.has(s.id) ? { ...s, bankroll: s.bankroll + back.get(s.id)! } : s)) : table.seats,
    },
    notes.length > 0 ? notes.join(' ') : undefined,
  );
}

/* ------------------------------------------------------------------ *
 * Between spins
 * ------------------------------------------------------------------ */

/**
 * Lift the dolly and open the layout.
 *
 * Nothing else moves: `settle` has already swept the losers and left the
 * winners up, and the chips on the layout are already off the bankrolls, so
 * there is nothing a bankroll can no longer cover.
 */
export function nextRound(table: TableState): ActionResult {
  if (table.phase !== 'SETTLED') return refuse(table.phase === 'BETTING' ? 'The layout is already open.' : 'The ball is still rolling.');
  if (!table.settled) return refuse('The spin has not been paid.');
  return ok({ ...table, phase: 'BETTING', spin: null, settled: false, dolly: null });
}

/**
 * "No spin." Back to betting with every stake where it is and nothing paid.
 *
 * A dealer calls it when the ball does not make its four revolutions, or
 * leaves the wheel; "the wagers on the layout are void and will be valid for
 * the next spin". The store also calls it on a reload during a spin: the
 * driver's timers are gone, and there is no honest way to resume a ball in
 * flight. Chips stay on the layout because they never left it — they came off
 * the bankrolls when they went down, and they will be decided by the re-spin.
 *
 * `settled` decides whether anything is owed. A spin that has already been
 * paid is simply finished, which is `nextRound`: the blackjack table once
 * refunded a paid round during its settlement hold, and this checks from the
 * start.
 */
export function abandonSpin(table: TableState): TableState {
  if (table.phase === 'BETTING') return table;
  return { ...table, phase: 'BETTING', spin: null, settled: false, dolly: null };
}

/**
 * Change the table's rules, between spins, and reconcile the chips already
 * down.
 *
 * The one door onto the layout that does not go through `place`, so it ends
 * with the same invariants. On a different layout — another wheel, or the
 * triple-zero table's other top line — every free stake goes back to its
 * player, because the bets they were on may not exist any more, and the
 * reader board starts again with the wheel. On the same layout each stake is
 * brought inside the new maximum and onto whole new wheel chips, the excess
 * back to the bankroll.
 *
 * A stake held en prison cannot follow a table that no longer deals en
 * prison, or no longer has its bet, so it is settled as the French
 * regulation settles a session's last spin: half back (`releasePrison`).
 */
export function setRules(table: TableState, rules: TableRules): ActionResult {
  if (table.phase !== 'BETTING') return refuse('Wait for the spin to finish.');
  const problem = validateRules(rules);
  if (problem) return refuse(problem);

  const next: TableRules = { ...rules, limits: { ...rules.limits } };
  const before = layoutOf(table);
  const after = layoutFor(next.wheel, next.topLine);
  const newLayout = before !== after;
  const notes: string[] = [];

  let t = table;
  if (newLayout || next.zeroRule !== 'EN_PRISON') {
    const { table: released, released: n } = releasePrison(t, null);
    if (n > 0) notes.push('The bets en prison were settled at half, as the French rule settles the last spin of a session.');
    t = released;
  }

  const back = new Map<SeatId, number>();
  const stakes: Stake[] = [];
  let moved = false;
  for (const s of t.stakes) {
    if (s.prison) {
      stakes.push(s);
      continue;
    }
    const spec = newLayout ? undefined : after.byId.get(s.bet);
    const cap = spec ? maxStakeFor(next.limits, spec.kind) : 0;
    const keep = Math.floor(Math.min(s.amount, cap) / next.limits.minChip) * next.limits.minChip;
    if (keep < s.amount) {
      moved = true;
      back.set(s.seat, (back.get(s.seat) ?? 0) + s.amount - keep);
    }
    if (keep > 0) stakes.push(keep === s.amount ? s : { ...s, amount: keep });
  }
  if (moved) notes.push(newLayout ? 'The layout changed, so every bet came back to its player.' : 'Some chips came down to fit the new limits.');

  const wheelChanged = next.wheel !== table.rules.wheel;
  return ok(
    {
      ...t,
      rules: next,
      stakes,
      seats: back.size > 0 ? t.seats.map((s) => (back.has(s.id) ? { ...s, bankroll: s.bankroll + back.get(s.id)! } : s)) : t.seats,
      history: wheelChanged ? [] : t.history,
      counts: wheelChanged ? new Array<number>(POCKET_SLOTS).fill(0) : t.counts,
    },
    notes.length > 0 ? notes.join(' ') : undefined,
  );
}

/* ------------------------------------------------------------------ *
 * Seats
 * ------------------------------------------------------------------ */

/**
 * Sit a player down or stand one up, between spins.
 *
 * Standing up takes the seat's free stakes back to its bankroll and settles
 * any stake held en prison at half — the player's last spin. Sitting down
 * keeps the seat's colour unless another seated player has it, in which case
 * the seat takes the first colour nobody is using: no two players at a
 * roulette table ever share a colour.
 */
export function setSeatOccupied(table: TableState, seatId: SeatId, occupied: boolean): ActionResult {
  if (table.phase !== 'BETTING') return refuse('Wait for the spin to finish.');
  const seat = table.seats.find((s) => s.id === seatId);
  if (!seat) return refuse('There is no such seat.');
  if (seat.occupied === occupied) return ok(table);

  if (occupied) {
    const taken = new Set(table.seats.filter((s) => s.occupied).map((s) => s.colour));
    const colour = taken.has(seat.colour) ? freeColour(taken) : seat.colour;
    return ok(updateSeat(table, seatId, (s) => ({ ...s, occupied: true, colour })));
  }

  if (table.seats.filter((s) => s.occupied).length === 1) return refuse('Somebody has to be at the table.');
  const { table: t, released } = releasePrison(table, [seatId]);
  const free = t.stakes.filter((s) => s.seat === seatId);
  const back = free.reduce((n, s) => n + s.amount, 0);
  return ok(
    {
      ...updateSeat(t, seatId, (s) => ({ ...s, occupied: false, bankroll: s.bankroll + back })),
      stakes: t.stakes.filter((s) => s.seat !== seatId),
    },
    released > 0 ? 'The bets en prison were settled at half.' : undefined,
  );
}

function freeColour(taken: ReadonlySet<number>): number {
  for (let c = 0; c < SEAT_COLOUR_COUNT; c++) if (!taken.has(c)) return c;
  return 0;
}

export function renameSeat(table: TableState, seatId: SeatId, name: string): ActionResult {
  const index = table.seats.findIndex((s) => s.id === seatId);
  if (index < 0) return refuse('There is no such seat.');
  const trimmed = name.trim().slice(0, 16);
  return ok(updateSeat(table, seatId, (s) => ({ ...s, name: trimmed || `Seat ${index + 1}` })));
}

/**
 * Buy more chips. A rebuy is new money, not a win, so it goes into
 * `boughtIn` as well as the bankroll and moves nobody's net. Allowed at any
 * moment — a player can buy in while the ball is on the track, and it changes
 * nothing the spin will read.
 */
export function rebuy(table: TableState, seatId: SeatId, amount: number): ActionResult {
  if (!table.seats.some((s) => s.id === seatId)) return refuse('There is no such seat.');
  if (!Number.isInteger(amount) || amount <= 0) return refuse('A rebuy has to be a positive amount.');
  return ok(updateSeat(table, seatId, (s) => ({ ...s, bankroll: s.bankroll + amount, boughtIn: s.boughtIn + amount })));
}

/** Change a seat's wheel-chip colour, between spins, to one no other seated player has. */
export function setSeatColour(table: TableState, seatId: SeatId, colour: number): ActionResult {
  if (table.phase !== 'BETTING') return refuse('Change colours between spins.');
  if (!table.seats.some((s) => s.id === seatId)) return refuse('There is no such seat.');
  if (!Number.isInteger(colour) || colour < 0 || colour >= SEAT_COLOUR_COUNT) return refuse('There is no such colour.');
  if (table.seats.some((s) => s.id !== seatId && s.occupied && s.colour === colour)) return refuse('Another player has that colour.');
  return ok(updateSeat(table, seatId, (s) => ({ ...s, colour })));
}

/**
 * How a seat answers the en prison question, asked in advance: at a real
 * table the croupier asks when the zero comes up; here the answer stands
 * until changed. It may be changed while the layout is open — the ball's
 * result is hidden until then — and not after "no more bets".
 */
export function setPrisonChoice(table: TableState, seatId: SeatId, choice: PrisonChoice): ActionResult {
  const closed = closedReason(table);
  if (closed) return refuse(closed);
  if (!table.seats.some((s) => s.id === seatId)) return refuse('There is no such seat.');
  if (choice !== 'HALF' && choice !== 'PRISON') return refuse('The answer is half back or prison.');
  return ok(updateSeat(table, seatId, (s) => ({ ...s, prisonChoice: choice })));
}
