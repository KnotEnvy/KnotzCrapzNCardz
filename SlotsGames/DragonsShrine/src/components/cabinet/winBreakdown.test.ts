import { describe, expect, it } from 'vitest';
import type { LineWin, PayingSymbol } from '@/lib/engine/types';
import { winBreakdown } from './winBreakdown';

const line = (symbol: PayingSymbol, count: number, amount: number): LineWin => ({
  line: 0,
  symbol,
  count,
  cells: [],
  multiplier: 1,
  amount,
  wildAssisted: false,
});
const pearls = (amount: number) => ({ count: 3, cells: [], multiplier: 2, amount });

describe('the win breakdown', () => {
  it('counts the lines and names the one that paid most', () => {
    const lineWins = [line('COIN', 5, 60), line('DRAGON', 4, 400), line('COIN', 3, 5), line('FAN', 3, 8)];
    expect(winBreakdown({ lineWins, scatter: null })).toBe('4 lines · Dragon 4×');
  });

  it('is singular for one line', () => {
    expect(winBreakdown({ lineWins: [line('KOI', 3, 10)], scatter: null })).toBe('1 line · Koi 3×');
  });

  it('names the pearls when they are what paid', () => {
    expect(winBreakdown({ lineWins: [], scatter: pearls(200) })).toBe('Pearl 3×');
    expect(winBreakdown({ lineWins: [line('KOI', 3, 10)], scatter: pearls(200) })).toBe(
      '1 line · Pearl 3×',
    );
  });

  it('has nothing to say about a spin that paid nothing', () => {
    expect(winBreakdown({ lineWins: [], scatter: null })).toBeNull();
  });
});
