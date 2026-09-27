/**
 * What a pointer on the felt means, in words and in light.
 *
 * `layout.ts` answers *which* bet a pointer is over. This file answers the two
 * questions a player asks next: what is it — its name, the numbers it covers,
 * what it pays and exactly what it costs — and which cells should light up to
 * show it. Both are pure, so the tooltip, the screen reader's sentence and the
 * light on the cloth are one description and cannot disagree.
 *
 * Every figure is the engine's exact one (`analysis.ts`): a bet covering n
 * pockets at p to 1 on a wheel of N loses (N − n(p + 1)) in N, with the zero
 * rules' halves and prisons priced in for the even-money boxes. Nothing here
 * rounds before the last step, and nothing here restates a number the engine
 * already knows.
 */

import { betEdge, callFigures, pctLabel, pocketCount, type Ratio } from '@/lib/engine/analysis';
import { callAvailable, expandCall, isEvenMoney, type Layout } from '@/lib/engine/bets';
import type { BetId, BetSpec, CallBet, Pocket, PrisonChoice, TableRules } from '@/lib/engine/types';
import { pocketLabel } from '@/lib/engine/wheel';

/* ------------------------------------------------------------------ *
 * Names
 * ------------------------------------------------------------------ */

const ORDINAL = ['1st', '2nd', '3rd'];

/**
 * What the felt calls a bet, in the dealer's words: "Split 17 / 20",
 * "Basket 0-00-2", "Six line 13-18", "2nd dozen", "Low 1-18". The catalogue's
 * own `name` is the rack card's; this is the one a player pointing at the
 * layout wants, with the slash that says "on the line between".
 */
export function betTitle(spec: BetSpec, courtesy = false): string {
  const labels = spec.pockets.map(pocketLabel);
  switch (spec.kind) {
    case 'STRAIGHT':
      return `Straight up ${labels[0]}`;
    case 'SPLIT':
      return `Split ${labels.join(' / ')}${courtesy ? ' · courtesy line' : ''}`;
    case 'STREET':
      return `Street ${labels.join('-')}`;
    case 'TRIO':
      return `Basket ${labels.join('-')}`;
    case 'CORNER':
      return `Corner ${labels.join('-')}`;
    case 'SIX_LINE':
      return `Six line ${labels[0]}-${labels[labels.length - 1]}`;
    case 'FIRST_FOUR':
      return `First four ${labels.join('-')}`;
    case 'FIVE':
      return `Five number ${labels.join('-')}`;
    case 'TOP_LINE':
      return `Top line ${labels.join('-')}`;
    case 'COLUMN': {
      const c = Number(spec.id.split(':')[1]);
      return `Column ${c} (2 to 1)`;
    }
    case 'DOZEN': {
      const d = Number(spec.id.split(':')[1]);
      return `${ORDINAL[d - 1]} dozen`;
    }
    case 'LOW':
      return 'Low 1-18';
    case 'HIGH':
      return 'High 19-36';
    case 'RED':
      return 'Red';
    case 'BLACK':
      return 'Black';
    case 'ODD':
      return 'Odd';
    case 'EVEN':
      return 'Even';
    case 'GREEN':
      return 'Green 0-00-000';
  }
}

/** A call bet's name the way the track prints it, with its size. */
export function callTitle(call: CallBet): string {
  switch (call.kind) {
    case 'VOISINS':
      return 'Voisins du Zéro';
    case 'TIERS':
      return 'Tiers du Cylindre';
    case 'ORPHELINS':
      return 'Orphelins';
    case 'JEU_ZERO':
      return 'Jeu Zéro';
    case 'NEIGHBOURS':
      return `Neighbours of ${pocketLabel(call.pocket)} (±${call.each})`;
    case 'FINALE':
      return `Finale ${call.digit}`;
  }
}

/* ------------------------------------------------------------------ *
 * The tooltip
 * ------------------------------------------------------------------ */

/** Everything the felt says about a bet or a call, one line at a time. */
export interface BetInfo {
  /** "Split 17 / 20". Printed in capitals by the tooltip. */
  title: string;
  /** The numbers it covers, in the order they should be shown. */
  pockets: readonly Pocket[];
  /** "Pays 17 to 1", or "9 chips" for a call. */
  pays: string;
  /** "wins 2 in 38 (5.26%)". */
  chance: string;
  /** "House edge 5.26%". */
  edge: string;
  /** The exact edge, for anything that wants to compare. */
  edgeRatio: Ratio;
  /** Anything else a player should know: a zero rule, the worst bet on the table, the courtesy line. */
  note: string | null;
  /** The whole thing as one sentence, for `aria-label` and a live region. */
  sentence: string;
}

function chanceLine(n: number, N: number): string {
  return `wins ${n} in ${N} (${pctLabel({ num: n, den: N })})`;
}

const ZERO_RULE_NOTE: Readonly<Record<TableRules['zeroRule'], string | null>> = {
  NONE: null,
  SURRENDER: 'Half back on a 0 or 00 (surrender)',
  LA_PARTAGE: 'Half back on a 0 (la partage)',
  EN_PRISON: 'On a 0: half back, or held en prison for one spin',
};

/**
 * The tooltip for one bet, priced under these rules. `choice` is the seat's en
 * prison answer, which is the one thing besides the table that changes what an
 * even-money bet costs.
 */
export function describeBet(
  spec: BetSpec,
  rules: TableRules,
  options: { courtesy?: boolean; choice?: PrisonChoice } = {},
): BetInfo {
  const N = pocketCount(rules.wheel);
  const edgeRatio = betEdge(spec, rules, options.choice ?? 'PRISON');
  const title = betTitle(spec, options.courtesy);
  const pays = `Pays ${spec.pays} to 1`;
  const chance = chanceLine(spec.pockets.length, N);
  const edge = `House edge ${pctLabel(edgeRatio)}`;

  let note: string | null = null;
  if (isEvenMoney(spec.kind)) note = ZERO_RULE_NOTE[rules.zeroRule];
  // Every other bet returns 36 units in N; this one returns 35, which is the
  // whole of why it costs more.
  else if (spec.kind === 'FIVE') note = 'The dearest bet on the table: priced one pocket short of every other bet';
  else if (options.courtesy) note = 'The 0 / 00 split, bet from the foot of the table';

  const covers = spec.pockets.length > 6 ? `${spec.pockets.length} numbers` : spec.pockets.map(pocketLabel).join(', ');
  const sentence = `${title}: covers ${covers}. ${pays}, ${chance}. ${edge}.${note ? ` ${note}.` : ''}`;
  return { title, pockets: spec.pockets, pays, chance, edge, edgeRatio, note, sentence };
}

/**
 * The tooltip for a call bet on the racetrack. A call is a bundle of ordinary
 * bets, so its edge is the wheel's own; what is worth saying is how many chips
 * it takes and which numbers it covers.
 */
export function describeCall(call: CallBet, rules: TableRules): BetInfo | null {
  if (!callAvailable(rules.wheel, call)) return null;
  const f = callFigures(rules.wheel, call);
  const N = pocketCount(rules.wheel);
  const title = callTitle(call);
  const pays = `${f.units} chip${f.units === 1 ? '' : 's'}`;
  const chance = chanceLine(f.pockets.length, N);
  const edge = `House edge ${pctLabel(f.edge)}`;
  const note = call.kind === 'NEIGHBOURS' ? null : 'Placed on the layout chip by chip, as a dealer would';
  const sentence = `${title}: ${pays} on ${f.pockets.length} numbers. ${chance[0].toUpperCase()}${chance.slice(1)}. ${edge}.`;
  return { title, pockets: f.pockets, pays, chance, edge, edgeRatio: f.edge, note, sentence };
}

/* ------------------------------------------------------------------ *
 * Light
 * ------------------------------------------------------------------ */

/**
 * Which parts of the layout a set of bets lights.
 *
 * An inside bet lights its numbers at full strength, because those cells are
 * the bet. An outside bet lights its own printed box at full strength and the
 * twelve or eighteen numbers it covers faintly — the box is what the pointer
 * is on, the numbers are what it means, and lighting eighteen cells as hard as
 * one would drown the box.
 */
export interface LightSets {
  full: ReadonlySet<Pocket>;
  faint: ReadonlySet<Pocket>;
  boxes: ReadonlySet<BetId>;
}

export const NO_LIGHT: LightSets = { full: new Set(), faint: new Set(), boxes: new Set() };

export function lightSets(layout: Layout, bets: readonly BetId[]): LightSets {
  if (bets.length === 0) return NO_LIGHT;
  const full = new Set<Pocket>();
  const faint = new Set<Pocket>();
  const boxes = new Set<BetId>();
  for (const id of bets) {
    const spec = layout.byId.get(id);
    if (!spec) continue;
    if (spec.inside) for (const p of spec.pockets) full.add(p);
    else {
      boxes.add(spec.id);
      for (const p of spec.pockets) faint.add(p);
    }
  }
  for (const p of full) faint.delete(p);
  return { full, faint, boxes };
}

/** The bets a call places, as ids: what to light for a racetrack hover. */
export function callBets(call: CallBet, rules: TableRules): BetId[] {
  if (!callAvailable(rules.wheel, call)) return [];
  return expandCall(rules.wheel, call, 1).map((p) => p.bet);
}
