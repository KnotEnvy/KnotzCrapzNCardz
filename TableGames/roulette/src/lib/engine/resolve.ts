/**
 * Settlement.
 *
 * The only code in the game that pays anybody. Every chip on the layout left
 * a bankroll when it went down; this decides, stake by stake, what comes back
 * — winnings to the bankroll, a half-back, nothing — and what stays on the
 * layout for the next spin.
 *
 * Three rules of a real table shape it:
 *
 *   - **Winning bets stay up.** A dealer pays the winnings beside a winning
 *     stack and leaves the stack where it is; it rides again unless the
 *     player picks it up. So a win returns nothing to the bankroll but its
 *     winnings, and the stake `remains`.
 *
 *   - **The zero rules touch only the even-money boxes.** Surrender and la
 *     partage hand half back. En prison asks each seat its standing question —
 *     half back, or prison — and a prison stake stays on the layout under a
 *     marker, locked, to be freed without winnings if its bet wins the next
 *     spin and lost on anything else, a second zero included.
 *
 *   - **A dealer works in a fixed order.** Losers first, outside then inside;
 *     then outside winners; then inside winners, straight-ups last. The
 *     settlement lists every stake in exactly that order, so the felt can
 *     choreograph straight down the array without re-deriving a rule of the
 *     game.
 *
 * Every stake has already left its bankroll, so what goes *back* (`won` plus
 * `returned`), what stays (`remains`) and what the ledger records (`net`) are
 * different numbers, named apart everywhere — the distinction that keeps a
 * settlement function from paying a stake twice.
 */

import { greenTreatment, prisonStakeExpectedLoss, stakeExpectedLoss, subRatio, value } from './analysis';
import { isEvenMoney, layoutFor } from './bets';
import { winnings } from './money';
import { maxStakeFor } from './rules';
import type {
  BetSpec,
  Pocket,
  PrisonChoice,
  Seat,
  SeatId,
  SeatStats,
  Settlement,
  SpinRecord,
  Stake,
  StakeOutcome,
  StakeSettlement,
  TableRules,
  TableState,
} from './types';
import { isZero } from './wheel';

/** The reader board's memory: the pockets the marquee and the tally read. */
export const HISTORY_LIMIT = 500;
/** Spins kept for the charts, newest last. */
export const RECORDS_LIMIT = 1_000;
/** Points on each seat's net line. Enough for a long session, short enough to persist every spin. */
export const NET_HISTORY_LIMIT = 1_000;

export interface SettleResult {
  table: TableState;
  /** One per seat that had money on the layout, in seat order; each seat's stakes in dealer order. */
  settlements: Settlement[];
  /** Every stake on the table, all seats together, in the order a dealer works them. */
  sequence: StakeSettlement[];
  /** What went into `table.records`; null when the guard refused. */
  record: SpinRecord | null;
}

/* ------------------------------------------------------------------ *
 * One stake
 * ------------------------------------------------------------------ */

/**
 * What one stake comes to on one pocket.
 *
 * Split out because it is the rule of the game in its smallest form, and the
 * piece the tests pin branch by branch. It reads a stake and returns what
 * moves; `settle` does the bookkeeping, including the one adjustment made
 * after this — a freed stake joining a winning one above the bet's maximum.
 */
export function settleStake(
  stake: Stake,
  spec: BetSpec | undefined,
  pocket: Pocket,
  rules: TableRules,
  choice: PrisonChoice,
): StakeSettlement {
  const base = { seat: stake.seat, bet: stake.bet, amount: stake.amount };
  const a = stake.amount;

  /*
   * A bet the layout does not book cannot reach here through the table —
   * `place` refuses it and `launch` checks again — but a damaged saved
   * session could. Handing the stake back is the answer that can never pay
   * out money nobody could have won.
   */
  if (!spec) return { ...base, outcome: 'FREED', won: 0, returned: a, remains: 0, net: 0 };

  const covered = spec.pockets.includes(pocket);

  if (stake.prison) {
    // "Les mises placées en prison qui devraient gagner reprennent purement
    // et simplement leur liberté. Les autres sont définitivement perdues."
    return covered
      ? { ...base, outcome: 'FREED', won: 0, returned: 0, remains: a, net: 0 }
      : { ...base, outcome: 'CONFISCATED', won: 0, returned: 0, remains: 0, net: -a };
  }

  if (covered) {
    const won = winnings(a, spec.pays, 1);
    return { ...base, outcome: 'WIN', won, returned: 0, remains: a, net: won };
  }

  if (isZero(pocket) && isEvenMoney(spec.kind)) {
    switch (greenTreatment(rules.zeroRule, choice)) {
      case 'HALF': {
        const half = winnings(a, 1, 2);
        return { ...base, outcome: 'HALF', won: 0, returned: half, remains: 0, net: half - a };
      }
      case 'PRISON':
        return { ...base, outcome: 'PRISON', won: 0, returned: 0, remains: a, net: 0 };
      case 'LOSE':
        break;
    }
  }

  return { ...base, outcome: 'LOSE', won: 0, returned: 0, remains: 0, net: -a };
}

/* ------------------------------------------------------------------ *
 * The dealer's order
 * ------------------------------------------------------------------ */

/** Which pass of the dealer's hand a settled stake belongs to. */
export type DealerStep = 'SWEEP_OUTSIDE' | 'SWEEP_INSIDE' | 'PAY_OUTSIDE' | 'PAY_INSIDE';

/**
 * A stake's pass. Everything that takes chips off the layout — a loss, a
 * half taken, a stake marked for prison, a prisoner lost — goes with the
 * sweep; a win, and a prisoner freed, with the payouts.
 */
export function dealerStep(outcome: StakeOutcome, inside: boolean): DealerStep {
  const pays = outcome === 'WIN' || outcome === 'FREED';
  if (pays) return inside ? 'PAY_INSIDE' : 'PAY_OUTSIDE';
  return inside ? 'SWEEP_INSIDE' : 'SWEEP_OUTSIDE';
}

const STEP_RANK: Readonly<Record<DealerStep, number>> = { SWEEP_OUTSIDE: 0, SWEEP_INSIDE: 1, PAY_OUTSIDE: 2, PAY_INSIDE: 3 };

/**
 * The outside boxes from the far end of the layout toward the wheel: the
 * columns' "2 to 1" boxes, the dozens from the 3rd, then the even-money row
 * from 19-36 back to 1-18. Dealers clear and pay the outside in this
 * direction.
 */
const OUTSIDE_ORDER: readonly string[] = [
  'column:3',
  'column:2',
  'column:1',
  'dozen:3',
  'dozen:2',
  'dozen:1',
  'high',
  'odd',
  'black',
  'green',
  'red',
  'even',
  'low',
];

/** The furthest street an inside bet reaches from the wheel: 0 (1-2-3) to 11; the greens are −1. */
function streetOf(spec: BetSpec): number {
  let street = -1;
  for (const p of spec.pockets) if (!isZero(p)) street = Math.max(street, Math.floor((p - 1) / 3));
  return street;
}

/** Sorts a stake whose seat has gone — a damaged session — after every real seat. */
const SEAT_ORDER_UNKNOWN = 99;

interface Worked {
  s: StakeSettlement;
  spec: BetSpec | undefined;
  expectedLoss: number;
  seatOrder: number;
  index: number;
}

/**
 * Losers outside (far to near), losers inside (from the foot of the layout
 * toward the wheel), winners outside (far to near), winners inside — lower
 * odds first and the straight-ups last. Seats in order within one spot, and
 * the layout's own order as the last word, so the sequence is total.
 */
function orderKey(w: Worked): number[] {
  const inside = w.spec?.inside ?? false;
  const step = dealerStep(w.s.outcome, inside);
  const position = !w.spec ? OUTSIDE_ORDER.length : inside ? 11 - streetOf(w.spec) : OUTSIDE_ORDER.indexOf(w.spec.id);
  const straight = w.spec?.kind === 'STRAIGHT' ? 1 : 0;
  const pays = step === 'PAY_INSIDE' ? (w.spec?.pays ?? 0) : 0;
  return [STEP_RANK[step], step === 'PAY_INSIDE' ? straight : 0, pays, position, w.seatOrder, w.index];
}

function byKey(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/* ------------------------------------------------------------------ *
 * The table
 * ------------------------------------------------------------------ */

/**
 * What stays on the layout once the ball has settled everything.
 *
 * Winners stay up, freed prisoners come back onto the layout as ordinary
 * stakes, and prison stakes stay under their markers. A freed stake lands on
 * a bet the seat may already hold — a player who was in prison on red and bet
 * red again — and joins it, as the chips would. Should the two together come
 * to more than the bet's maximum, or to something other than whole wheel
 * chips after the chip changed, the excess goes back to the bankroll rather
 * than leaving a stake the next spin would refuse: taken from the freed
 * stake first, since that is the chip that moved.
 */
function restake(worked: Worked[], rules: TableRules): Stake[] {
  const key = (w: Worked) => `${w.s.seat}|${w.s.bet}`;
  const totals = new Map<string, number>();
  for (const w of worked) {
    if (w.s.remains > 0 && w.s.outcome !== 'PRISON') totals.set(key(w), (totals.get(key(w)) ?? 0) + w.s.remains);
  }

  for (const [k, total] of totals) {
    const group = worked.filter((w) => key(w) === k && w.s.remains > 0 && w.s.outcome !== 'PRISON');
    const spec = group[0].spec;
    const cap = spec ? maxStakeFor(rules.limits, spec.kind) : total;
    const allowed = Math.floor(Math.min(total, cap) / rules.limits.minChip) * rules.limits.minChip;
    let excess = total - allowed;
    for (const w of [...group].sort((x, y) => (x.s.outcome === 'FREED' ? 0 : 1) - (y.s.outcome === 'FREED' ? 0 : 1))) {
      if (excess === 0) break;
      const take = Math.min(excess, w.s.remains);
      w.s = { ...w.s, returned: w.s.returned + take, remains: w.s.remains - take };
      excess -= take;
    }
    totals.set(k, allowed);
  }

  const stakes: Stake[] = [];
  const placed = new Set<string>();
  for (const w of worked) {
    if (w.s.remains <= 0) continue;
    if (w.s.outcome === 'PRISON') {
      stakes.push({ seat: w.s.seat, bet: w.s.bet, amount: w.s.remains, prison: true });
    } else if (!placed.has(key(w))) {
      placed.add(key(w));
      const amount = totals.get(key(w)) ?? 0;
      if (amount > 0) stakes.push({ seat: w.s.seat, bet: w.s.bet, amount });
    }
  }
  return stakes;
}

interface Tally {
  paid: number;
  wagered: number;
  net: number;
  expectedLoss: number;
}

function tally(worked: Iterable<{ s: StakeSettlement; expectedLoss: number }>): Map<SeatId, Tally> {
  const out = new Map<SeatId, Tally>();
  for (const { s, expectedLoss } of worked) {
    const t = out.get(s.seat) ?? { paid: 0, wagered: 0, net: 0, expectedLoss: 0 };
    t.paid += s.won + s.returned;
    t.wagered += s.amount;
    t.net += s.net;
    t.expectedLoss += expectedLoss;
    out.set(s.seat, t);
  }
  return out;
}

/**
 * A list with one more item on the end, the oldest dropped past `limit`. One
 * copy, not two: this runs three times a spin, and the measurement suite
 * spins millions of times.
 */
function capped<T>(list: readonly T[], item: T, limit: number): T[] {
  const next = list.length >= limit ? list.slice(list.length - limit + 1) : list.slice();
  next.push(item);
  return next;
}

/**
 * Settle the spin: the ball is at rest in `table.spin.pocket`.
 *
 * Refuses any table that is not CLOSED, or has already been settled, by
 * returning it untouched with nothing in the lists rather than by throwing:
 * the store drives this off the ball coming to rest, and an event that fires
 * twice is a scheduling accident, not a bug worth crashing a session over.
 * "No more bets" always comes first — call `closeBets` before this, in the
 * same tick when the ball's flight is skipped.
 *
 * Each seat is charged the exact expected loss of every free stake that rode
 * (`stakeExpectedLoss`), so its luck — net plus expected loss — has mean
 * zero. A free even-money stake under en prison is charged for its whole
 * life, the prison spin included (19/1369 of it); the prison stake is then
 * charged nothing when it rides, because it has already been paid for. The
 * measurement suite checks the mean.
 */
export function settle(table: TableState): SettleResult {
  const spin = table.spin;
  if (table.phase !== 'CLOSED' || table.settled || !spin) return { table, settlements: [], sequence: [], record: null };

  const rules = table.rules;
  const layout = layoutFor(rules.wheel, rules.topLine);
  const seatOrder = new Map(table.seats.map((s, i) => [s.id, i]));
  const choiceOf = new Map(table.seats.map((s) => [s.id, s.prisonChoice]));

  const worked: Worked[] = table.stakes.map((stake, index) => {
    const spec = layout.byId.get(stake.bet);
    const choice = choiceOf.get(stake.seat) ?? 'PRISON';
    const s = settleStake(stake, spec, spin.pocket, rules, choice);
    const expectedLoss = stake.prison || !spec ? 0 : value(stakeExpectedLoss(spec, stake.amount, rules, choice));
    return { s, spec, expectedLoss, seatOrder: seatOrder.get(stake.seat) ?? SEAT_ORDER_UNKNOWN, index };
  });

  const stakes = restake(worked, rules);
  const sorted = worked.map((w) => ({ w, key: orderKey(w) })).sort((x, y) => byKey(x.key, y.key));
  const sequence = sorted.map(({ w }) => w.s);
  const totals = tally(worked);

  const seats = table.seats.map((seat): Seat => {
    const t = totals.get(seat.id);
    if (!t) return seat;
    const s = seat.stats;
    const wagered = s.wagered + t.wagered;
    const returned = s.returned + t.wagered + t.net;
    const stats: SeatStats = {
      spins: s.spins + 1,
      wagered,
      returned,
      expectedLoss: s.expectedLoss + t.expectedLoss,
      biggestWin: t.net > 0 ? Math.max(s.biggestWin, t.net) : s.biggestWin,
      winningSpins: s.winningSpins + (t.net > 0 ? 1 : 0),
      netHistory: capped(s.netHistory, returned - wagered, NET_HISTORY_LIMIT),
    };
    return { ...seat, bankroll: seat.bankroll + t.paid, stats };
  });

  const settlements: Settlement[] = [];
  for (const seat of table.seats) {
    const own = sequence.filter((s) => s.seat === seat.id);
    if (own.length > 0) settlements.push({ seat: seat.id, stakes: own, net: own.reduce((n, s) => n + s.net, 0) });
  }

  const record: SpinRecord = {
    n: spin.n,
    pocket: spin.pocket,
    seats: table.seats.flatMap((seat) => {
      const t = totals.get(seat.id);
      return t ? [{ seat: seat.id, wagered: t.wagered, net: t.net, expectedLoss: t.expectedLoss }] : [];
    }),
  };

  const counts = [...table.counts];
  counts[spin.pocket] = (counts[spin.pocket] ?? 0) + 1;

  return {
    table: {
      ...table,
      seats,
      stakes,
      phase: 'SETTLED',
      settled: true,
      dolly: spin.pocket,
      history: capped(table.history, spin.pocket, HISTORY_LIMIT),
      counts,
      spins: table.spins + 1,
      records: capped(table.records, record, RECORDS_LIMIT),
    },
    settlements,
    sequence,
    record,
  };
}

/* ------------------------------------------------------------------ *
 * The last spin of a session
 * ------------------------------------------------------------------ */

/**
 * Settle stakes held en prison at half, off the wheel.
 *
 * The French regulation's rule for the last spin of a session: "le joueur est
 * tenu d'accepter le remboursement de la moitié … de sa mise initiale". The
 * table ends a session for a stake when its seat stands up or the rules
 * change underneath it (a different layout, or a zero rule without a prison),
 * and this is the only other place money is paid.
 *
 * The seat's books take it as a settlement of the prison stake: the stake
 * counts as wagered, half of it (floored to the cent) comes back, and the
 * expected loss is corrected from what the prison spin would have cost to
 * what this cost — so the seat's luck keeps its mean of zero whichever way the
 * prison ends. `seats` limits it to those seats; null settles every one.
 */
export function releasePrison(table: TableState, seats: readonly SeatId[] | null): { table: TableState; released: number } {
  const rules = table.rules;
  const layout = layoutFor(rules.wheel, rules.topLine);
  const freed: Array<{ s: StakeSettlement; expectedLoss: number }> = [];
  const stakes = table.stakes.filter((stake) => {
    if (!stake.prison || (seats && !seats.includes(stake.seat))) return true;
    const half = winnings(stake.amount, 1, 2);
    const spec = layout.byId.get(stake.bet);
    const owed = spec ? prisonStakeExpectedLoss(spec, stake.amount, rules.wheel) : { num: 0, den: 1 };
    const expectedLoss = value(subRatio({ num: stake.amount - half, den: 1 }, owed));
    freed.push({
      s: { seat: stake.seat, bet: stake.bet, amount: stake.amount, outcome: 'HALF', won: 0, returned: half, remains: 0, net: half - stake.amount },
      expectedLoss,
    });
    return false;
  });
  if (freed.length === 0) return { table, released: 0 };

  const totals = tally(freed);
  return {
    table: {
      ...table,
      stakes,
      seats: table.seats.map((seat) => {
        const t = totals.get(seat.id);
        if (!t) return seat;
        const s = seat.stats;
        return {
          ...seat,
          bankroll: seat.bankroll + t.paid,
          stats: { ...s, wagered: s.wagered + t.wagered, returned: s.returned + t.wagered + t.net, expectedLoss: s.expectedLoss + t.expectedLoss },
        };
      }),
    },
    released: freed.length,
  };
}
