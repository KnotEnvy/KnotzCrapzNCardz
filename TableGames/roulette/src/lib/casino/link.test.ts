import { describe, expect, it } from 'vitest';
import { presetRules } from '@/lib/engine/rules';
import { createTable, place, setSeatOccupied } from '@/lib/engine/table';
import type { TableState } from '@/lib/engine/types';
import { applyFunds, exposure, held, quiet, spread } from './link';

function mustOk(result: { ok: true; table: TableState } | { ok: false; reason: string }): TableState {
  if (!result.ok) throw new Error(result.reason);
  return result.table;
}

describe('roulette casino link helpers', () => {
  it('sums bankrolls across all seats plus free and imprisoned stakes in held()', () => {
    let table = createTable(presetRules('french-prison'), { seats: 2, bankroll: 50_000 });
    table = spread(table, 100_000);
    table = mustOk(place(table, 'S1', [{ bet: 'red', amount: 5_000 }]));
    table = {
      ...table,
      stakes: [...table.stakes, { seat: 'S2', bet: 'black', amount: 2_500, prison: true }],
    };

    expect(held(table)).toBe(45_000 + 50_000 + 5_000 + 2_500);
    expect(exposure(table)).toBe(7_500);
    expect(quiet(table)).toBe(false);

    // Non-zero bankroll on an unoccupied seat (e.g. after standing up) is still counted.
    // Standing S2 up under en prison settles S2's 2_500 prison stake at half (1_250 back).
    const stood = mustOk(setSeatOccupied(table, 'S2', false));
    expect(stood.seats.find((s) => s.id === 'S2')?.occupied).toBe(false);
    expect(held(stood)).toBe(45_000 + 51_250 + 5_000);
  });

  it('spreads cents across occupied seats with remainder on the first and zeroes empty seats', () => {
    let table = createTable(presetRules('strip-00'), { seats: 1, bankroll: 100_000 });
    table = mustOk(setSeatOccupied(table, 'S2', true));
    table = mustOk(setSeatOccupied(table, 'S4', true));

    const funded = spread(table, 10_001);
    const byId = Object.fromEntries(funded.seats.map((s) => [s.id, s]));

    expect(byId.S1.bankroll).toBe(3_335);
    expect(byId.S2.bankroll).toBe(3_333);
    expect(byId.S3.bankroll).toBe(0);
    expect(byId.S4.bankroll).toBe(3_333);
    expect(byId.S5.bankroll).toBe(0);
    expect(held(funded)).toBe(10_001);

    // Net stays preserved when boughtIn tracks the bankroll delta.
    for (const seat of funded.seats) {
      expect(seat.bankroll - seat.boughtIn).toBe(0);
    }
  });

  it('falls back to S1 if no seats are occupied', () => {
    const base = createTable(presetRules('strip-00'), { seats: 1, bankroll: 10_000 });
    const empty: TableState = {
      ...base,
      seats: base.seats.map((s) => ({ ...s, occupied: false })),
    };

    const funded = spread(empty, 7_500);
    expect(funded.seats[0].id).toBe('S1');
    expect(funded.seats[0].bankroll).toBe(7_500);
    expect(funded.seats.slice(1).every((s) => s.bankroll === 0)).toBe(true);
    expect(held(funded)).toBe(7_500);
  });

  it('reports quiet() only during BETTING with no stakes on the felt', () => {
    const fresh = createTable(presetRules('strip-00'), { seats: 1, bankroll: 50_000 });
    expect(quiet(fresh)).toBe(true);

    const staked = mustOk(place(fresh, 'S1', [{ bet: 'straight:17', amount: 500 }]));
    expect(quiet(staked)).toBe(false);
    expect(quiet({ ...fresh, phase: 'SPINNING' })).toBe(false);
    expect(quiet({ ...fresh, phase: 'CLOSED' })).toBe(false);
    expect(quiet({ ...fresh, phase: 'SETTLED' })).toBe(false);
  });

  it('adds only the shortfall during top-up when stakes are already on the layout', () => {
    let table = createTable(presetRules('strip-00'), { seats: 2, bankroll: 50_000 });
    table = spread(table, 100_000);
    table = mustOk(place(table, 'S1', [{ bet: 'red', amount: 15_000 }]));
    table = {
      ...table,
      stakes: [...table.stakes, { seat: 'S1', bet: 'black', amount: 5_000, prison: true }],
    };

    // Total held before top-up is 35_000 (S1) + 50_000 (S2) + 20_000 (stakes) = 105_000.
    expect(held(table)).toBe(105_000);

    // Player tops up by 25_000 so authoritative total is 130_000.
    const topped = applyFunds(table, 130_000, 'S1');
    expect(held(topped)).toBe(130_000);
    expect(exposure(topped)).toBe(20_000);
    expect(topped.seats.find((s) => s.id === 'S1')?.bankroll).toBe(60_000);
    expect(topped.seats.find((s) => s.id === 'S2')?.bankroll).toBe(50_000);
    expect(topped.seats.find((s) => s.id === 'S1')?.boughtIn).toBe(75_000);

    // A stale lower total while stakes are live must not double-count or strip chips.
    const stale = applyFunds(topped, 120_000, 'S1');
    expect(held(stale)).toBe(130_000);
    expect(stale).toBe(topped);

    // An armed empty seat falls back to the first occupied seat.
    const fallback = applyFunds(table, 110_000, 'S5');
    expect(held(fallback)).toBe(110_000);
    expect(fallback.seats.find((s) => s.id === 'S1')?.bankroll).toBe(40_000);
  });
});
