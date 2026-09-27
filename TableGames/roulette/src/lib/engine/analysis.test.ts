/**
 * The exact figures, held against the published ones.
 *
 * Every edge this game prints is a fraction worked out in `analysis.ts` from
 * the catalogue — the pockets a bet covers and what it pays. This file holds
 * each one against two things: the figure the regulators' tables and the
 * Wizard of Odds publish (rules.md §7), to the two decimals they print, and
 * the same fraction worked out a second, independent way from the pocket
 * lists. The first proves the game is the game everybody else describes; the
 * second proves the analysis prices the layout the engine actually pays on.
 *
 * They agreed on every figure the first time this ran. That is worth
 * recording for the one figure people quote three ways: en prison is 1.388%
 * of an initial bet and 1.351% of what is actually wagered, and both of those
 * come out of the same arithmetic here.
 */

import { describe, expect, it } from 'vitest';
import {
  addRatio,
  betEdge,
  betEdgePerAction,
  callFigures,
  compareRatio,
  costPerHour,
  divRatio,
  enPrisonComparison,
  evenMoneyFigures,
  kindFigures,
  KIND_ORDER,
  layoutExpectedLoss,
  mulRatio,
  pctLabel,
  percent,
  pocketChance,
  prisonStakeExpectedLoss,
  ratio,
  stakeExpectedLoss,
  standardEdge,
  subRatio,
  tableHeadline,
  value,
  winChance,
  type Ratio,
} from './analysis';
import { expandCall, isEvenMoney, layoutFor } from './bets';
import { dollars } from './money';
import { presetRules, RULE_PRESETS, rulesShorthand, tableFigures } from './rules';
import { WHEEL_KINDS, type BetKind, type CallBet, type TableRules, type WheelKind, type ZeroRule } from './types';
import { wheelOf } from './wheel';

const $ = dollars;

/** Two decimals of a percentage, the way every published table prints them. */
const printed = (r: Ratio) => Number(percent(r).toFixed(2));

function rulesFor(wheel: WheelKind, zeroRule: ZeroRule = 'NONE', topLine: 'SANDS' | 'MGM' = 'SANDS'): TableRules {
  return { ...presetRules('strip-00'), wheel, zeroRule, topLine };
}

const same = (a: Ratio, b: Ratio) => compareRatio(a, b) === 0;

/* ------------------------------------------------------------------ *
 * Ratios
 * ------------------------------------------------------------------ */

describe('ratios', () => {
  it('keeps every fraction in lowest terms with a positive denominator', () => {
    expect(ratio(2, 38)).toEqual({ num: 1, den: 19 });
    expect(ratio(3, -39)).toEqual({ num: -1, den: 13 });
    expect(ratio(0, 5)).toEqual({ num: 0, den: 1 });
    expect(() => ratio(1, 0)).toThrow();
    expect(() => ratio(0.5, 2)).toThrow();
  });

  it('does exact arithmetic', () => {
    expect(addRatio(ratio(1, 37), ratio(1, 74))).toEqual(ratio(3, 74));
    expect(subRatio(ratio(1, 37), ratio(1, 74))).toEqual(ratio(1, 74));
    expect(mulRatio(ratio(19, 37), ratio(1, 37))).toEqual(ratio(19, 1369));
    expect(divRatio(ratio(19, 1369), ratio(38, 37))).toEqual(ratio(1, 74));
    expect(compareRatio(ratio(1, 74), ratio(19, 1369))).toBeLessThan(0);
    expect(pctLabel(ratio(2, 38))).toBe('5.26%');
    expect(pctLabel(ratio(19, 1369), 3)).toBe('1.388%');
  });
});

/* ------------------------------------------------------------------ *
 * The published figures
 * ------------------------------------------------------------------ */

describe('the published house edges', () => {
  it('double zero: 5.26% on every bet but the five-number line, which is 7.89%', () => {
    const rules = rulesFor('AMERICAN');
    for (const spec of layoutFor('AMERICAN').bets) {
      const edge = betEdge(spec, rules);
      if (spec.kind === 'FIVE') {
        expect(edge).toEqual(ratio(3, 38));
        expect(printed(edge)).toBe(7.89);
      } else {
        expect(edge, spec.id).toEqual(ratio(1, 19));
        expect(printed(edge)).toBe(5.26);
      }
    }
  });

  it('single zero: 2.70% on every bet, the first four included', () => {
    const rules = rulesFor('EUROPEAN');
    for (const spec of layoutFor('EUROPEAN').bets) expect(betEdge(spec, rules), spec.id).toEqual(ratio(1, 37));
    expect(printed(ratio(1, 37))).toBe(2.7);
  });

  it('triple zero: 7.69% on every Sands bet, the top line and the green box included — and 10.26% on MGM’s five-number line', () => {
    for (const spec of layoutFor('TRIPLE', 'SANDS').bets) expect(betEdge(spec, rulesFor('TRIPLE')), spec.id).toEqual(ratio(1, 13));
    expect(printed(ratio(1, 13))).toBe(7.69);
    const five = layoutFor('TRIPLE', 'MGM').byId.get('five:0-00-1-2-3')!;
    expect(betEdge(five, rulesFor('TRIPLE', 'NONE', 'MGM'))).toEqual(ratio(4, 39));
    expect(printed(ratio(4, 39))).toBe(10.26);
  });

  it('la partage halves the even-money edge to 1.35%, and touches nothing else', () => {
    const rules = rulesFor('EUROPEAN', 'LA_PARTAGE');
    for (const spec of layoutFor('EUROPEAN').bets) {
      expect(betEdge(spec, rules), spec.id).toEqual(isEvenMoney(spec.kind) ? ratio(1, 74) : ratio(1, 37));
    }
    expect(printed(ratio(1, 74))).toBe(1.35);
  });

  it('Atlantic City surrender halves it to 2.63% on the double-zero wheel', () => {
    const rules = rulesFor('AMERICAN', 'SURRENDER');
    for (const spec of layoutFor('AMERICAN').bets) {
      const expected = isEvenMoney(spec.kind) ? ratio(1, 38) : spec.kind === 'FIVE' ? ratio(3, 38) : ratio(1, 19);
      expect(betEdge(spec, rules), spec.id).toEqual(expected);
    }
    expect(printed(ratio(1, 38))).toBe(2.63);
  });

  it('en prison costs 1.388% of an initial bet and 1.351% of what is wagered', () => {
    const f = evenMoneyFigures('EUROPEAN', 'EN_PRISON', 'PRISON');
    expect(f.perBet).toEqual(ratio(19, 1369));
    expect(f.perAction).toEqual(ratio(1, 74));
    expect(f.action).toEqual(ratio(38, 37));
    expect(percent(f.perBet).toFixed(3)).toBe('1.388');
    expect(percent(f.perAction).toFixed(3)).toBe('1.351');
    // The Wizard of Odds' single-imprisonment row, to its eight places.
    expect(value(f.win).toFixed(8)).toBe('0.48648649');
    expect(value(f.freed).toFixed(8)).toBe('0.01314828');
    expect(value(f.lose).toFixed(8)).toBe('0.50036523');
    expect(value(f.perBet).toFixed(6)).toBe('0.013879');
  });

  it('prices half back against prison: half is better per bet, and the two are the same per unit wagered', () => {
    const c = enPrisonComparison();
    expect(c.half.perBet).toEqual(ratio(1, 74));
    expect(c.prison.perBet).toEqual(ratio(19, 1369));
    expect(c.better).toBe('HALF');
    expect(c.half.perAction).toEqual(c.prison.perAction);
    const rules = rulesFor('EUROPEAN', 'EN_PRISON');
    const red = layoutFor('EUROPEAN').byId.get('red')!;
    expect(betEdge(red, rules, 'HALF')).toEqual(ratio(1, 74));
    expect(betEdge(red, rules, 'PRISON')).toEqual(ratio(19, 1369));
    expect(betEdgePerAction(red, rules, 'PRISON')).toEqual(ratio(1, 74));
  });

  it('puts half back on a triple-zero wheel at 3.85%, the figure the UK table’s own sheet does not print', () => {
    expect(evenMoneyFigures('TRIPLE', 'LA_PARTAGE').perBet).toEqual(ratio(1, 26));
    expect(printed(ratio(1, 26))).toBe(3.85);
  });
});

/* ------------------------------------------------------------------ *
 * Against the catalogue
 * ------------------------------------------------------------------ */

describe('agreement with the catalogue', () => {
  it('prices every bet on every layout from its own pocket list', () => {
    for (const wheel of WHEEL_KINDS) {
      for (const topLine of ['SANDS', 'MGM'] as const) {
        const n = wheelOf(wheel).size;
        const rules = rulesFor(wheel, 'NONE', topLine);
        for (const spec of layoutFor(wheel, topLine).bets) {
          // Walk the wheel: what one unit returns, pocket by pocket.
          let back = 0;
          for (const pocket of wheelOf(wheel).order) if (spec.pockets.includes(pocket)) back += spec.pays + 1;
          expect(betEdge(spec, rules), spec.id).toEqual(ratio(n - back, n));
          expect(winChance(spec, wheel)).toEqual(ratio(spec.pockets.length, n));
        }
      }
    }
  });

  it('prints the paytable of every table, one line per kind it books, in paytable order', () => {
    for (const p of RULE_PRESETS) {
      const kinds = kindFigures(p.rules);
      const layout = layoutFor(p.rules.wheel, p.rules.topLine);
      expect(kinds.map((k) => k.kind)).toEqual(KIND_ORDER.filter((k) => layout.bets.some((b) => b.kind === k)));
      for (const k of kinds) expect(k.count, `${p.id} ${k.kind}`).toBe(layout.bets.filter((b) => b.kind === k.kind).length);
    }
    const american = kindFigures(presetRules('strip-00'));
    expect(american.find((k) => k.kind === 'SPLIT')).toMatchObject({ pays: 17, covers: 2, count: 62, chance: ratio(1, 19), edge: ratio(1, 19) });
  });

  it('accounts for every outcome of an even-money bet, under every rule on every wheel', () => {
    for (const wheel of WHEEL_KINDS) {
      for (const [rule, choice] of [
        ['NONE', 'PRISON'],
        ['SURRENDER', 'PRISON'],
        ['LA_PARTAGE', 'PRISON'],
        ['EN_PRISON', 'HALF'],
        ['EN_PRISON', 'PRISON'],
      ] as const) {
        const f = evenMoneyFigures(wheel, rule, choice);
        const total = [f.win, f.lose, f.half, f.freed].reduce(addRatio);
        expect(total, `${wheel} ${rule} ${choice}`).toEqual(ratio(1, 1));
        // The edge is what the outcomes say it is: +1 on a win, −1 on a loss, −½ on a half, 0 freed.
        expect(f.perBet).toEqual(subRatio(addRatio(f.lose, mulRatio(f.half, ratio(1, 2))), f.win));
      }
    }
  });
});

/* ------------------------------------------------------------------ *
 * What a layout costs
 * ------------------------------------------------------------------ */

describe('what a layout costs', () => {
  it('charges a stake exactly its edge, and a half-back between cents the house’s way', () => {
    const rules = presetRules('french');
    const red = layoutFor('EUROPEAN').byId.get('red')!;
    expect(stakeExpectedLoss(red, $(100), rules)).toEqual(ratio($(100), 74));
    // 1001¢ on red under la partage: a 0 hands back 500¢, not 500½, so it costs 501¢ in 37.
    expect(stakeExpectedLoss(red, 1001, rules)).toEqual(ratio(501, 37));
    expect(compareRatio(stakeExpectedLoss(red, 1001, rules), ratio(1001, 74))).toBeGreaterThan(0);
    const prison = presetRules('monte-carlo');
    expect(stakeExpectedLoss(red, $(25), prison, 'PRISON')).toEqual(ratio($(25) * 19, 1369));
    expect(prisonStakeExpectedLoss(red, $(25), 'EUROPEAN')).toEqual(ratio($(25) * 19, 37));
    const straight = layoutFor('AMERICAN').byId.get('straight:17')!;
    expect(stakeExpectedLoss(straight, $(10), presetRules('strip-00'))).toEqual(ratio($(20), 38));
  });

  it('adds up a pattern, per spin and per hour at sixty spins', () => {
    const rules = presetRules('strip-00');
    const cost = layoutExpectedLoss(
      [
        { bet: 'red', amount: $(10) },
        { bet: 'five:0-00-1-2-3', amount: $(10) },
        { bet: 'no-such-bet', amount: $(10) },
      ],
      rules,
    );
    expect(cost.staked).toBe($(20));
    expect(cost.expectedLoss).toEqual(addRatio(ratio($(10) * 2, 38), ratio($(10) * 3, 38)));
    expect(cost.edge).toEqual(ratio(5, 76));
    expect(costPerHour([{ bet: 'red', amount: $(10) }], rules)).toEqual(ratio(60 * $(10) * 2, 38));
    expect(value(costPerHour([{ bet: 'red', amount: $(10) }], rules)) / 100).toBeCloseTo(31.58, 2);
    expect(layoutExpectedLoss([], rules).edge).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * A table's headline
 * ------------------------------------------------------------------ */

describe('a table’s headline', () => {
  it('names the best and worst bets at every preset', () => {
    const strip = tableHeadline(presetRules('strip-00'));
    expect(strip.standard).toEqual(ratio(1, 19));
    expect(strip.best.edge).toEqual(ratio(1, 19));
    expect(strip.worst).toEqual({ edge: ratio(3, 38), kinds: ['FIVE'] });
    expect(strip.best.kinds).not.toContain('FIVE');

    const salon = tableHeadline(presetRules('french'));
    expect(salon.best).toEqual({ edge: ratio(1, 74), kinds: ['RED', 'BLACK', 'ODD', 'EVEN', 'LOW', 'HIGH'] as BetKind[] });
    expect(salon.worst.edge).toEqual(ratio(1, 37));

    const sands = tableHeadline(presetRules('strip-000'));
    expect(same(sands.best.edge, sands.worst.edge)).toBe(true);
    expect(sands.best.edge).toEqual(ratio(1, 13));

    expect(tableHeadline(presetRules('monte-carlo'), 'PRISON').best.edge).toEqual(ratio(19, 1369));
    expect(tableHeadline(presetRules('monte-carlo'), 'HALF').best.edge).toEqual(ratio(1, 74));
    expect(tableHeadline(presetRules('atlantic-city')).best.edge).toEqual(ratio(1, 38));
  });

  it('reads the rail placard off the figures', () => {
    expect(RULE_PRESETS.map((p) => rulesShorthand(p.rules))).toEqual([
      '00 · $10 min · 5.26%',
      '000 · $15 min · 7.69%',
      '00 · $15 min · 5.26% · surrender',
      '0 · $25 min · 2.70%',
      '0 · $100 min · 2.70% · la partage',
      '0 · $25 min · 2.70% · en prison',
    ]);
    const split = { ...presetRules('strip-000'), topLine: 'MGM' as const, limits: { ...presetRules('strip-000').limits, minOutside: $(25) } };
    expect(rulesShorthand(split)).toBe('000 · $15/$25 min · 7.69% · five-number top line');
  });

  it('gathers a table’s figures in one call, with the prison comparison only where prison is dealt', () => {
    expect(tableFigures(presetRules('monte-carlo')).enPrison?.better).toBe('HALF');
    expect(tableFigures(presetRules('french')).enPrison).toBeNull();
    expect(tableFigures(presetRules('french')).evenMoney.perBet).toEqual(ratio(1, 74));
    expect(standardEdge('TRIPLE')).toEqual(ratio(1, 13));
    expect(pocketChance('AMERICAN')).toEqual(ratio(1, 38));
  });
});

/* ------------------------------------------------------------------ *
 * Call bets
 * ------------------------------------------------------------------ */

describe('call bets', () => {
  const returnsOn = (call: CallBet) => new Map(callFigures('EUROPEAN', call).returns.map((r) => [r.pocket, r.units]));

  it('returns what the rule sheets say, chip for chip', () => {
    const voisins = returnsOn({ kind: 'VOISINS' });
    expect(voisins.size).toBe(17);
    for (const [pocket, units] of voisins) expect(units, `Voisins on ${pocket}`).toBe([0, 2, 3].includes(pocket) ? 24 : 18);
    expect([...returnsOn({ kind: 'TIERS' }).values()].every((u) => u === 18)).toBe(true);
    const orphelins = returnsOn({ kind: 'ORPHELINS' });
    for (const [pocket, units] of orphelins) expect(units, `Orphelins on ${pocket}`).toBe([1, 17].includes(pocket) ? 36 : 18);
    const zero = returnsOn({ kind: 'JEU_ZERO' });
    for (const [pocket, units] of zero) expect(units, `Jeu zéro on ${pocket}`).toBe(pocket === 26 ? 36 : 18);
  });

  it('prices every call at the wheel’s own edge, because a call is only ordinary bets', () => {
    for (const call of [{ kind: 'VOISINS' }, { kind: 'TIERS' }, { kind: 'ORPHELINS' }, { kind: 'JEU_ZERO' }] as CallBet[]) {
      expect(callFigures('EUROPEAN', call).edge, call.kind).toEqual(ratio(1, 37));
    }
    expect(callFigures('AMERICAN', { kind: 'NEIGHBOURS', pocket: 0, each: 2 }).edge).toEqual(ratio(1, 19));
    expect(callFigures('TRIPLE', { kind: 'FINALE', digit: 0 }).edge).toEqual(ratio(1, 13));
    // And the pattern the call expands to costs the same, priced as a layout.
    const unit = $(5);
    const cost = layoutExpectedLoss(expandCall('EUROPEAN', { kind: 'VOISINS' }, unit), presetRules('european'));
    expect(cost.edge).toEqual(ratio(1, 37));
    expect(cost.staked).toBe(9 * unit);
  });

  it('refuses a call the table cannot take', () => {
    expect(() => callFigures('AMERICAN', { kind: 'VOISINS' })).toThrow();
  });
});
