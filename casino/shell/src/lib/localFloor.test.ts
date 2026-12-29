import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorError } from './floorTypes';
import {
  LOCAL_COMP_AMOUNT,
  LOCAL_COMP_COOLDOWN_MS,
  LOCAL_SIGNUP_STAKE,
  LOCAL_STORAGE_KEY,
  localFloor,
  renameLocalPlayer,
  resetLocalWallet,
} from './localFloor';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

async function expectFloorError(
  promise: Promise<unknown>,
  code: string,
  status: number,
): Promise<FloorError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(FloorError);
    const floorErr = err as FloorError;
    expect(floorErr.code).toBe(code);
    expect(floorErr.status).toBe(status);
    return floorErr;
  }
  throw new Error(`Expected FloorError(${code}, ${status}) but resolved`);
}

describe('localFloor', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('exposes the 5-game catalog including Roulette', async () => {
    const { games } = await localFloor.games();
    expect(games.map((g) => g.slug)).toEqual([
      'craps',
      'blackjack',
      'three-card-poker',
      'roulette',
      'dragons-shrine',
    ]);

    const roulette = games.find((g) => g.slug === 'roulette')!;
    expect(roulette).toMatchObject({
      slug: 'roulette',
      title: 'Knotz Roulette',
      kind: 'table',
      path: '/games/roulette/',
      accent: '#10b981',
      accentAlt: '#e11d48',
      minBet: 500,
      maxBet: 250_000,
      defaultBuyIn: 100_000,
      denominations: [100, 500, 2500, 10000, 50000],
      edgeLabel: '5.26% on double zero · 2.70% single zero · 1.35% la partage',
      live: true,
    });
    expect(roulette.highlights).toHaveLength(4);
    expect(games.every((g) => g.live && g.path === `/games/${g.slug}/`)).toBe(true);
  });

  it('creates an opening $5,000 stake with a SIGNUP ledger row and preserves it on reload', async () => {
    const first = await localFloor.signUpAsGuest('AcePlayer');
    expect(first.player.handle).toBe('AcePlayer');
    expect(first.wallet.balance).toBe(LOCAL_SIGNUP_STAKE);
    expect(first.wallet.chips).toBe(0);
    expect(first.wallet.lifetimeIn).toBe(LOCAL_SIGNUP_STAKE);

    const second = await localFloor.signUpAsGuest('DifferentName');
    expect(second.token).toBe(first.token);
    expect(second.player.handle).toBe('AcePlayer');

    const me = await localFloor.me(first.token);
    expect(me.total).toBe(500_000);
    expect(me.openTables).toEqual([]);
    expect(me.compAmount).toBe(LOCAL_COMP_AMOUNT);
    expect(me.compReadyAt).toBeNull();

    const { entries } = await localFloor.ledger(first.token);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'SIGNUP',
      amount: 500_000,
      balanceAfter: 500_000,
      game: null,
    });

    expect(storage.getItem(LOCAL_STORAGE_KEY)).toBeTruthy();
  });

  it('handles buy-in, resume without double-debit, and insufficient_funds', async () => {
    const { token } = await localFloor.signUpAsGuest();

    const short = await expectFloorError(
      localFloor.sit(token, 'craps', 600_000),
      'insufficient_funds',
      400,
    );
    expect(short.balance).toBe(500_000);
    expect(short.needed).toBe(600_000);

    const seated = await localFloor.sit(token, 'craps', 100_000);
    expect(seated.resumed).toBe(false);
    expect(seated.session.chips).toBe(100_000);
    expect(seated.wallet.balance).toBe(400_000);
    expect(seated.wallet.chips).toBe(100_000);

    const resumed = await localFloor.sit(token, 'craps', 200_000);
    expect(resumed.resumed).toBe(true);
    expect(resumed.session.id).toBe(seated.session.id);
    expect(resumed.session.chips).toBe(100_000);
    expect(resumed.wallet.balance).toBe(400_000);
    expect(resumed.wallet.chips).toBe(100_000);

    const { entries } = await localFloor.ledger(token);
    expect(entries.filter((e) => e.kind === 'BUY_IN')).toHaveLength(1);
  });

  it('syncs positions, enforces staleness guard, and sums chips across open tables', async () => {
    const { token } = await localFloor.signUpAsGuest();
    const craps = await localFloor.sit(token, 'craps', 100_000);
    const roulette = await localFloor.sit(token, 'roulette', 150_000);
    expect(roulette.wallet.balance).toBe(250_000);
    expect(roulette.wallet.chips).toBe(250_000);

    const applied = await localFloor.sync(token, craps.session.id, {
      seq: 2,
      chips: 145_000,
      atRisk: 5_000,
      wagered: 50_000,
      won: 95_000,
      rounds: 4,
    });
    expect(applied.applied).toBe(true);
    expect(applied.session.net).toBe(45_000);
    expect(applied.wallet.chips).toBe(295_000);
    expect(applied.wallet.balance).toBe(250_000);

    // Equal or lower seq must be ignored
    const staleEq = await localFloor.sync(token, craps.session.id, {
      seq: 2,
      chips: 1_000,
      atRisk: 0,
      wagered: 50_000,
      won: 1_000,
      rounds: 4,
    });
    expect(staleEq.applied).toBe(false);
    expect(staleEq.session.chips).toBe(145_000);

    const staleLt = await localFloor.sync(token, craps.session.id, {
      seq: 1,
      chips: 500,
      atRisk: 0,
      wagered: 100,
      won: 0,
      rounds: 1,
    });
    expect(staleLt.applied).toBe(false);
    expect(staleLt.wallet.chips).toBe(295_000);

    // Reject negative or fractional positions
    await expectFloorError(
      localFloor.sync(token, craps.session.id, {
        seq: 3,
        chips: -1,
        atRisk: 0,
        wagered: 0,
        won: 0,
        rounds: 0,
      }),
      'bad_request',
      400,
    );
    await expectFloorError(
      localFloor.sync(token, craps.session.id, {
        seq: 3,
        chips: 100.5,
        atRisk: 0,
        wagered: 0,
        won: 0,
        rounds: 0,
      }),
      'bad_request',
      400,
    );
  });

  it('supports top-up and validates funds', async () => {
    const { token } = await localFloor.signUpAsGuest();
    const table = await localFloor.sit(token, 'blackjack', 200_000);

    const short = await expectFloorError(
      localFloor.topUp(token, table.session.id, 400_000),
      'insufficient_funds',
      400,
    );
    expect(short.balance).toBe(300_000);
    expect(short.needed).toBe(400_000);

    const topped = await localFloor.topUp(token, table.session.id, 100_000);
    expect(topped.applied).toBe(true);
    expect(topped.session.buyIn).toBe(300_000);
    expect(topped.session.chips).toBe(300_000);
    expect(topped.wallet.balance).toBe(200_000);
    expect(topped.wallet.chips).toBe(300_000);

    const { entries } = await localFloor.ledger(token);
    expect(entries[0]).toMatchObject({
      kind: 'TOP_UP',
      amount: -100_000,
      balanceAfter: 200_000,
      game: 'blackjack',
    });
  });

  it('cashes out cleanly, honors final seq guard, rejects double cash-out, and updates leaderboard', async () => {
    const { token } = await localFloor.signUpAsGuest('Roller');
    const table = await localFloor.sit(token, 'roulette', 100_000);

    await localFloor.sync(token, table.session.id, {
      seq: 5,
      chips: 180_000,
      atRisk: 0,
      wagered: 200_000,
      won: 280_000,
      rounds: 10,
    });

    // Final count with older seq should NOT override 180_000
    const out = await localFloor.cashOut(token, table.session.id, { seq: 4, chips: 50_000 });
    expect(out.paid).toBe(180_000);
    expect(out.session.chips).toBe(0);
    expect(out.session.net).toBe(80_000);
    expect(out.session.closedAt).not.toBeNull();
    expect(out.wallet.balance).toBe(580_000);
    expect(out.wallet.chips).toBe(0);
    expect(out.wallet.lifetimeWagered).toBe(200_000);
    expect(out.wallet.lifetimeWon).toBe(280_000);

    // Double cash-out returns 409 conflict
    await expectFloorError(localFloor.cashOut(token, table.session.id), 'conflict', 409);

    // Newer final count overrides stored position on cash-out
    const second = await localFloor.sit(token, 'craps', 100_000);
    await localFloor.sync(token, second.session.id, {
      seq: 1,
      chips: 90_000,
      atRisk: 0,
      wagered: 10_000,
      won: 0,
      rounds: 1,
    });
    const out2 = await localFloor.cashOut(token, second.session.id, { seq: 2, chips: 220_000 });
    expect(out2.paid).toBe(220_000);
    expect(out2.wallet.balance).toBe(700_000);

    // Leaderboard lists best sessions sorted by net desc, skipping 0-round sessions
    const zeroRound = await localFloor.sit(token, 'blackjack', 50_000);
    await localFloor.cashOut(token, zeroRound.session.id);

    const board = await localFloor.leaderboard();
    expect(board.bankrolls).toEqual([{ handle: 'Roller', tier: 'guest', total: 700_000 }]);
    expect(board.sessions.map((s) => s.net)).toEqual([120_000, 80_000]);
  });

  it('closes a busted zero-chip table before opening a new buy-in', async () => {
    const { token } = await localFloor.signUpAsGuest();
    const first = await localFloor.sit(token, 'dragons-shrine', 100_000);
    await localFloor.sync(token, first.session.id, {
      seq: 1,
      chips: 0,
      atRisk: 0,
      wagered: 100_000,
      won: 0,
      rounds: 5,
    });

    const second = await localFloor.sit(token, 'dragons-shrine', 50_000);
    expect(second.resumed).toBe(false);
    expect(second.session.id).not.toBe(first.session.id);
    expect(second.wallet.balance).toBe(350_000);
    expect(second.wallet.chips).toBe(50_000);

    const me = await localFloor.me(token);
    expect(me.openTables).toHaveLength(1);
    expect(me.openTables[0].id).toBe(second.session.id);
  });

  it('enforces 8-hour comp cooldown unless total bankroll is zero', async () => {
    const { token } = await localFloor.signUpAsGuest();

    // First comp succeeds immediately
    const c1 = await localFloor.comp(token);
    expect(c1.granted).toBe(100_000);
    expect(c1.wallet.balance).toBe(600_000);
    expect(c1.nextAt).toBe(Date.now() + LOCAL_COMP_COOLDOWN_MS);

    // Cooldown enforced while total > 0
    await expectFloorError(localFloor.comp(token), 'too_soon', 429);

    // Advance 7h59m — still locked
    vi.advanceTimersByTime(LOCAL_COMP_COOLDOWN_MS - 60_000);
    await expectFloorError(localFloor.comp(token), 'too_soon', 429);

    // Bust everything to total === 0 — comp overrides cooldown immediately
    const bust = await localFloor.sit(token, 'craps', 600_000);
    await localFloor.sync(token, bust.session.id, {
      seq: 1,
      chips: 0,
      atRisk: 0,
      wagered: 600_000,
      won: 0,
      rounds: 1,
    });
    const meBroke = await localFloor.me(token);
    expect(meBroke.total).toBe(0);
    expect(meBroke.compReadyAt).toBeNull();

    const bailout = await localFloor.comp(token);
    expect(bailout.granted).toBe(100_000);
    expect(bailout.wallet.balance).toBe(100_000);

    // Wait full 8h cooldown — comp ready again even with positive balance
    vi.advanceTimersByTime(LOCAL_COMP_COOLDOWN_MS);
    const c3 = await localFloor.comp(token);
    expect(c3.granted).toBe(100_000);
    expect(c3.wallet.balance).toBe(200_000);
  });

  it('reconciles ledger balance arithmetic to the exact cent', async () => {
    const { token } = await localFloor.signUpAsGuest();
    const t1 = await localFloor.sit(token, 'craps', 100_000);
    await localFloor.topUp(token, t1.session.id, 50_000);
    await localFloor.sync(token, t1.session.id, {
      seq: 1,
      chips: 212_345,
      atRisk: 0,
      wagered: 80_000,
      won: 142_345,
      rounds: 3,
    });
    await localFloor.cashOut(token, t1.session.id);
    await localFloor.comp(token);

    const t2 = await localFloor.sit(token, 'three-card-poker', 75_000);
    await localFloor.sync(token, t2.session.id, {
      seq: 1,
      chips: 40_000,
      atRisk: 0,
      wagered: 50_000,
      won: 15_000,
      rounds: 2,
    });
    await localFloor.cashOut(token, t2.session.id);

    const me = await localFloor.me(token);
    const { entries } = await localFloor.ledger(token, 100);
    const chronological = [...entries].reverse();

    let running = 0;
    for (const row of chronological) {
      running += row.amount;
      expect(row.balanceAfter).toBe(running);
    }
    expect(running).toBe(me.wallet.balance);
    expect(me.wallet.balance).toBe(500_000 - 100_000 - 50_000 + 212_345 + 100_000 - 75_000 + 40_000);
  });

  it('caps the ticker feed at 30 entries and clips overlong labels', async () => {
    const { token } = await localFloor.signUpAsGuest('Shouter');
    const table = await localFloor.sit(token, 'dragons-shrine', 100_000);

    for (let i = 0; i < 35; i++) {
      await localFloor.announce(token, table.session.id, {
        kind: i === 34 ? 'jackpot' : 'big-win',
        label: i === 34 ? 'X'.repeat(160) : `Win #${i}`,
        amount: i * 1000,
      });
    }

    const { entries } = await localFloor.ticker(50);
    expect(entries).toHaveLength(30);
    expect(entries[0].label).toHaveLength(120);
    expect(entries[0].kind).toBe('jackpot');
    expect(entries[0].handle).toBe('Shouter');
  });

  it('renames local player and resets wallet cleanly back to $5,000', async () => {
    const start = await localFloor.signUpAsGuest('Initial');
    expect(() => renameLocalPlayer('x')).toThrow(FloorError);

    const renamed = renameLocalPlayer('Lucky_Seven-7');
    expect(renamed.player.handle).toBe('Lucky_Seven-7');
    expect(renamed.token).toBe(start.token);

    const t = await localFloor.sit(renamed.token, 'roulette', 100_000);
    await localFloor.announce(renamed.token, t.session.id, {
      kind: 'big-win',
      label: 'Hit 17 straight up',
      amount: 35_000,
    });
    await localFloor.comp(renamed.token);

    const reset = resetLocalWallet();
    expect(reset.player.handle).toBe('Lucky_Seven-7');
    expect(reset.wallet.balance).toBe(500_000);
    expect(reset.wallet.chips).toBe(0);
    expect(reset.wallet.lifetimeIn).toBe(500_000);
    expect(reset.wallet.lifetimeWagered).toBe(0);
    expect(reset.wallet.lifetimeWon).toBe(0);

    const me = await localFloor.me(reset.token);
    expect(me.openTables).toEqual([]);
    expect(me.compReadyAt).toBeNull();
    const { entries } = await localFloor.ledger(reset.token);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('SIGNUP');
    const { entries: ticker } = await localFloor.ticker();
    expect(ticker).toEqual([]);
  });

  it('falls back to in-memory storage when localStorage throws', async () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      clear: () => {},
      key: () => null,
      length: 0,
    };
    vi.stubGlobal('localStorage', throwingStorage);

    const id = await localFloor.signUpAsGuest('PrivateTab');
    const table = await localFloor.sit(id.token, 'craps', 50_000);
    expect(table.wallet.balance).toBe(450_000);
    const out = await localFloor.cashOut(id.token, table.session.id);
    expect(out.wallet.balance).toBe(500_000);
  });
});
