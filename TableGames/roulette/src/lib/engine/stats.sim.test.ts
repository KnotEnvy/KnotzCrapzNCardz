/**
 * The measurements.
 *
 * `analysis.ts` says exactly what every bet is worth. This spins the wheel —
 * a million times at the default table, and a few hundred thousand at every
 * other one, through the same exported actions the buttons call: re-bet,
 * launch, no more bets, settle, lift the dolly — and checks that what comes
 * out is that game.
 *
 * It catches the class of bug the unit tests cannot: rules that are each
 * right and together wrong. A wheel whose draw favours one pocket, a zero
 * rule that fires on the dozens, a freed prisoner that is quietly paid, an
 * expected loss charged twice for a stake that rides again — none of those
 * breaks a single-spin assertion, and every one of them moves a number here.
 *
 *     pnpm run test:stats
 *
 * ## On tolerances
 *
 * Every band below is computed from the run, not chosen. A house edge is a
 * mean, and its standard error is the per-spin standard deviation over the
 * square root of the spins — which this suite measures as it goes, rather
 * than asserting a tolerance that happened to pass on the seeds it was
 * written against. The blackjack suite learned that from its Bust It test,
 * which passed twice by luck at a band a third of its real width.
 *
 * The edges are held at three standard errors. The per-pocket frequencies are
 * binomial, their bands exact, and there are thirty-eight of them, so they are
 * held at four: at three, one of thirty-eight honest measurements would fall
 * outside its band about one run in ten, and a seeded suite that fails by
 * chance fails every time. The chi-square over all the pockets is held at the
 * same four standard deviations, through the Wilson–Hilferty cube-root
 * approximation to its distribution.
 *
 * The frequencies are the tight part: a million spins pin each pocket to
 * within about a sixteenth of a point. The edges are the loose part, and have
 * to be — a straight-up's standard deviation is nearly six units, so a
 * million spins measure its edge to a point and three quarters either way.
 */

import { describe, expect, it } from 'vitest';
import { betEdge, betEdgePerAction, percent, pocketCount, type Ratio } from './analysis';
import { layoutFor } from './bets';
import { dollars } from './money';
import { createRng } from './rng';
import { presetRules } from './rules';
import { closeBets, createTable, freeStake, launch, nextRound, rebet, rebuy, setPrisonChoice, settle, takeBack, type ActionResult } from './table';
import type { Placement, PrisonChoice, SeatId, TableRules, TableState } from './types';
import { pocketLabel, wheelOf } from './wheel';

/** A running mean and variance, for bands computed from the run. */
class Tally {
  n = 0;
  sum = 0;
  sumSq = 0;
  add(x: number): void {
    this.n++;
    this.sum += x;
    this.sumSq += x * x;
  }
  get mean(): number {
    return this.n === 0 ? 0 : this.sum / this.n;
  }
  get stderr(): number {
    if (this.n < 2) return 0;
    const variance = Math.max(0, this.sumSq / this.n - this.mean * this.mean);
    return Math.sqrt(variance / this.n);
  }
}

function must(res: ActionResult): TableState {
  if (!res.ok) throw new Error(res.reason);
  return res.table;
}

interface SeatPlan {
  choice: PrisonChoice;
  bets: Placement[];
}

interface Measurement {
  rules: TableRules;
  spins: number;
  counts: number[];
  /** Per spin, per seat and bet: the bet's net over its stake, a prisoner's spin included. */
  byBet: Map<string, Tally>;
  /** Units wagered on each seat's bet, prison rides included: the per-action denominator. */
  action: Map<string, number>;
  /** Per spin, per seat: (net + expected loss) over the seat's pattern. */
  luck: Map<SeatId, Tally>;
}

const TOP_UP_BELOW = dollars(100_000);
const TOP_UP = dollars(1_000_000);

/**
 * Spin `spins` times with each seat betting its pattern every spin, and
 * measure.
 *
 * The pattern is held level, the way a player who "lets it ride" does not: a
 * winner that stayed up is left alone, a loser is put back, and a freed
 * prisoner that joined a live stake has the excess taken back — so every spin
 * has exactly one pattern's worth of new risk on it. The bankroll is topped
 * up rather than allowed to run out, because a run that stops when a seat
 * goes broke is biased toward losing streaks.
 */
function measure(rules: TableRules, plans: Partial<Record<SeatId, SeatPlan>>, spins: number, seed: string): Measurement {
  const rng = createRng(seed);
  const seats = Object.keys(plans) as SeatId[];
  let t = createTable(rules, { seats: seats.length, bankroll: TOP_UP });
  for (const id of seats) t = must(setPrisonChoice(t, id, plans[id]!.choice));

  const unit = new Map<string, number>();
  const pattern = new Map<SeatId, number>();
  const m: Measurement = { rules, spins, counts: [], byBet: new Map(), action: new Map(), luck: new Map() };
  for (const id of seats) {
    for (const p of plans[id]!.bets) {
      unit.set(`${id} ${p.bet}`, p.amount);
      m.byBet.set(`${id} ${p.bet}`, new Tally());
      m.action.set(`${id} ${p.bet}`, 0);
    }
    pattern.set(id, plans[id]!.bets.reduce((n, p) => n + p.amount, 0));
    m.luck.set(id, new Tally());
  }

  const net = new Map<string, number>();
  for (let i = 0; i < spins; i++) {
    for (const id of seats) {
      if (t.seats.find((s) => s.id === id)!.bankroll < TOP_UP_BELOW) t = must(rebuy(t, id, TOP_UP));
      for (const p of plans[id]!.bets) {
        const over = freeStake(t, id, p.bet) - p.amount;
        if (over > 0) t = must(takeBack(t, id, [{ bet: p.bet, amount: over }]));
      }
      const res = rebet(t, id, plans[id]!.bets);
      if (res.ok) t = res.table;
      else if (res.reason !== 'Those bets are already down.') throw new Error(res.reason);
    }

    t = must(closeBets(must(launch(t, rng))));
    const out = settle(t);
    t = must(nextRound(out.table));

    for (const k of net.keys()) net.set(k, 0);
    for (const s of out.sequence) {
      const k = `${s.seat} ${s.bet}`;
      net.set(k, (net.get(k) ?? 0) + s.net);
      m.action.set(k, (m.action.get(k) ?? 0) + s.amount / unit.get(k)!);
    }
    for (const [k, tally] of m.byBet) tally.add((net.get(k) ?? 0) / unit.get(k)!);
    for (const r of out.record!.seats) m.luck.get(r.seat)!.add((r.net + r.expectedLoss) / pattern.get(r.seat)!);
  }
  m.counts = t.counts;
  return m;
}

const rows: string[] = [];

/** A mean held against its exact value, within a band computed from the run. */
function edgeWithin(label: string, measuredPct: number, exactPct: number, stderrPct: number, sigmas = 3): void {
  const band = sigmas * stderrPct;
  rows.push(
    `  ${label.padEnd(46)} measured ${measuredPct.toFixed(3).padStart(7)}%   exact ${exactPct.toFixed(3).padStart(7)}%   ±${band.toFixed(3)} (${sigmas}σ)`,
  );
  expect(Math.abs(measuredPct - exactPct), `${label}: measured ${measuredPct}, exact ${exactPct}, band ${band}`).toBeLessThanOrEqual(band);
}

/** A frequency held against its exact probability, within a binomial band. */
function frequencyWithin(label: string, count: number, n: number, p: number, sigmas = 4): void {
  const measured = count / n;
  const band = sigmas * Math.sqrt((p * (1 - p)) / n);
  rows.push(
    `  ${label.padEnd(46)} measured ${(measured * 100).toFixed(4).padStart(8)}%  exact ${(p * 100).toFixed(4).padStart(8)}%   ±${(band * 100).toFixed(4)} (${sigmas}σ)`,
  );
  expect(Math.abs(measured - p), `${label}: ${count} in ${n} against p = ${p}`).toBeLessThanOrEqual(band);
}

/**
 * Pearson's chi-square over every pocket on the wheel, against a bound four
 * standard deviations out on its distribution (Wilson–Hilferty: the cube root
 * of χ²/k is close to normal with mean 1 − 2/9k and variance 2/9k).
 */
function uniformWithin(label: string, m: Measurement, sigmas = 4): void {
  const pockets = wheelOf(m.rules.wheel).order;
  const expected = m.spins / pockets.length;
  const chi = pockets.reduce((x, p) => x + (m.counts[p] - expected) ** 2 / expected, 0);
  const k = pockets.length - 1;
  const bound = k * (1 - 2 / (9 * k) + sigmas * Math.sqrt(2 / (9 * k))) ** 3;
  rows.push(`  ${label.padEnd(46)} χ² ${chi.toFixed(1).padStart(6)} on ${k} df            below ${bound.toFixed(1)} (${sigmas}σ)`);
  expect(m.counts.reduce((n, c) => n + c, 0)).toBe(m.spins);
  expect(chi, `${label}: χ² ${chi} on ${k} degrees of freedom`).toBeLessThanOrEqual(bound);
}

/** A seat's bet: its measured edge per unit staked against the exact one. */
function betEdgeWithin(label: string, m: Measurement, seat: SeatId, bet: string, exact: Ratio): void {
  const tally = m.byBet.get(`${seat} ${bet}`)!;
  edgeWithin(label, -tally.mean * 100, percent(exact), tally.stderr * 100);
}

/** The seat's luck — net plus the expected loss the settlement charged — has mean zero. */
function luckWithin(label: string, m: Measurement, seat: SeatId): void {
  const tally = m.luck.get(seat)!;
  edgeWithin(label, tally.mean * 100, 0, tally.stderr * 100);
}

function specOf(rules: TableRules, bet: string) {
  return layoutFor(rules.wheel, rules.topLine).byId.get(bet)!;
}

/** Evaluated once, when the first test that needs it runs. */
function lazily<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= make());
}

/* ------------------------------------------------------------------ *
 * The default table, a million spins
 * ------------------------------------------------------------------ */

describe('the Strip double-zero table, spun a million times', () => {
  const SPINS = 1_000_000;
  const rules = presetRules('strip-00');
  const $10 = dollars(10);
  const BETS = ['straight:17', 'split:0-00', 'five:0-00-1-2-3', 'dozen:2', 'red'];
  const m = lazily(() => measure(rules, { S1: { choice: 'PRISON', bets: BETS.map((bet) => ({ bet, amount: $10 })) } }, SPINS, 'roulette'));

  it('brings up every pocket at its exact frequency', () => {
    const run = m();
    for (const p of wheelOf('AMERICAN').order) {
      frequencyWithin(`Pocket ${pocketLabel(p)}`, run.counts[p], SPINS, 1 / pocketCount('AMERICAN'));
    }
    uniformWithin('Every pocket together', run);
  });

  it('loses the exact edge on each kind of bet', () => {
    const run = m();
    betEdgeWithin('Straight up 17 (35 to 1)', run, 'S1', 'straight:17', betEdge(specOf(rules, 'straight:17'), rules));
    betEdgeWithin('Split 0-00 (17 to 1)', run, 'S1', 'split:0-00', betEdge(specOf(rules, 'split:0-00'), rules));
    betEdgeWithin('Five number 0-00-1-2-3 (6 to 1)', run, 'S1', 'five:0-00-1-2-3', betEdge(specOf(rules, 'five:0-00-1-2-3'), rules));
    betEdgeWithin('2nd 12 (2 to 1)', run, 'S1', 'dozen:2', betEdge(specOf(rules, 'dozen:2'), rules));
    betEdgeWithin('Red (even money)', run, 'S1', 'red', betEdge(specOf(rules, 'red'), rules));
  });

  it('charges an expected loss that leaves the seat’s luck at mean zero', () => {
    luckWithin('Luck: net + expected loss, per unit staked', m(), 'S1');
  });
});

/* ------------------------------------------------------------------ *
 * The other tables
 * ------------------------------------------------------------------ */

describe('the other tables', () => {
  it('Sands triple zero: the top line and the green box at 7.69%', () => {
    const rules = presetRules('strip-000');
    const $15 = dollars(15);
    const run = measure(
      rules,
      { S1: { choice: 'PRISON', bets: ['top-line:0-00-000-1-2-3', 'green'].map((bet) => ({ bet, amount: $15 })) } },
      300_000,
      'roulette: sands',
    );
    uniformWithin('Triple zero: every pocket', run);
    betEdgeWithin('Triple zero: top line 0-00-000-1-2-3 (5 to 1)', run, 'S1', 'top-line:0-00-000-1-2-3', betEdge(specOf(rules, 'top-line:0-00-000-1-2-3'), rules));
    betEdgeWithin('Triple zero: green (11 to 1)', run, 'S1', 'green', betEdge(specOf(rules, 'green'), rules));
    luckWithin('Triple zero: luck', run, 'S1');
  });

  it('MGM triple zero: the five-number line at 10.26%', () => {
    const rules: TableRules = { ...presetRules('strip-000'), topLine: 'MGM' };
    const run = measure(rules, { S1: { choice: 'PRISON', bets: [{ bet: 'five:0-00-1-2-3', amount: dollars(15) }] } }, 200_000, 'roulette: mgm');
    uniformWithin('MGM triple zero: every pocket', run);
    betEdgeWithin('MGM triple zero: five number (6 to 1)', run, 'S1', 'five:0-00-1-2-3', betEdge(specOf(rules, 'five:0-00-1-2-3'), rules));
    luckWithin('MGM triple zero: luck', run, 'S1');
  });

  it('Atlantic City: surrender halves the even-money edge to 2.63%', () => {
    const rules = presetRules('atlantic-city');
    const run = measure(rules, { S1: { choice: 'PRISON', bets: [{ bet: 'red', amount: dollars(15) }] } }, 300_000, 'roulette: atlantic city');
    uniformWithin('Atlantic City: every pocket', run);
    betEdgeWithin('Atlantic City: red, surrender', run, 'S1', 'red', betEdge(specOf(rules, 'red'), rules));
    luckWithin('Atlantic City: luck', run, 'S1');
  });

  it('single zero: 2.70% on even money with no zero rule', () => {
    const rules = presetRules('european');
    const run = measure(rules, { S1: { choice: 'PRISON', bets: [{ bet: 'red', amount: dollars(25) }] } }, 300_000, 'roulette: european');
    uniformWithin('Single zero: every pocket', run);
    betEdgeWithin('Single zero: red', run, 'S1', 'red', betEdge(specOf(rules, 'red'), rules));
    luckWithin('Single zero: luck', run, 'S1');
  });

  it('the salon: la partage at 1.35%', () => {
    const rules = presetRules('french');
    const run = measure(rules, { S1: { choice: 'PRISON', bets: [{ bet: 'red', amount: dollars(100) }] } }, 300_000, 'roulette: salon');
    uniformWithin('La partage: every pocket', run);
    betEdgeWithin('La partage: red', run, 'S1', 'red', betEdge(specOf(rules, 'red'), rules));
    luckWithin('La partage: luck', run, 'S1');
  });

  /*
   * The one measurement where the expected-loss attribution is not trivial.
   * The prison seat's stake is charged 19/1369 when it rides free, and the
   * prison stake nothing when it rides again; the measured luck having mean
   * zero is the proof that the two together charge exactly what en prison
   * costs.
   */
  it('Monte Carlo: en prison at 1.388% per bet and 1.351% per unit wagered, and half back at 1.351%', () => {
    const rules = presetRules('monte-carlo');
    const $25 = dollars(25);
    const run = measure(
      rules,
      {
        S1: { choice: 'PRISON', bets: [{ bet: 'red', amount: $25 }] },
        S2: { choice: 'HALF', bets: [{ bet: 'red', amount: $25 }] },
      },
      300_000,
      'roulette: monte carlo',
    );
    const red = specOf(rules, 'red');
    uniformWithin('En prison: every pocket', run);
    betEdgeWithin('En prison: red, prison, per initial bet', run, 'S1', 'red', betEdge(red, rules, 'PRISON'));
    const prison = run.byBet.get('S1 red')!;
    const action = run.action.get('S1 red')!;
    edgeWithin(
      'En prison: red, prison, per unit wagered',
      (-prison.sum / action) * 100,
      percent(betEdgePerAction(red, rules, 'PRISON')),
      (prison.stderr * 100 * prison.n) / action,
    );
    betEdgeWithin('En prison: red, half back', run, 'S2', 'red', betEdge(red, rules, 'HALF'));
    luckWithin('En prison: luck, prison', run, 'S1');
    luckWithin('En prison: luck, half back', run, 'S2');
  });
});

describe('summary', () => {
  it('prints every measurement against its exact figure', () => {
    console.log(['', '  Knotz Roulette — measured against exact:', '', ...rows, ''].join('\n'));
    expect(rows.length).toBeGreaterThan(0);
  });
});
