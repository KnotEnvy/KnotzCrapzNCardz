/**
 * The vocabulary of a roulette table.
 *
 * Plain data only — no React, no clock, no randomness. Every type here is
 * serialisable, which is what lets a whole session persist to localStorage,
 * replay from a seed, and be asserted against in a test without a browser.
 *
 * One convention runs through the whole engine: **money is integer cents**.
 * See `money.ts` for why, and `fmt()` there for the only thing that turns
 * cents back into a dollar sign.
 */

/* ------------------------------------------------------------------ *
 * Pockets and wheels
 * ------------------------------------------------------------------ */

/**
 * A pocket on the wheel, and a number on the layout.
 *
 * 0 to 36 are themselves. The two extra greens get the next two integers:
 * **37 is 00** and **38 is 000**. That keeps every pocket a small integer —
 * an index into a counts array, a key in a set — while `pocketLabel` is the
 * only thing that knows how to print one.
 */
export type Pocket = number;

export const ZERO: Pocket = 0;
export const DOUBLE_ZERO: Pocket = 37;
export const TRIPLE_ZERO: Pocket = 38;

/** One slot per pocket index, 0 to 38, whatever the wheel: the length of `TableState.counts`. */
export const POCKET_SLOTS = 39;

/**
 * The three wheels a Strip casino deals on.
 *
 * - AMERICAN: 0 and 00, 38 pockets. The Vegas classic, and the default.
 * - EUROPEAN: a single 0, 37 pockets. The same wheel the French game uses;
 *   what makes a table "French" is its zero rule, not its wheel.
 * - TRIPLE: 0, 00 and 000, 39 pockets — the Venetian's "Sands Roulette" of
 *   2016, now on most of the Strip. The 000 is usually the casino's logo.
 */
export type WheelKind = 'AMERICAN' | 'EUROPEAN' | 'TRIPLE';

export const WHEEL_KINDS: readonly WheelKind[] = ['AMERICAN', 'EUROPEAN', 'TRIPLE'];

export type PocketColour = 'RED' | 'BLACK' | 'GREEN';

/* ------------------------------------------------------------------ *
 * Bets
 * ------------------------------------------------------------------ */

/**
 * Every kind of wager a layout books.
 *
 * Inside bets are placed on the numbers; outside bets in the boxes around
 * them. The distinction is not cosmetic: the table minimum applies to the
 * *sum* of a seat's inside bets but to *each* outside bet on its own, and the
 * zero rules (la partage, en prison, surrender) touch only the even-money
 * outside bets.
 */
export type BetKind =
  // Inside
  | 'STRAIGHT' // one number, 35 to 1
  | 'SPLIT' // two adjacent numbers, 17 to 1
  | 'STREET' // a row of three, 11 to 1
  | 'TRIO' // three numbers including a zero, 11 to 1
  | 'CORNER' // four numbers meeting at a point, 8 to 1
  | 'FIRST_FOUR' // 0-1-2-3 on a single-zero layout, 8 to 1
  | 'FIVE' // 0-00-1-2-3 on a double-zero layout, 6 to 1 — the worst bet on the table
  | 'TOP_LINE' // 0-00-000-1-2-3 on a Sands triple-zero layout, 5 to 1
  | 'SIX_LINE' // two adjacent streets, 5 to 1
  // Outside
  | 'COLUMN' // twelve numbers, 2 to 1
  | 'DOZEN' // twelve numbers, 2 to 1
  | 'RED'
  | 'BLACK'
  | 'ODD'
  | 'EVEN'
  | 'LOW' // 1 to 18
  | 'HIGH' // 19 to 36
  | 'GREEN'; // 0, 00 and 000 on a triple-zero layout, 11 to 1

/** The six even-money boxes: the only bets a zero rule reaches. */
export const EVEN_MONEY_KINDS: readonly BetKind[] = ['RED', 'BLACK', 'ODD', 'EVEN', 'LOW', 'HIGH'];

/**
 * A bet's identity on the layout: what the dealer would call it, as a key.
 *
 * Inside bets are `kind:pockets`, the pockets written as their labels with the
 * zeros first and the numbers ascending — `straight:17`, `split:14-17`,
 * `trio:0-00-2`, `five:0-00-1-2-3`, `six-line:13-14-15-16-17-18`. Outside bets
 * are `column:1`, `dozen:2`, `red`, `black`, `odd`, `even`, `low`, `high` and
 * `green`. See `bets.ts`, which is the only thing that builds one.
 */
export type BetId = string;

/** One wager a layout offers, with everything needed to pay it. */
export interface BetSpec {
  id: BetId;
  kind: BetKind;
  /** The pockets that win it, zeros first then ascending. */
  pockets: readonly Pocket[];
  /** "X to 1": what a winning unit is paid, on top of the unit itself. */
  pays: number;
  inside: boolean;
  /** What the dealer calls it: "Split 14-17", "2nd 12", "Red". */
  name: string;
}

/** A stake to put down: which bet, and how much, in cents. */
export interface Placement {
  bet: BetId;
  amount: number;
}

/**
 * The French announced bets, and the neighbours and finales every racetrack
 * offers. Each one is a bundle of ordinary bets — `bets.ts` expands it into
 * the placements a croupier would make — so none of them is its own kind of
 * wager and none carries an edge of its own.
 */
export type CallBet =
  | { kind: 'VOISINS' }
  | { kind: 'TIERS' }
  | { kind: 'ORPHELINS' }
  | { kind: 'JEU_ZERO' }
  /** A number and `each` of its wheel neighbours on either side, one straight each. */
  | { kind: 'NEIGHBOURS'; pocket: Pocket; each: number }
  /** A straight on every number ending in `digit`. */
  | { kind: 'FINALE'; digit: number };

/* ------------------------------------------------------------------ *
 * Rules
 * ------------------------------------------------------------------ */

/**
 * What happens to an even-money bet when a green comes up.
 *
 * - NONE: it loses, like everything else. Nevada, and most of the world.
 * - SURRENDER: half is returned. Atlantic City, double-zero wheels only.
 * - LA_PARTAGE: half is returned. The French rule, single-zero wheels only.
 * - EN_PRISON: the player chooses half back, or leaves the whole stake "in
 *   prison" for the next spin: a win there frees it without winnings, anything
 *   else loses it. Single-zero wheels only; single imprisonment.
 */
export type ZeroRule = 'NONE' | 'SURRENDER' | 'LA_PARTAGE' | 'EN_PRISON';

/**
 * The triple-zero top line, which is the one place the Strip's triple-zero
 * rule sheets disagree. The Sands layout books a six-number line
 * (0-00-000-1-2-3 at 5 to 1, 7.69%); MGM's and the Cosmopolitan's keep the
 * double-zero five-number line (0-00-1-2-3 at 6 to 1), which on 39 pockets is
 * a 10.26% bet. Only a TRIPLE table reads this.
 */
export type TopLine = 'SANDS' | 'MGM';

/** Table limits, all in cents. */
export interface TableLimits {
  /** The smallest amount a single stake may be. The value of one wheel chip. */
  minChip: number;
  /** The sum of a seat's inside bets must reach this before the ball is spun. */
  minInside: number;
  /** Each outside bet must reach this on its own. */
  minOutside: number;
  /**
   * The most a straight-up bet may carry. Other inside bets scale with the
   * numbers they cover — a split may carry twice this, a street three times —
   * which is the European progressive maximum and keeps the most any one
   * number can pay the same whichever way it is bet.
   */
  maxStraight: number;
  /** The most on any one even-money box. */
  maxEvenMoney: number;
  /** The most on any one dozen or column. */
  maxDozenColumn: number;
}

export interface TableRules {
  wheel: WheelKind;
  zeroRule: ZeroRule;
  /** Read only on a TRIPLE wheel. */
  topLine: TopLine;
  limits: TableLimits;
  /**
   * Whether bets stay open while the ball is on the track, until the dealer
   * calls "no more bets". True is how every live table deals; false closes the
   * layout the moment the ball is released.
   */
  lateBets: boolean;
}

/* ------------------------------------------------------------------ *
 * Seats
 * ------------------------------------------------------------------ */

export type SeatId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export const SEAT_IDS: readonly SeatId[] = ['S1', 'S2', 'S3', 'S4', 'S5'];

/** How a seat answers the en prison question when a zero catches its even-money bets. */
export type PrisonChoice = 'HALF' | 'PRISON';

export interface SeatStats {
  spins: number;
  /** Cents put at risk, summed over every stake at every spin. */
  wagered: number;
  /** Cents the seat's stakes came back as, stake included. */
  returned: number;
  /**
   * What the house edge was owed on those stakes: Σ stake × edge, in cents
   * (fractional). The session's luck is `net + expectedLoss`.
   */
  expectedLoss: number;
  biggestWin: number;
  /** Spins on which the seat netted more than it staked in total. */
  winningSpins: number;
  /**
   * Net over the session, the chart's y-axis, one entry per spin the seat
   * played — the most recent `NET_HISTORY_LIMIT` (resolve.ts) of them.
   */
  netHistory: number[];
}

export interface Seat {
  id: SeatId;
  name: string;
  occupied: boolean;
  /** Chips in front of the player: cents not on the layout. */
  bankroll: number;
  /** Everything ever bought in, so net = bankroll + on the layout − boughtIn. */
  boughtIn: number;
  /** Index into the wheel-chip palette. No two seated players share one. */
  colour: number;
  prisonChoice: PrisonChoice;
  stats: SeatStats;
}

/* ------------------------------------------------------------------ *
 * The layout and a spin
 * ------------------------------------------------------------------ */

/**
 * Chips on the layout.
 *
 * A stake leaves the seat's bankroll the moment it goes down, exactly as chips
 * leave a player's stack. A seat has at most one free stake per bet; a stake
 * held en prison is a separate entry, locked until the next spin decides it.
 */
export interface Stake {
  seat: SeatId;
  bet: BetId;
  amount: number;
  /** Held en prison from the previous spin: locked, and paid nothing if freed. */
  prison?: boolean;
}

/**
 * The table's phases.
 *
 * - BETTING: the layout is open and no ball is in the wheel.
 * - SPINNING: the ball is on the track. The pocket has already been drawn but
 *   nothing may show it; bets stay open if the rules allow late betting.
 * - CLOSED: "no more bets". The layout is locked until the ball rests.
 * - SETTLED: the dolly is down and every stake has been decided. Winning
 *   stakes are still on the layout — they stay up — and the next round opens
 *   when the dolly is lifted.
 */
export type Phase = 'BETTING' | 'SPINNING' | 'CLOSED' | 'SETTLED';

export interface Spin {
  /** 1 for the session's first spin. */
  n: number;
  /** The pocket the RNG drew at the release. Hidden until the ball rests. */
  pocket: Pocket;
  /**
   * A seed for the ball's physics, drawn from the same RNG straight after the
   * pocket, so the session's generator advances by exactly two draws a spin
   * however many times the ball bounces.
   */
  physicsSeed: number;
}

/** What one stake came to. */
export type StakeOutcome =
  | 'WIN' // paid at the bet's odds; the stake stays up
  | 'LOSE' // taken by the dealer
  | 'HALF' // a green under la partage or surrender: half back, half lost
  | 'PRISON' // a green under en prison: the whole stake held for the next spin
  | 'FREED' // an imprisoned stake whose bet won: released without winnings
  | 'CONFISCATED'; // an imprisoned stake whose bet did not win

export interface StakeSettlement {
  seat: SeatId;
  bet: BetId;
  /** The stake as it stood when the ball rested. */
  amount: number;
  outcome: StakeOutcome;
  /** Winnings paid to the seat's bankroll. */
  won: number;
  /** Stake handed back to the bankroll: half under la partage, all of it on a stake taken down. */
  returned: number;
  /** What stays on the layout for the next spin. */
  remains: number;
  /** The seat's change in wealth from this stake: won − (amount − returned − remains). */
  net: number;
}

export interface Settlement {
  seat: SeatId;
  stakes: StakeSettlement[];
  /** Sum of the stakes' nets. */
  net: number;
}

export interface SpinRecord {
  n: number;
  pocket: Pocket;
  /** Per seat that had money down: what it staked and what it came to. */
  seats: Array<{ seat: SeatId; wagered: number; net: number; expectedLoss: number }>;
}

export interface TableState {
  rules: TableRules;
  seats: Seat[];
  phase: Phase;
  stakes: Stake[];
  /** The spin in flight or just settled; null while betting. */
  spin: Spin | null;
  /** Guards settlement against firing twice for one spin. */
  settled: boolean;
  /**
   * Where the dolly sits: the pocket just settled, from `settle` until
   * `nextRound` lifts it and opens the layout. Null at every other moment.
   */
  dolly: Pocket | null;
  /** Every pocket the session has produced, oldest first, capped. */
  history: Pocket[];
  /** How often each pocket has come up this session, indexed by Pocket. */
  counts: number[];
  spins: number;
  /** Recent spins, newest last, capped — for the charts. */
  records: SpinRecord[];
}
