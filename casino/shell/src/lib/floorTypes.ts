/**
 * Shared shapes and error type for the floor API (both HTTP and local static mode).
 *
 * Kept in its own leaf module so `localFloor.ts` and `api.ts` never form a
 * circular dependency.
 */

export interface Player {
  id: string;
  handle: string;
  tier: 'guest' | 'member' | 'vip';
}

export interface Wallet {
  /** Spendable. */
  balance: number;
  /** On open tables. Not spendable until cashed out. */
  chips: number;
  lifetimeIn: number;
  lifetimeWagered: number;
  lifetimeWon: number;
}

export interface Identity {
  token: string;
  player: Player;
  wallet: Wallet;
}

export interface TableSession {
  id: string;
  game: string;
  chips: number;
  buyIn: number;
  wagered: number;
  won: number;
  rounds: number;
  seq: number;
  openedAt: number;
  updatedAt: number;
  closedAt: number | null;
  net: number;
}

export interface Me {
  player: Player;
  wallet: Wallet;
  /** Wallet plus every chip on every open table. What the player is worth. */
  total: number;
  openTables: TableSession[];
  /** When the next comp can be claimed, or null if one is waiting. */
  compReadyAt: number | null;
  compAmount: number;
}

export interface GameManifest {
  slug: string;
  title: string;
  tagline: string;
  kind: 'table' | 'slots' | 'video-poker' | 'specialty';
  path: string;
  accent: string;
  accentAlt: string;
  minBet: number;
  maxBet: number;
  defaultBuyIn: number;
  denominations: number[];
  edgeLabel: string;
  highlights: string[];
  live: boolean;
}

export interface Limits {
  minBet: number;
  maxBet: number;
  denominations: number[];
}

export interface Seating {
  session: TableSession;
  /** Scoped to this table session. Handed to the game in the handshake. */
  token: string;
  wallet: Wallet;
  resumed: boolean;
  limits: Limits;
}

export interface SyncResult {
  session: TableSession;
  wallet: Wallet;
  applied: boolean;
}

export interface CashOutResult {
  session: TableSession;
  wallet: Wallet;
  paid: number;
}

export interface LedgerEntry {
  id: number;
  amount: number;
  balanceAfter: number;
  kind: 'SIGNUP' | 'COMP' | 'BUY_IN' | 'CASH_OUT' | 'TOP_UP' | 'ADJUST';
  game: string | null;
  memo: string;
  at: number;
}

export interface TickerEntry {
  handle: string;
  game: string;
  kind: 'jackpot' | 'big-win' | 'feature' | 'milestone' | 'bust';
  label: string;
  amount: number | null;
  at: number;
}

export interface Leaderboard {
  bankrolls: Array<{ handle: string; tier: string; total: number }>;
  sessions: Array<{ handle: string; game: string; net: number; rounds: number; at: number }>;
}

/**
 * Everything the API can refuse, as one type.
 *
 * `code` is the server's stable machine-readable string; `message` is its
 * sentence, written for a person, and the UI shows it rather than inventing its
 * own. `balance` and `needed` ride along on `insufficient_funds` so the cashier
 * can offer exactly the shortfall instead of asking the player to work it out.
 */
export class FloorError extends Error {
  readonly code: string;
  readonly status: number;
  readonly balance?: number;
  readonly needed?: number;

  constructor(init: {
    code: string;
    message: string;
    status: number;
    balance?: number;
    needed?: number;
  }) {
    super(init.message);
    this.name = 'FloorError';
    this.code = init.code;
    this.status = init.status;
    this.balance = init.balance;
    this.needed = init.needed;
  }

  get insufficient(): boolean {
    return this.code === 'insufficient_funds';
  }

  /** The token is gone or expired: the shell has to sign in again. */
  get signedOut(): boolean {
    return this.code === 'unauthorized';
  }
}
