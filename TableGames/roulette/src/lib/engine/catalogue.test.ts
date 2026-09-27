import { describe, expect, it } from 'vitest';
import {
  callAvailable,
  callPockets,
  callUnits,
  expandCall,
  gridOf,
  insideBetId,
  layoutFor,
  numberAt,
  PAYS,
  winningBets,
} from './bets';
import { DOUBLE_ZERO, TRIPLE_ZERO, WHEEL_KINDS, type BetKind, type CallBet, type WheelKind } from './types';
import { colourOf, neighbours, parsePocket, pocketLabel, RED_NUMBERS, wheelOf } from './wheel';

function countKinds(wheel: WheelKind, topLine: 'SANDS' | 'MGM' = 'SANDS'): Partial<Record<BetKind, number>> {
  const out: Partial<Record<BetKind, number>> = {};
  for (const b of layoutFor(wheel, topLine).bets) out[b.kind] = (out[b.kind] ?? 0) + 1;
  return out;
}

describe('the wheels', () => {
  it('carries every pocket exactly once', () => {
    for (const kind of WHEEL_KINDS) {
      const w = wheelOf(kind);
      expect(new Set(w.order).size).toBe(w.size);
      expect(w.pockets).toEqual([...w.order].sort((a, b) => a - b));
      for (let n = 0; n <= 36; n++) expect(w.order).toContain(n);
    }
    expect(wheelOf('EUROPEAN').size).toBe(37);
    expect(wheelOf('AMERICAN').size).toBe(38);
    expect(wheelOf('TRIPLE').size).toBe(39);
  });

  it('puts 00 exactly opposite 0, and every odd number opposite the next even one, on the double-zero wheel', () => {
    const w = wheelOf('AMERICAN');
    const at = (p: number) => w.order.indexOf(p);
    expect((at(DOUBLE_ZERO) - at(0) + 38) % 38).toBe(19);
    for (let n = 1; n <= 35; n += 2) expect(Math.abs(at(n) - at(n + 1))).toBe(19);
  });

  it('flanks 0 with two blacks and 00 with two reds on the double-zero wheel', () => {
    const w = wheelOf('AMERICAN');
    expect(neighbours(w, 0, 1).map(colourOf)).toEqual(['BLACK', 'GREEN', 'BLACK']);
    expect(neighbours(w, DOUBLE_ZERO, 1).map(colourOf)).toEqual(['RED', 'GREEN', 'RED']);
  });

  it('alternates red and black all the way round the single-zero wheel, across the zero too', () => {
    const order = wheelOf('EUROPEAN').order.filter((p) => p !== 0);
    for (let i = 1; i < order.length; i++) expect(colourOf(order[i])).not.toBe(colourOf(order[i - 1]));
  });

  it('puts 000 between 0 and 00 on the triple-zero wheel', () => {
    expect(wheelOf('TRIPLE').order.slice(0, 4)).toEqual([0, TRIPLE_ZERO, DOUBLE_ZERO, 32]);
  });

  it('colours eighteen numbers red, including 1 but none of 10, 11, 28 or 29', () => {
    expect(RED_NUMBERS.size).toBe(18);
    for (const n of [10, 11, 28, 29]) expect(colourOf(n)).toBe('BLACK');
    expect(colourOf(1)).toBe('RED');
  });

  it('round-trips every label', () => {
    for (const p of wheelOf('TRIPLE').pockets) expect(parsePocket(pocketLabel(p))).toBe(p);
    expect(parsePocket('37')).toBeNull();
  });

  it('finds 17 and its two neighbours on the single-zero wheel as the rule sheet does', () => {
    expect(neighbours(wheelOf('EUROPEAN'), 17, 2)).toEqual([2, 25, 17, 34, 6]);
  });
});

describe('the catalogue', () => {
  it('books the single-zero layout the rule sheets describe', () => {
    expect(countKinds('EUROPEAN')).toEqual({
      STRAIGHT: 37,
      SPLIT: 60,
      STREET: 12,
      TRIO: 2,
      CORNER: 22,
      FIRST_FOUR: 1,
      SIX_LINE: 11,
      COLUMN: 3,
      DOZEN: 3,
      RED: 1,
      BLACK: 1,
      ODD: 1,
      EVEN: 1,
      LOW: 1,
      HIGH: 1,
    });
  });

  it('books the double-zero layout, with the five-number bet and no first four', () => {
    const k = countKinds('AMERICAN');
    expect(k).toMatchObject({ STRAIGHT: 38, SPLIT: 62, STREET: 12, TRIO: 3, CORNER: 22, FIVE: 1, SIX_LINE: 11 });
    expect(k.FIRST_FOUR).toBeUndefined();
    expect(layoutFor('AMERICAN').byId.has('trio:0-2-3')).toBe(false);
    expect(layoutFor('AMERICAN').byId.has('split:0-3')).toBe(false);
    expect(layoutFor('AMERICAN').byId.has('split:00-1')).toBe(false);
  });

  it('books the Sands triple-zero layout, with a six-number top line and the green box', () => {
    const k = countKinds('TRIPLE', 'SANDS');
    expect(k).toMatchObject({ STRAIGHT: 39, SPLIT: 64, STREET: 12, TRIO: 4, CORNER: 22, TOP_LINE: 1, GREEN: 1 });
    expect(k.FIVE).toBeUndefined();
    const mgm = countKinds('TRIPLE', 'MGM');
    expect(mgm.FIVE).toBe(1);
    expect(mgm.TOP_LINE).toBeUndefined();
    expect(layoutFor('TRIPLE').byId.has('split:000-1')).toBe(false);
  });

  it('gives every bet a unique id, and every inside id rebuilds from its pockets', () => {
    for (const kind of WHEEL_KINDS) {
      const { bets, byId } = layoutFor(kind);
      expect(byId.size).toBe(bets.length);
      for (const b of bets) if (b.inside) expect(insideBetId(b.kind, [...b.pockets].reverse())).toBe(b.id);
    }
  });

  it('prices every bet at the textbook edge: 1/37, 2/38, 3/39 — and the two exceptions', () => {
    const edge = (n: number, pays: number, size: number) => (size - n * (pays + 1)) / size;
    for (const kind of WHEEL_KINDS) {
      const size = wheelOf(kind).size;
      for (const b of layoutFor(kind).bets) {
        const e = edge(b.pockets.length, b.pays, size);
        if (b.kind === 'FIVE') expect(e).toBeCloseTo(3 / 38, 12);
        else expect(e).toBeCloseTo((size - 36) / size, 12);
      }
    }
    // MGM's five-number line on a triple-zero wheel is the worst bet on the Strip.
    const five = layoutFor('TRIPLE', 'MGM').bets.find((b) => b.kind === 'FIVE')!;
    expect(edge(five.pockets.length, five.pays, 39)).toBeCloseTo(4 / 39, 12);
  });

  it('knows the grid: 1 beside the dozens, 3 across from it, 36 at the far end', () => {
    expect(gridOf(1)).toEqual({ street: 0, row: 0 });
    expect(gridOf(3)).toEqual({ street: 0, row: 2 });
    expect(gridOf(36)).toEqual({ street: 11, row: 2 });
    expect(numberAt(4, 1)).toBe(14);
    expect(layoutFor('EUROPEAN').byId.get('column:1')!.pockets).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
  });

  it('wins a number on exactly the bets that cover it', () => {
    // 17 on a double-zero layout: straight, 4 splits, street, 4 corners, 2 six lines, column, dozen, black, odd, low.
    const kinds = winningBets(layoutFor('AMERICAN'), 17).map((b) => b.kind);
    expect(kinds.filter((k) => k === 'STRAIGHT')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'SPLIT')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'CORNER')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'SIX_LINE')).toHaveLength(2);
    expect(kinds).toEqual(expect.arrayContaining(['STREET', 'COLUMN', 'DOZEN', 'BLACK', 'ODD', 'LOW']));
    expect(kinds).not.toContain('RED');
    // 00 wins only bets that name it: nothing outside.
    expect(winningBets(layoutFor('AMERICAN'), DOUBLE_ZERO).every((b) => b.inside)).toBe(true);
  });

  it('keeps every payout a whole number', () => {
    for (const pays of Object.values(PAYS)) expect(Number.isInteger(pays)).toBe(true);
  });
});

describe('call bets', () => {
  const units = (call: CallBet) => callUnits('EUROPEAN', call);
  const covered = (call: CallBet) => callPockets('EUROPEAN', call).length;

  it('takes nine, six, five and four chips for the four French bets', () => {
    expect([units({ kind: 'VOISINS' }), units({ kind: 'TIERS' }), units({ kind: 'ORPHELINS' }), units({ kind: 'JEU_ZERO' })]).toEqual([
      9, 6, 5, 4,
    ]);
    expect([covered({ kind: 'VOISINS' }), covered({ kind: 'TIERS' }), covered({ kind: 'ORPHELINS' }), covered({ kind: 'JEU_ZERO' })]).toEqual([
      17, 12, 8, 7,
    ]);
  });

  it('covers the whole single-zero wheel between Voisins, Tiers and Orphelins, with no overlap', () => {
    const all = [
      ...callPockets('EUROPEAN', { kind: 'VOISINS' }),
      ...callPockets('EUROPEAN', { kind: 'TIERS' }),
      ...callPockets('EUROPEAN', { kind: 'ORPHELINS' }),
    ];
    expect(all).toHaveLength(37);
    expect(new Set(all).size).toBe(37);
  });

  it('expands to bets the layout books, merging doubled chips', () => {
    const layout = layoutFor('EUROPEAN');
    for (const call of [{ kind: 'VOISINS' }, { kind: 'TIERS' }, { kind: 'ORPHELINS' }, { kind: 'JEU_ZERO' }] as CallBet[]) {
      for (const p of expandCall('EUROPEAN', call, 100)) expect(layout.byId.has(p.bet)).toBe(true);
    }
    const voisins = expandCall('EUROPEAN', { kind: 'VOISINS' }, 500);
    expect(voisins.find((p) => p.bet === 'trio:0-2-3')!.amount).toBe(1000);
    expect(voisins.find((p) => p.bet === 'corner:25-26-28-29')!.amount).toBe(1000);
    expect(voisins.reduce((n, p) => n + p.amount, 0)).toBe(4500);
  });

  it('returns exactly the table edge on every French bet', () => {
    const layout = layoutFor('EUROPEAN');
    for (const call of [{ kind: 'VOISINS' }, { kind: 'TIERS' }, { kind: 'ORPHELINS' }, { kind: 'JEU_ZERO' }] as CallBet[]) {
      const placements = expandCall('EUROPEAN', call, 1);
      const staked = placements.reduce((n, p) => n + p.amount, 0);
      let back = 0;
      for (const pocket of wheelOf('EUROPEAN').order) {
        for (const p of placements) {
          const spec = layout.byId.get(p.bet)!;
          if (spec.pockets.includes(pocket)) back += p.amount * (spec.pays + 1);
        }
      }
      expect(back / 37 / staked - 1).toBeCloseTo(-1 / 37, 12);
    }
  });

  it('keeps the French sectors to the single-zero table, and neighbours and finales everywhere', () => {
    expect(callAvailable('AMERICAN', { kind: 'VOISINS' })).toBe(false);
    expect(callAvailable('AMERICAN', { kind: 'NEIGHBOURS', pocket: DOUBLE_ZERO, each: 2 })).toBe(true);
    expect(callAvailable('EUROPEAN', { kind: 'NEIGHBOURS', pocket: DOUBLE_ZERO, each: 2 })).toBe(false);
    expect(callAvailable('TRIPLE', { kind: 'NEIGHBOURS', pocket: 0, each: 5 })).toBe(false);
    expect(expandCall('AMERICAN', { kind: 'NEIGHBOURS', pocket: 0, each: 2 }, 100).map((p) => p.bet)).toEqual([
      'straight:14',
      'straight:2',
      'straight:0',
      'straight:28',
      'straight:9',
    ]);
    expect(expandCall('AMERICAN', { kind: 'FINALE', digit: 0 }, 100).map((p) => p.bet)).toEqual([
      'straight:0',
      'straight:10',
      'straight:20',
      'straight:30',
    ]);
  });
});
