'use client';

/**
 * The floor's API, typed.
 *
 * One module, one place that knows a URL, one error type. Everything above this
 * file deals in shapes rather than in `fetch`, which is what makes the
 * difference between "the wallet is stale" and "the network is down" a thing
 * the UI can actually say.
 *
 * When `NEXT_PUBLIC_STATIC_FLOOR=1`, every call delegates to `localFloor`
 * (`localStorage`-backed free-play mode with zero network requests). Otherwise
 * it talks to the floor's HTTP API at `NEXT_PUBLIC_FLOOR_URL` (same origin by
 * default).
 */

import {
  FloorError,
  type CashOutResult,
  type GameManifest,
  type Identity,
  type Leaderboard,
  type LedgerEntry,
  type Me,
  type Seating,
  type SyncResult,
  type TableSession,
  type TickerEntry,
  type Wallet,
} from './floorTypes';
import { localFloor } from './localFloor';

export * from './floorTypes';

export const STATIC_FLOOR = process.env.NEXT_PUBLIC_STATIC_FLOOR === '1';
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '');

const BASE = (process.env.NEXT_PUBLIC_FLOOR_URL ?? '').replace(/\/$/, '');
const API = `${BASE}/api/v1`;

/* ------------------------------------------------------------------ *
 * The call
 * ------------------------------------------------------------------ */

interface CallOptions {
  method?: 'GET' | 'POST';
  token?: string | null;
  body?: unknown;
  /** Abort the request if the floor does not answer. */
  timeoutMs?: number;
}

/**
 * Ten seconds.
 *
 * Long enough to survive a cold container and a slow phone; short enough that a
 * cash-out which is never going to land fails while the player is still looking
 * at the screen, rather than after they have given up and reloaded.
 */
const DEFAULT_TIMEOUT_MS = 10_000;

async function call<T>(path: string, options: CallOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      // The token is in a header, so there is nothing for a cookie to do and
      // nothing for a third-party site to ride on.
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch (cause) {
    clearTimeout(timer);
    const aborted = cause instanceof Error && cause.name === 'AbortError';
    throw new FloorError({
      code: aborted ? 'timeout' : 'offline',
      message: aborted
        ? 'The floor is not answering. Try that again.'
        : 'Cannot reach the floor. Check the connection.',
      status: 0,
    });
  }
  clearTimeout(timer);

  const text = await response.text();
  const parsed: unknown = text ? safeParse(text) : null;

  if (!response.ok) {
    const body = (parsed ?? {}) as Record<string, unknown>;
    throw new FloorError({
      code: typeof body.error === 'string' ? body.error : 'error',
      message:
        typeof body.message === 'string' ? body.message : `The floor said ${response.status}.`,
      status: response.status,
      balance: typeof body.balance === 'number' ? body.balance : undefined,
      needed: typeof body.needed === 'number' ? body.needed : undefined,
    });
  }

  return parsed as T;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * The endpoints
 * ------------------------------------------------------------------ */

const httpFloor = {
  /* --- who you are --- */

  signUpAsGuest: (handle?: string) =>
    call<Identity>('/auth/guest', { method: 'POST', body: { handle } }),

  register: (handle: string, password: string) =>
    call<Identity>('/auth/register', { method: 'POST', body: { handle, password } }),

  login: (handle: string, password: string) =>
    call<Identity>('/auth/login', { method: 'POST', body: { handle, password } }),

  /** Turn a guest into a member, keeping the wallet and every open table. */
  claim: (token: string, handle: string, password: string) =>
    call<Identity>('/auth/claim', { method: 'POST', token, body: { handle, password } }),

  logout: (token: string) => call<{ ok: boolean }>('/auth/logout', { method: 'POST', token }),

  me: (token: string) => call<Me>('/me', { token }),

  comp: (token: string) =>
    call<{ granted: number; wallet: Wallet; nextAt: number | null }>('/me/comp', {
      method: 'POST',
      token,
    }),

  ledger: (token: string, limit = 40) =>
    call<{ entries: LedgerEntry[] }>(`/me/ledger?limit=${limit}`, { token }),

  /* --- the floor --- */

  games: () => call<{ games: GameManifest[] }>('/games'),

  ticker: (limit = 24) => call<{ entries: TickerEntry[] }>(`/ticker?limit=${limit}`),

  leaderboard: () => call<Leaderboard>('/leaderboard'),

  /* --- tables --- */

  sit: (token: string, game: string, buyIn?: number) =>
    call<Seating>('/sessions', { method: 'POST', token, body: { game, buyIn } }),

  history: (token: string) => call<{ sessions: TableSession[] }>('/sessions', { token }),

  sync: (
    token: string,
    session: string,
    position: {
      seq: number;
      chips: number;
      atRisk: number;
      wagered: number;
      won: number;
      rounds: number;
    },
  ) => call<SyncResult>(`/sessions/${session}/sync`, { method: 'POST', token, body: position }),

  topUp: (token: string, session: string, amount: number) =>
    call<SyncResult>(`/sessions/${session}/top-up`, { method: 'POST', token, body: { amount } }),

  cashOut: (token: string, session: string, final?: { seq: number; chips: number }) =>
    call<CashOutResult>(`/sessions/${session}/cash-out`, {
      method: 'POST',
      token,
      body: final ?? {},
      // A cash-out is the request worth waiting longest for: the alternative to
      // waiting is a player who thinks their chips vanished.
      timeoutMs: 20_000,
    }),

  announce: (
    token: string,
    session: string,
    event: { kind: string; label: string; amount?: number },
  ) => call<{ ok: boolean }>(`/sessions/${session}/event`, { method: 'POST', token, body: event }),
};

export const floor: typeof httpFloor = STATIC_FLOOR ? localFloor : httpFloor;

/** Where the live feed lives, for the socket to open. */
export function feedUrl(token: string | null): string {
  const origin =
    BASE ||
    (typeof window === 'undefined' ? '' : `${window.location.protocol}//${window.location.host}`);
  const ws = origin.replace(/^http/, 'ws');
  return token ? `${ws}/api/v1/ws?token=${encodeURIComponent(token)}` : `${ws}/api/v1/ws`;
}
