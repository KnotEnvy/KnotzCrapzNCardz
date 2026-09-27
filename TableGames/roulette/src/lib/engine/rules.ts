/**
 * House rules, and what they cost.
 *
 * The playing rules of roulette do not vary — every table pays thirty-five to
 * one on a number — so a rule set is a wheel, what that wheel's greens do to
 * the even-money bets, the triple-zero table's top line, whether bets stay
 * open while the ball is on the track, and the limits. The presets are six
 * real tables, from the Strip's double-zero game to a salon's single zero,
 * because the lesson is the same one the card tables teach: the same game,
 * dealt the same way, costs very different amounts depending on what is
 * printed in the corner of the felt.
 *
 * Every figure the setup screen shows is read from `analysis.ts`, which
 * computes it exactly. Nothing here carries a number of its own — not even
 * the notes, which say what a table does rather than what it costs.
 */

import {
  enPrisonComparison,
  evenMoneyFigures,
  kindFigures,
  pctLabel,
  tableHeadline,
  type EvenMoneyFigures,
  type Headline,
  type KindFigures,
} from './analysis';
import { isEvenMoney } from './bets';
import { dollars, fmt } from './money';
import { WHEEL_KINDS, type BetKind, type PrisonChoice, type TableLimits, type TableRules, type WheelKind } from './types';

/* ------------------------------------------------------------------ *
 * Presets
 * ------------------------------------------------------------------ */

/**
 * Limits in the shape a Strip table posts them: a minimum that the inside
 * bets meet together and each outside bet meets alone, a straight-up maximum
 * the other inside bets scale from, and a cap on each outside box.
 */
function limits(chip: number, min: number, straight: number, evenMoney: number, dozenColumn: number): TableLimits {
  return {
    minChip: dollars(chip),
    minInside: dollars(min),
    minOutside: dollars(min),
    maxStraight: dollars(straight),
    maxEvenMoney: dollars(evenMoney),
    maxDozenColumn: dollars(dozenColumn),
  };
}

export interface RulePreset {
  id: string;
  name: string;
  /** One line on what makes it what it is. */
  note: string;
  rules: TableRules;
}

export const RULE_PRESETS: readonly RulePreset[] = [
  {
    id: 'strip-00',
    name: 'Las Vegas Strip, double zero',
    note: 'The Vegas classic: a 0 and a 00, and every bet on the outside lost in full on either.',
    rules: { wheel: 'AMERICAN', zeroRule: 'NONE', topLine: 'SANDS', lateBets: true, limits: limits(1, 10, 500, 5_000, 2_500) },
  },
  {
    id: 'strip-000',
    name: 'Las Vegas Strip, triple zero',
    note: 'Sands Roulette: a third green, the house logo, with a six-number top line and a green box.',
    rules: { wheel: 'TRIPLE', zeroRule: 'NONE', topLine: 'SANDS', lateBets: true, limits: limits(1, 15, 500, 5_000, 2_500) },
  },
  {
    id: 'atlantic-city',
    name: 'Atlantic City, double zero, surrender',
    note: 'The New Jersey option: a 0 or 00 takes only half of each even-money bet.',
    rules: { wheel: 'AMERICAN', zeroRule: 'SURRENDER', topLine: 'SANDS', lateBets: true, limits: limits(1, 15, 500, 5_000, 2_500) },
  },
  {
    id: 'european',
    name: 'Single zero',
    note: 'One green pocket and no zero rule: the even-money bets lose in full on the 0.',
    rules: { wheel: 'EUROPEAN', zeroRule: 'NONE', topLine: 'SANDS', lateBets: true, limits: limits(1, 25, 1_000, 10_000, 5_000) },
  },
  {
    id: 'french',
    name: 'High-limit salon, single zero, la partage',
    note: 'The European game the Strip deals in its salons: half of each even-money bet comes back on a 0.',
    rules: { wheel: 'EUROPEAN', zeroRule: 'LA_PARTAGE', topLine: 'SANDS', lateBets: true, limits: limits(5, 100, 2_500, 25_000, 12_500) },
  },
  {
    id: 'monte-carlo',
    name: 'Single zero, en prison',
    note: 'On a 0 each player chooses: half back, or the whole even-money stake held in prison for one more spin.',
    rules: { wheel: 'EUROPEAN', zeroRule: 'EN_PRISON', topLine: 'SANDS', lateBets: true, limits: limits(1, 25, 1_000, 10_000, 5_000) },
  },
];

export const DEFAULT_PRESET = 'strip-00';

function copyRules(rules: TableRules): TableRules {
  return { ...rules, limits: { ...rules.limits } };
}

export function presetById(id: string): RulePreset {
  return RULE_PRESETS.find((p) => p.id === id) ?? RULE_PRESETS.find((p) => p.id === DEFAULT_PRESET)!;
}

/** A fresh copy of the default table's rules, safe to change. */
export function defaultRules(): TableRules {
  return copyRules(presetById(DEFAULT_PRESET).rules);
}

/** A fresh copy of a preset's rules, safe to change. */
export function presetRules(id: string): TableRules {
  return copyRules(presetById(id).rules);
}

/**
 * Which preset a rule set is, if any: the wheel, the zero rule and — on a
 * triple-zero wheel — the top line. Limits are not part of the match, because
 * every table's limits are adjustable and a $25 Strip table is still a Strip
 * table.
 */
export function matchingPreset(rules: TableRules): RulePreset | null {
  return (
    RULE_PRESETS.find(
      (p) =>
        p.rules.wheel === rules.wheel &&
        p.rules.zeroRule === rules.zeroRule &&
        (rules.wheel !== 'TRIPLE' || p.rules.topLine === rules.topLine),
    ) ?? null
  );
}

/* ------------------------------------------------------------------ *
 * Maximums
 * ------------------------------------------------------------------ */

/**
 * How many straight-up maximums each kind may carry: the numbers it covers.
 *
 * The European progressive maximum. A split may carry twice the straight-up
 * maximum and a six line six times, so the most any one number can pay is the
 * same whichever way it is bet — $17,500 on a $500 table, straight up or as
 * a $1,000 split. The green box covers three numbers and scales with them;
 * the even-money boxes and the dozens and columns have caps of their own.
 */
export const STRAIGHT_MULTIPLE: Readonly<Partial<Record<BetKind, number>>> = {
  STRAIGHT: 1,
  SPLIT: 2,
  STREET: 3,
  TRIO: 3,
  CORNER: 4,
  FIRST_FOUR: 4,
  FIVE: 5,
  TOP_LINE: 6,
  SIX_LINE: 6,
  GREEN: 3,
};

/** The most one stake of this kind may be, in cents. */
export function maxStakeFor(limits: TableLimits, kind: BetKind): number {
  if (kind === 'COLUMN' || kind === 'DOZEN') return limits.maxDozenColumn;
  if (isEvenMoney(kind)) return limits.maxEvenMoney;
  return limits.maxStraight * (STRAIGHT_MULTIPLE[kind] ?? 1);
}

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

/** No limit on this table goes above a million dollars: every payout stays an exact integer. */
export const LIMIT_CEILING = dollars(1_000_000);

/**
 * What is wrong with a rule set, as a sentence the setup screen can show — or
 * null when it can be dealt.
 *
 * Two kinds of wrong. A zero rule on a wheel whose regulator never wrote it:
 * surrender is New Jersey's option for the double-zero wheel, and la partage
 * and en prison are the single-zero game's. And limits that no bet could
 * meet: a minimum that is not a whole number of wheel chips, a maximum below
 * the minimum it has to sit above. `setRules` refuses with exactly this
 * sentence, and a saved session carrying rules that fail it is not dealt on.
 */
export function validateRules(rules: TableRules): string | null {
  if (!rules || typeof rules !== 'object') return 'Those are not table rules.';
  if (!WHEEL_KINDS.includes(rules.wheel)) return 'That is not a wheel this table deals.';
  if (!['NONE', 'SURRENDER', 'LA_PARTAGE', 'EN_PRISON'].includes(rules.zeroRule)) return 'That is not a zero rule.';
  if (rules.topLine !== 'SANDS' && rules.topLine !== 'MGM') return 'That is not a top line.';
  if (typeof rules.lateBets !== 'boolean') return 'Late betting has to be on or off.';
  if (rules.zeroRule === 'SURRENDER' && rules.wheel !== 'AMERICAN') {
    return 'Surrender is the Atlantic City rule for the double-zero wheel.';
  }
  if (rules.zeroRule === 'LA_PARTAGE' && rules.wheel !== 'EUROPEAN') return 'La partage is dealt on the single-zero wheel only.';
  if (rules.zeroRule === 'EN_PRISON' && rules.wheel !== 'EUROPEAN') return 'En prison is dealt on the single-zero wheel only.';

  const l = rules.limits;
  if (!l || typeof l !== 'object') return 'The table needs its limits.';
  const amounts = [l.minChip, l.minInside, l.minOutside, l.maxStraight, l.maxEvenMoney, l.maxDozenColumn];
  if (!amounts.every((a) => Number.isInteger(a) && a > 0)) return 'Every limit has to be a positive amount.';
  if (!amounts.every((a) => a <= LIMIT_CEILING)) return `No limit on this table goes above ${fmt(LIMIT_CEILING)}.`;
  if (!amounts.every((a) => a % l.minChip === 0)) {
    return `Every limit has to be a whole number of ${fmt(l.minChip)} wheel chips.`;
  }
  if (l.maxEvenMoney < l.minOutside) return 'The even-money maximum is below the outside minimum.';
  if (l.maxDozenColumn < l.minOutside) return 'The dozen and column maximum is below the outside minimum.';
  if (rules.wheel === 'TRIPLE' && maxStakeFor(l, 'GREEN') < l.minOutside) {
    return 'The green box’s maximum is below the outside minimum.';
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * What a table costs
 * ------------------------------------------------------------------ */

export interface TableFigures {
  /** The wheel's edge, and the best and worst bets on the table. */
  headline: Headline;
  /** The even-money boxes under the table's zero rule, for the seat's en prison answer. */
  evenMoney: EvenMoneyFigures;
  /** Under en prison, both answers side by side; null at any other table. */
  enPrison: { half: EvenMoneyFigures; prison: EvenMoneyFigures; better: PrisonChoice } | null;
  /** The paytable, one line per kind the layout books. */
  kinds: KindFigures[];
}

/**
 * Every figure for a rule set, exactly, and cheaply.
 *
 * A few dozen integer multiplications over a memoised catalogue, so it is safe
 * to call during render, and the setup screen does, on every click.
 */
export function tableFigures(rules: TableRules, choice: PrisonChoice = 'PRISON'): TableFigures {
  return {
    headline: tableHeadline(rules, choice),
    evenMoney: evenMoneyFigures(rules.wheel, rules.zeroRule, choice),
    enPrison: rules.zeroRule === 'EN_PRISON' ? enPrisonComparison(rules.wheel) : null,
    kinds: kindFigures(rules, choice),
  };
}

const WHEEL_LABEL: Readonly<Record<WheelKind, string>> = { AMERICAN: '00', EUROPEAN: '0', TRIPLE: '000' };

/**
 * `00 · $10 min · 5.26%` — the placard on the rail, in one line.
 *
 * The wheel as its greens, the minimum (inside and outside apart only when
 * they differ), the wheel's own edge, and whatever the table does that the
 * Strip's standard game does not: its zero rule, or MGM's five-number top
 * line on a triple-zero wheel.
 */
export function rulesShorthand(rules: TableRules): string {
  const { minInside, minOutside } = rules.limits;
  const min = minInside === minOutside ? `${fmt(minInside)} min` : `${fmt(minInside)}/${fmt(minOutside)} min`;
  const parts = [WHEEL_LABEL[rules.wheel], min, pctLabel(tableHeadline(rules).standard)];
  if (rules.zeroRule === 'SURRENDER') parts.push('surrender');
  if (rules.zeroRule === 'LA_PARTAGE') parts.push('la partage');
  if (rules.zeroRule === 'EN_PRISON') parts.push('en prison');
  if (rules.wheel === 'TRIPLE' && rules.topLine === 'MGM') parts.push('five-number top line');
  return parts.join(' · ');
}
