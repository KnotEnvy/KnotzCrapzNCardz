'use client';

/**
 * Client-side free-play floor for static deployments (e.g. GitHub Pages).
 *
 * Implements the exact same async surface as the HTTP floor API, backed by
 * `localStorage` (`knotz-casino-local-v1`) with an in-memory fallback when
 * storage is unavailable. All balances and deltas are integer cents — zero real
 * money and zero server calls.
 */

import {
  FloorError,
  type CashOutResult,
  type GameManifest,
  type Identity,
  type Leaderboard,
  type LedgerEntry,
  type Limits,
  type Me,
  type Player,
  type Seating,
  type SyncResult,
  type TableSession,
  type TickerEntry,
  type Wallet,
} from './floorTypes';

export const LOCAL_STORAGE_KEY = 'knotz-casino-local-v1';
export const LOCAL_SIGNUP_STAKE = 500_000;
export const LOCAL_COMP_AMOUNT = 100_000;
export const LOCAL_COMP_COOLDOWN_MS = 28_800_000;

const MAX_TICKER = 30;
const MAX_LEDGER = 500;
const MAX_CLOSED_SESSIONS = 100;
const HANDLE_RE = /^[A-Za-z0-9_-]{3,20}$/;

const dollars = (n: number): number => n * 100;

export const LOCAL_CATALOG: GameManifest[] = [
  {
    slug: 'craps',
    title: 'Knotz Craps',
    tagline: 'Real dice, real physics, true odds behind the line',
    kind: 'table',
    path: '/games/craps/',
    accent: '#f0b429',
    accentAlt: '#10b981',
    minBet: dollars(5),
    maxBet: dollars(5_000),
    defaultBuyIn: dollars(1_000),
    denominations: [
      dollars(1),
      dollars(5),
      dollars(25),
      dollars(100),
      dollars(500),
      dollars(1_000),
    ],
    edgeLabel: '1.41% on the pass line · 0% on the odds',
    highlights: [
      'Rigid-body dice that land on the number the RNG called',
      'The full layout: line, come, place, buy, lay, hardways, props',
      'Up to 100× odds, and a dealer who takes inside, outside and across',
      'A strategy workshop that runs a rule set against a million rolls',
    ],
    live: true,
  },
  {
    slug: 'blackjack',
    title: 'Knotz Blackjack 21',
    tagline: 'Three seats, six side bets, and a shoe that counts itself',
    kind: 'table',
    path: '/games/blackjack/',
    accent: '#e8c05a',
    accentAlt: '#0d6153',
    minBet: dollars(5),
    maxBet: dollars(2_500),
    defaultBuyIn: dollars(1_000),
    denominations: [
      dollars(1),
      dollars(5),
      dollars(25),
      dollars(100),
      dollars(500),
      dollars(1_000),
    ],
    edgeLabel: '0.41% on Vegas Strip rules, played correctly',
    highlights: [
      'Every rule set: S17/H17, DAS, surrender, peek, 3:2 or 6:5',
      'Pairs, 21+3, Lucky Ladies, Royal Match, Super Sevens, Bust It',
      'A trainer that grades every decision against basic strategy',
      'A true-count meter that follows the shoe as it is dealt',
    ],
    live: true,
  },
  {
    slug: 'three-card-poker',
    title: 'Knotz Three Card Poker',
    tagline: 'Ante and Play, Pair Plus, and a fold that knows what it cost',
    kind: 'table',
    path: '/games/three-card-poker/',
    accent: '#cf6ac9',
    accentAlt: '#63aee0',
    minBet: dollars(5),
    maxBet: dollars(1_000),
    defaultBuyIn: dollars(750),
    denominations: [
      dollars(1),
      dollars(5),
      dollars(25),
      dollars(100),
      dollars(500),
    ],
    edgeLabel: '3.37% per Ante at 5-4-1 · 2.01% element of risk',
    highlights: [
      'Ante and Play with the Ante Bonus, priced exactly',
      'Pair Plus and the 6 Card Bonus, every paytable enumerated',
      'Q-6-4 or better, and the trainer that shows what a fold gives up',
      'Dealer qualification on Queen high, as it is dealt everywhere',
    ],
    live: true,
  },
  {
    slug: 'roulette',
    title: 'Knotz Roulette',
    tagline: 'Double, single and triple zero wheels, la partage, and a ball that really rolls',
    kind: 'table',
    path: '/games/roulette/',
    accent: '#10b981',
    accentAlt: '#e11d48',
    minBet: dollars(5),
    maxBet: dollars(2_500),
    defaultBuyIn: dollars(1_000),
    denominations: [
      dollars(1),
      dollars(5),
      dollars(25),
      dollars(100),
      dollars(500),
    ],
    edgeLabel: '5.26% on double zero · 2.70% single zero · 1.35% la partage',
    highlights: [
      'Double, single and triple zero wheels on six real Strip and European rule sets',
      'A physics-driven 3D ball that lands in the pocket the RNG drew',
      'Every inside, outside and racetrack call bet, including finales en plein',
      'La partage, en prison and surrender, every wager priced exactly',
    ],
    live: true,
  },
  {
    slug: 'dragons-shrine',
    title: "Dragon's Shrine",
    tagline: 'Five reels, four jackpots, and a dragon that takes over the screen',
    kind: 'slots',
    path: '/games/dragons-shrine/',
    accent: '#f97316',
    accentAlt: '#a855f7',
    minBet: 20,
    maxBet: dollars(100),
    defaultBuyIn: dollars(2_000),
    denominations: [20, 100, dollars(1), dollars(5), dollars(25), dollars(100)],
    edgeLabel: '96.56% RTP, measured over a hundred million spins',
    highlights: [
      '5×4 reels, 50 lines, and a hand-drawn shrine behind them',
      'Free spins with a rising multiplier and a full-reel dragon',
      'Hold and win: lock the orbs, win one of four jackpots',
      'Buy the feature, or gamble the win on the colour of a card',
    ],
    live: true,
  },
];

interface LocalStore {
  version: 1;
  token: string;
  player: Player;
  wallet: Wallet;
  sessions: TableSession[];
  ledger: LedgerEntry[];
  nextLedgerId: number;
  ticker: TickerEntry[];
  lastCompAt: number | null;
}

const TICKER_KINDS: ReadonlySet<TickerEntry['kind']> = new Set([
  'jackpot',
  'big-win',
  'feature',
  'milestone',
  'bust',
]);

let memoryRaw: string | null = null;

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function readRaw(): string | null {
  const storage = getStorage();
  if (storage) {
    try {
      return storage.getItem(LOCAL_STORAGE_KEY);
    } catch {
      return memoryRaw;
    }
  }
  return memoryRaw;
}

function writeRaw(raw: string): void {
  memoryRaw = raw;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(LOCAL_STORAGE_KEY, raw);
    } catch {
      /* quota or private mode — in-memory fallback already updated */
    }
  }
}

function makeId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function defaultHandle(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `Guest-${digits}`;
}

function cleanHandle(raw: string): string {
  const trimmed = raw.trim();
  if (!HANDLE_RE.test(trimmed)) {
    throw new FloorError({
      code: 'bad_request',
      status: 400,
      message: 'Handle must be 3 to 20 characters using letters, digits, _ or -.',
    });
  }
  return trimmed;
}

function assertNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value) || value < 0) {
    throw new FloorError({
      code: 'bad_request',
      status: 400,
      message: `${field} must be a non-negative integer number of cents.`,
    });
  }
  return value;
}

function assertPositiveInt(value: unknown, field: string): number {
  const n = assertNonNegativeInt(value, field);
  if (n <= 0) {
    throw new FloorError({
      code: 'bad_request',
      status: 400,
      message: `${field} must be greater than zero.`,
    });
  }
  return n;
}

function createFreshStore(handle?: string, now = Date.now()): LocalStore {
  const safeHandle = handle && HANDLE_RE.test(handle.trim()) ? handle.trim() : defaultHandle();
  return {
    version: 1,
    token: `local-${makeId()}`,
    player: {
      id: `local-${makeId()}`,
      handle: safeHandle,
      tier: 'guest',
    },
    wallet: {
      balance: LOCAL_SIGNUP_STAKE,
      chips: 0,
      lifetimeIn: LOCAL_SIGNUP_STAKE,
      lifetimeWagered: 0,
      lifetimeWon: 0,
    },
    sessions: [],
    ledger: [
      {
        id: 1,
        amount: LOCAL_SIGNUP_STAKE,
        balanceAfter: LOCAL_SIGNUP_STAKE,
        kind: 'SIGNUP',
        game: null,
        memo: 'Opening free-play stake',
        at: now,
      },
    ],
    nextLedgerId: 2,
    ticker: [],
    lastCompAt: null,
  };
}

function isValidStore(value: unknown): value is LocalStore {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<LocalStore>;
  return (
    s.version === 1 &&
    typeof s.token === 'string' &&
    !!s.player &&
    typeof s.player.id === 'string' &&
    typeof s.player.handle === 'string' &&
    !!s.wallet &&
    typeof s.wallet.balance === 'number' &&
    Number.isInteger(s.wallet.balance) &&
    s.wallet.balance >= 0 &&
    Array.isArray(s.sessions) &&
    Array.isArray(s.ledger) &&
    Array.isArray(s.ticker)
  );
}

function loadStore(): LocalStore {
  const raw = readRaw();
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isValidStore(parsed)) {
        recomputeChips(parsed);
        return parsed;
      }
    } catch {
      /* corrupt entry — start clean */
    }
  }
  const fresh = createFreshStore();
  saveStore(fresh);
  return fresh;
}

function saveStore(store: LocalStore): void {
  recomputeChips(store);
  writeRaw(JSON.stringify(store));
}

function openSessions(store: LocalStore): TableSession[] {
  return store.sessions.filter((s) => s.closedAt === null);
}

function recomputeChips(store: LocalStore): void {
  let sum = 0;
  for (const s of store.sessions) {
    if (s.closedAt === null) sum += s.chips;
  }
  store.wallet.chips = sum;
}

function appendLedger(
  store: LocalStore,
  entry: Omit<LedgerEntry, 'id' | 'balanceAfter' | 'at'>,
  now = Date.now(),
): void {
  store.ledger.push({
    id: store.nextLedgerId++,
    amount: entry.amount,
    balanceAfter: store.wallet.balance,
    kind: entry.kind,
    game: entry.game,
    memo: entry.memo,
    at: now,
  });
  if (store.ledger.length > MAX_LEDGER) {
    store.ledger = store.ledger.slice(-MAX_LEDGER);
  }
}

function trimClosedSessions(store: LocalStore): void {
  const open = store.sessions.filter((s) => s.closedAt === null);
  const closed = store.sessions.filter((s) => s.closedAt !== null);
  if (closed.length <= MAX_CLOSED_SESSIONS) return;

  // Keep the newest closed sessions plus highest net sessions so personal bests
  // stay on the leaderboard after long runs.
  const byBest = [...closed].sort((a, b) => b.net - a.net || (b.closedAt ?? 0) - (a.closedAt ?? 0));
  const byRecent = [...closed].sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
  const keep = new Set<string>();
  for (const s of byBest.slice(0, MAX_CLOSED_SESSIONS / 2)) keep.add(s.id);
  for (const s of byRecent) {
    if (keep.size >= MAX_CLOSED_SESSIONS) break;
    keep.add(s.id);
  }
  store.sessions = [...open, ...closed.filter((s) => keep.has(s.id))];
}

function cloneWallet(wallet: Wallet): Wallet {
  return { ...wallet };
}

function cloneSession(session: TableSession): TableSession {
  return { ...session };
}

function clonePlayer(player: Player): Player {
  return { ...player };
}

function gameLimits(game: GameManifest): Limits {
  return {
    minBet: game.minBet,
    maxBet: game.maxBet,
    denominations: [...game.denominations],
  };
}

function compReadyAt(store: LocalStore, now = Date.now()): number | null {
  const total = store.wallet.balance + store.wallet.chips;
  if (total === 0) return null;
  if (store.lastCompAt === null) return null;
  const ready = store.lastCompAt + LOCAL_COMP_COOLDOWN_MS;
  return now >= ready ? null : ready;
}

function requireToken(store: LocalStore, token: string): void {
  if (!token || token !== store.token) {
    throw new FloorError({
      code: 'unauthorized',
      status: 401,
      message: 'Local session expired.',
    });
  }
}

function findGame(slug: string): GameManifest {
  const game = LOCAL_CATALOG.find((g) => g.slug === slug);
  if (!game || !game.live) {
    throw new FloorError({
      code: 'not_found',
      status: 404,
      message: 'The floor has no open game by that name.',
    });
  }
  return game;
}

function findSession(store: LocalStore, sessionId: string): TableSession {
  const session = store.sessions.find((s) => s.id === sessionId);
  if (!session) {
    throw new FloorError({
      code: 'not_found',
      status: 404,
      message: 'That table session was not found.',
    });
  }
  return session;
}

function buildIdentity(store: LocalStore): Identity {
  return {
    token: store.token,
    player: clonePlayer(store.player),
    wallet: cloneWallet(store.wallet),
  };
}

function buildMe(store: LocalStore, now = Date.now()): Me {
  recomputeChips(store);
  const open = openSessions(store).map(cloneSession);
  return {
    player: clonePlayer(store.player),
    wallet: cloneWallet(store.wallet),
    total: store.wallet.balance + store.wallet.chips,
    openTables: open,
    compReadyAt: compReadyAt(store, now),
    compAmount: LOCAL_COMP_AMOUNT,
  };
}

/* ------------------------------------------------------------------ *
 * Local profile helpers (exposed to AccountDialog via floor store)
 * ------------------------------------------------------------------ */

export function renameLocalPlayer(handle: string): Identity {
  const store = loadStore();
  store.player.handle = cleanHandle(handle);
  saveStore(store);
  return buildIdentity(store);
}

export function resetLocalWallet(): Identity {
  const existingHandle = readRaw() ? loadStore().player.handle : undefined;
  const fresh = createFreshStore(existingHandle);
  saveStore(fresh);
  return buildIdentity(fresh);
}

/* ------------------------------------------------------------------ *
 * Public interface mirroring `httpFloor` in `src/lib/api.ts`
 * ------------------------------------------------------------------ */

export const localFloor = {
  /* --- who you are --- */

  signUpAsGuest: async (handle?: string): Promise<Identity> => {
    const raw = readRaw();
    if (raw) {
      const existing = loadStore();
      return buildIdentity(existing);
    }
    const fresh = createFreshStore(handle);
    saveStore(fresh);
    return buildIdentity(fresh);
  },

  register: async (handle: string): Promise<Identity> => {
    return renameLocalPlayer(handle);
  },

  login: async (): Promise<Identity> => {
    return buildIdentity(loadStore());
  },

  claim: async (token: string, handle: string): Promise<Identity> => {
    const store = loadStore();
    requireToken(store, token);
    store.player.handle = cleanHandle(handle);
    saveStore(store);
    return buildIdentity(store);
  },

  logout: async (): Promise<{ ok: boolean }> => {
    return { ok: true };
  },

  me: async (token: string): Promise<Me> => {
    const store = loadStore();
    requireToken(store, token);
    return buildMe(store);
  },

  comp: async (
    token: string,
  ): Promise<{ granted: number; wallet: Wallet; nextAt: number | null }> => {
    const store = loadStore();
    requireToken(store, token);
    const now = Date.now();
    const readyAt = compReadyAt(store, now);
    if (readyAt !== null) {
      throw new FloorError({
        code: 'too_soon',
        status: 429,
        message: 'The next comp is still on the clock.',
      });
    }

    store.wallet.balance += LOCAL_COMP_AMOUNT;
    store.wallet.lifetimeIn += LOCAL_COMP_AMOUNT;
    store.lastCompAt = now;
    appendLedger(
      store,
      {
        amount: LOCAL_COMP_AMOUNT,
        kind: 'COMP',
        game: null,
        memo: 'Free-play comp',
      },
      now,
    );
    saveStore(store);

    return {
      granted: LOCAL_COMP_AMOUNT,
      wallet: cloneWallet(store.wallet),
      nextAt: now + LOCAL_COMP_COOLDOWN_MS,
    };
  },

  ledger: async (token: string, limit = 40): Promise<{ entries: LedgerEntry[] }> => {
    const store = loadStore();
    requireToken(store, token);
    const safeLimit = Math.max(0, Math.min(MAX_LEDGER, Math.floor(limit)));
    return {
      entries: [...store.ledger].reverse().slice(0, safeLimit).map((e) => ({ ...e })),
    };
  },

  /* --- the floor --- */

  games: async (): Promise<{ games: GameManifest[] }> => {
    return {
      games: LOCAL_CATALOG.map((g) => ({
        ...g,
        denominations: [...g.denominations],
        highlights: [...g.highlights],
      })),
    };
  },

  ticker: async (limit = 24): Promise<{ entries: TickerEntry[] }> => {
    const store = loadStore();
    const safeLimit = Math.max(0, Math.min(MAX_TICKER, Math.floor(limit)));
    return {
      entries: store.ticker.slice(0, safeLimit).map((e) => ({ ...e })),
    };
  },

  leaderboard: async (): Promise<Leaderboard> => {
    const store = loadStore();
    recomputeChips(store);
    const total = store.wallet.balance + store.wallet.chips;
    const bestSessions = store.sessions
      .filter((s) => s.closedAt !== null && s.rounds > 0)
      .sort((a, b) => b.net - a.net || (b.closedAt ?? 0) - (a.closedAt ?? 0))
      .slice(0, 12)
      .map((s) => ({
        handle: store.player.handle,
        game: s.game,
        net: s.net,
        rounds: s.rounds,
        at: s.closedAt ?? s.updatedAt,
      }));

    return {
      bankrolls: [
        {
          handle: store.player.handle,
          tier: store.player.tier,
          total,
        },
      ],
      sessions: bestSessions,
    };
  },

  /* --- tables --- */

  sit: async (token: string, gameSlug: string, buyIn?: number): Promise<Seating> => {
    const store = loadStore();
    requireToken(store, token);
    const game = findGame(gameSlug);
    const now = Date.now();

    const existing = store.sessions.find((s) => s.game === gameSlug && s.closedAt === null);
    if (existing && existing.chips > 0) {
      recomputeChips(store);
      return {
        session: cloneSession(existing),
        token: `sess-${existing.id}`,
        wallet: cloneWallet(store.wallet),
        resumed: true,
        limits: gameLimits(game),
      };
    }

    // Close any zero-chip dangling session so open tables stay clean before a fresh buy-in.
    if (existing && existing.chips === 0) {
      existing.closedAt = now;
      existing.updatedAt = now;
      existing.net = -existing.buyIn;
      store.wallet.lifetimeWagered += existing.wagered;
      store.wallet.lifetimeWon += existing.won;
      appendLedger(
        store,
        {
          amount: 0,
          kind: 'CASH_OUT',
          game: existing.game,
          memo: existing.rounds > 0 ? `${existing.rounds} rounds (busted)` : 'Closed empty table',
        },
        now,
      );
      trimClosedSessions(store);
    }

    const amount = assertPositiveInt(buyIn ?? game.defaultBuyIn, 'Buy-in');
    if (store.wallet.balance < amount) {
      throw new FloorError({
        code: 'insufficient_funds',
        status: 400,
        message: 'Not enough in the wallet for that buy-in.',
        balance: store.wallet.balance,
        needed: amount,
      });
    }

    store.wallet.balance -= amount;
    const session: TableSession = {
      id: `tbl-${makeId()}`,
      game: game.slug,
      chips: amount,
      buyIn: amount,
      wagered: 0,
      won: 0,
      rounds: 0,
      seq: 0,
      openedAt: now,
      updatedAt: now,
      closedAt: null,
      net: 0,
    };
    store.sessions.push(session);
    recomputeChips(store);
    appendLedger(
      store,
      {
        amount: -amount,
        kind: 'BUY_IN',
        game: game.slug,
        memo: 'Table buy-in',
      },
      now,
    );
    saveStore(store);

    return {
      session: cloneSession(session),
      token: `sess-${session.id}`,
      wallet: cloneWallet(store.wallet),
      resumed: false,
      limits: gameLimits(game),
    };
  },

  history: async (token: string): Promise<{ sessions: TableSession[] }> => {
    const store = loadStore();
    requireToken(store, token);
    return {
      sessions: [...store.sessions].sort((a, b) => b.openedAt - a.openedAt).map(cloneSession),
    };
  },

  sync: async (
    token: string,
    sessionId: string,
    position: {
      seq: number;
      chips: number;
      atRisk: number;
      wagered: number;
      won: number;
      rounds: number;
    },
  ): Promise<SyncResult> => {
    const store = loadStore();
    requireToken(store, token);
    const session = findSession(store, sessionId);
    if (session.closedAt !== null) {
      throw new FloorError({
        code: 'conflict',
        status: 409,
        message: 'That table is already closed.',
      });
    }

    const seq = assertNonNegativeInt(position.seq, 'seq');
    const chips = assertNonNegativeInt(position.chips, 'chips');
    assertNonNegativeInt(position.atRisk, 'atRisk');
    const wagered = assertNonNegativeInt(position.wagered, 'wagered');
    const won = assertNonNegativeInt(position.won, 'won');
    const rounds = assertNonNegativeInt(position.rounds, 'rounds');

    if (seq <= session.seq) {
      recomputeChips(store);
      return {
        session: cloneSession(session),
        wallet: cloneWallet(store.wallet),
        applied: false,
      };
    }

    session.seq = seq;
    session.chips = chips;
    session.wagered = wagered;
    session.won = won;
    session.rounds = rounds;
    session.updatedAt = Date.now();
    session.net = session.chips - session.buyIn;
    saveStore(store);

    return {
      session: cloneSession(session),
      wallet: cloneWallet(store.wallet),
      applied: true,
    };
  },

  topUp: async (token: string, sessionId: string, amountInput: number): Promise<SyncResult> => {
    const store = loadStore();
    requireToken(store, token);
    const session = findSession(store, sessionId);
    if (session.closedAt !== null) {
      throw new FloorError({
        code: 'conflict',
        status: 409,
        message: 'That table is already closed.',
      });
    }

    const amount = assertPositiveInt(amountInput, 'Top-up amount');
    if (store.wallet.balance < amount) {
      throw new FloorError({
        code: 'insufficient_funds',
        status: 400,
        message: 'Not enough in the wallet for that top-up.',
        balance: store.wallet.balance,
        needed: amount,
      });
    }

    const now = Date.now();
    store.wallet.balance -= amount;
    session.chips += amount;
    session.buyIn += amount;
    session.updatedAt = now;
    session.net = session.chips - session.buyIn;
    recomputeChips(store);
    appendLedger(
      store,
      {
        amount: -amount,
        kind: 'TOP_UP',
        game: session.game,
        memo: 'More chips',
      },
      now,
    );
    saveStore(store);

    return {
      session: cloneSession(session),
      wallet: cloneWallet(store.wallet),
      applied: true,
    };
  },

  cashOut: async (
    token: string,
    sessionId: string,
    final?: { seq: number; chips: number },
  ): Promise<CashOutResult> => {
    const store = loadStore();
    requireToken(store, token);
    const session = findSession(store, sessionId);
    if (session.closedAt !== null) {
      throw new FloorError({
        code: 'conflict',
        status: 409,
        message: 'Already cashed out.',
      });
    }

    if (final !== undefined) {
      const seq = assertNonNegativeInt(final.seq, 'seq');
      const chips = assertNonNegativeInt(final.chips, 'chips');
      if (seq > session.seq) {
        session.seq = seq;
        session.chips = chips;
      }
    }

    const now = Date.now();
    const paid = session.chips;
    store.wallet.balance += paid;
    store.wallet.lifetimeWagered += session.wagered;
    store.wallet.lifetimeWon += session.won;

    session.closedAt = now;
    session.updatedAt = now;
    session.chips = 0;
    session.net = paid - session.buyIn;

    recomputeChips(store);
    appendLedger(
      store,
      {
        amount: paid,
        kind: 'CASH_OUT',
        game: session.game,
        memo: session.rounds > 0 ? `${session.rounds} rounds` : 'Left table',
      },
      now,
    );
    trimClosedSessions(store);
    saveStore(store);

    return {
      session: cloneSession(session),
      wallet: cloneWallet(store.wallet),
      paid,
    };
  },

  announce: async (
    token: string,
    sessionId: string,
    event: { kind: string; label: string; amount?: number },
  ): Promise<{ ok: boolean }> => {
    const store = loadStore();
    requireToken(store, token);
    const session = store.sessions.find((s) => s.id === sessionId);
    if (!session) return { ok: false };

    const kind = TICKER_KINDS.has(event.kind as TickerEntry['kind'])
      ? (event.kind as TickerEntry['kind'])
      : 'milestone';
    const label = String(event.label ?? '').slice(0, 120);
    if (!label) return { ok: false };

    const amount =
      typeof event.amount === 'number' && Number.isFinite(event.amount) && event.amount >= 0
        ? Math.round(event.amount)
        : null;

    store.ticker.unshift({
      handle: store.player.handle,
      game: session.game,
      kind,
      label,
      amount,
      at: Date.now(),
    });
    if (store.ticker.length > MAX_TICKER) {
      store.ticker = store.ticker.slice(0, MAX_TICKER);
    }
    saveStore(store);
    return { ok: true };
  },
};
