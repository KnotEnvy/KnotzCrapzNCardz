'use client';

/**
 * The three dialogs: the house rules (every preset a real table, every figure
 * exact), the bets and what they pay, and how to play.
 */

import * as React from 'react';
import { Button, Modal, Segmented, cn } from '@/components/ui/primitives';
import { WHEEL_CHIP_NAMES } from '@/components/table/Chip';
import { enPrisonComparison, kindFigures, pctLabel, tableHeadline } from '@/lib/engine/analysis';
import { fmt } from '@/lib/engine/money';
import { RULE_PRESETS, presetById, rulesShorthand } from '@/lib/engine/rules';
import { DEFAULT_BANKROLL } from '@/lib/engine/table';
import type { CallBet, PrisonChoice, TableRules } from '@/lib/engine/types';
import { callAvailable, callName, callPockets, callUnits } from '@/lib/engine/bets';
import { useGame } from '@/lib/store/useGame';

export function Dialogs() {
  const dialog = useGame((s) => s.dialog);
  const close = () => useGame.getState().openDialog(null);
  return (
    <>
      <Modal open={dialog === 'rules'} onClose={close} title="House rules" subtitle="Six real tables. Change between spins." wide>
        <RulesDialog />
      </Modal>
      <Modal open={dialog === 'bets'} onClose={close} title="Bets and payouts" subtitle="Every figure is exact, not estimated." wide>
        <BetsDialog />
      </Modal>
      <Modal open={dialog === 'help'} onClose={close} title="How to play">
        <HelpDialog />
      </Modal>
    </>
  );
}

function RulesDialog() {
  const table = useGame((s) => s.table);
  const presetId = useGame((s) => s.prefs.presetId);
  const stage = useGame((s) => s.stage);
  const seed = useGame((s) => s.seed);
  const s = useGame.getState();
  const between = table.phase === 'BETTING' && stage === 'IDLE';

  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-2">
        {RULE_PRESETS.map((p) => {
          const h = tableHeadline(p.rules);
          const on = p.id === presetId;
          return (
            <button
              key={p.id}
              type="button"
              disabled={!between}
              onClick={() => s.applyRules(p.rules, p.id)}
              className={cn(
                'rounded-lg border p-3 text-left transition-colors disabled:opacity-50',
                on ? 'border-brass-400/70 bg-brass-500/10' : 'border-white/10 hover:border-white/25 hover:bg-white/4',
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className={cn('font-display tracking-wider uppercase', on ? 'text-brass-300' : 'text-pit-100')}>{p.name}</span>
                <span className="font-mono text-xs text-pit-300">{pctLabel(h.best.edge)}</span>
              </div>
              <p className="mt-1 text-xs leading-snug text-pit-400">{p.note}</p>
              <p className="mt-1 font-mono text-[11px] text-pit-500">{rulesShorthand(p.rules)}</p>
            </button>
          );
        })}
      </div>

      <LateBets rules={table.rules} disabled={!between} presetId={presetId} />

      <div>
        <h4 className="mb-2 font-display text-xs tracking-[0.18em] text-pit-400 uppercase">Seats</h4>
        <div className="space-y-2">
          {table.seats.map((seat, i) => (
            <div key={seat.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-white/8 px-3 py-2">
              <span className="h-3 w-3 rounded-full" style={{ background: `var(--seat-${seat.colour + 1})` }} />
              <input
                aria-label={`Name of seat ${i + 1}`}
                className="w-28 rounded bg-pit-800 px-2 py-1 text-xs"
                key={`${seed}-${seat.id}`}
                defaultValue={seat.name}
                onBlur={(e) => e.target.value.trim() && s.rename(seat.id, e.target.value.trim())}
                placeholder={WHEEL_CHIP_NAMES[seat.colour]}
              />
              <span className="font-mono text-xs text-pit-300">{seat.occupied ? fmt(seat.bankroll) : 'empty'}</span>
              <div className="flex-1" />
              {seat.occupied ? (
                <>
                  {table.rules.zeroRule === 'EN_PRISON' ? <PrisonPicker seat={seat.id} value={seat.prisonChoice} /> : null}
                  <Button size="sm" variant="ghost" onClick={() => s.topUp(seat.id, DEFAULT_BANKROLL)}>
                    Buy in {fmt(DEFAULT_BANKROLL)}
                  </Button>
                  {table.seats.filter((x) => x.occupied).length > 1 ? (
                    <Button size="sm" variant="ghost" onClick={() => s.sit(seat.id, false)} disabled={!between}>
                      Leave
                    </Button>
                  ) : null}
                </>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => s.sit(seat.id, true)} disabled={!between}>
                  Sit
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-white/8 pt-3 text-xs text-pit-500">
        <span>
          Session seed <span className="font-mono text-pit-300">{seed}</span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (confirm('Start a new session? Bankrolls and statistics reset.')) s.newSession();
          }}
        >
          New session
        </Button>
      </div>
    </div>
  );
}

function LateBets({ rules, disabled, presetId }: { rules: TableRules; disabled: boolean; presetId: string }) {
  const s = useGame.getState();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/8 px-3 py-2">
      <span className="text-xs text-pit-300">Bets close</span>
      <Segmented<'LATE' | 'EARLY'>
        value={rules.lateBets ? 'LATE' : 'EARLY'}
        onChange={(v) => !disabled && s.applyRules({ ...rules, lateBets: v === 'LATE' }, presetId)}
        options={[
          { value: 'LATE', label: 'At "no more bets"' },
          { value: 'EARLY', label: 'When the ball is spun' },
        ]}
      />
      <span className="text-[11px] text-pit-500">A live table lets you bet while the ball circles.</span>
    </div>
  );
}

function PrisonPicker({ seat, value }: { seat: Parameters<ReturnType<typeof useGame.getState>['setPrison']>[0]; value: PrisonChoice }) {
  const c = enPrisonComparison();
  return (
    <Segmented<PrisonChoice>
      value={value}
      onChange={(v) => useGame.getState().setPrison(seat, v)}
      options={[
        { value: 'HALF', label: `On a 0: half back (${pctLabel(c.half.perBet)})` },
        { value: 'PRISON', label: `Prison (${pctLabel(c.prison.perBet)})` },
      ]}
    />
  );
}

function BetsDialog() {
  const rules = useGame((s) => s.table.rules);
  const presetId = useGame((s) => s.prefs.presetId);
  const kinds = kindFigures(rules);
  const h = tableHeadline(rules);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-pit-400">
        {presetById(presetId).name}. Every bet at this wheel costs {pctLabel(h.standard)} of what you stake, on average
        {h.worst.edge.num * h.standard.den !== h.standard.num * h.worst.edge.den ? `, except the worst bet on the table at ${pctLabel(h.worst.edge)}` : ''}.
        No betting system changes that: they reshuffle wins and losses, never the edge.
      </p>
      <table className="w-full text-left text-xs">
        <thead className="text-[10px] tracking-widest text-pit-500 uppercase">
          <tr>
            <th className="py-1">Bet</th>
            <th>Covers</th>
            <th>Pays</th>
            <th>Wins</th>
            <th className="text-right">House edge</th>
          </tr>
        </thead>
        <tbody>
          {kinds.map((k) => (
            <tr key={k.kind} className="border-t border-white/6">
              <td className="py-1.5 text-pit-100">{k.label}</td>
              <td className="text-pit-300">{k.covers}</td>
              <td className="font-mono text-pit-200">{k.pays} to 1</td>
              <td className="font-mono text-pit-300">{pctLabel(k.chance)}</td>
              <td className="text-right font-mono text-brass-300">{pctLabel(k.edge)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <CallBets />
    </div>
  );
}

/** The racetrack's bets: bundles of ordinary bets, so each costs exactly the table's own edge. */
function CallBets() {
  const rules = useGame((s) => s.table.rules);
  const french: CallBet[] = [{ kind: 'VOISINS' }, { kind: 'TIERS' }, { kind: 'ORPHELINS' }, { kind: 'JEU_ZERO' }];
  const calls = french.filter((c) => callAvailable(rules.wheel, c));
  return (
    <div className="space-y-2 border-t border-white/8 pt-3 text-xs">
      <h4 className="font-display text-[11px] tracking-[0.18em] text-pit-400 uppercase">The racetrack</h4>
      <p className="text-pit-400">
        Click a number on the racetrack for that number and its neighbours on the wheel, one straight-up each (the Neighbours
        button sets how many, 1 to 4 either side).
        {calls.length ? ' The French sections place their classic chip patterns in one click. Finale 0–9 places one chip on each number ending in that digit, including zero for Finale 0.' : ' The French sections are dealt on the single-zero wheel only.'}
      </p>
      {calls.length ? (
        <table className="w-full text-left">
          <tbody>
            {calls.map((c) => (
              <tr key={c.kind} className="border-t border-white/6">
                <td className="py-1 text-pit-100">{callName(c)}</td>
                <td className="text-pit-300">{callPockets(rules.wheel, c).length} numbers</td>
                <td className="text-pit-300">{callUnits(rules.wheel, c)} chips</td>
                <td className="text-right font-mono text-brass-300">{pctLabel(tableHeadline(rules).standard)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

function HelpDialog() {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-pit-200">
      <p>
        Pick a chip from the rack, then click the layout. The middle of a number is a straight-up bet; its edges are splits; its
        corners are corners; the line beside the dozens takes streets and six lines. The tooltip names the bet, what it pays and
        exactly what it costs before you click. Right-click a bet to take it down.
      </p>
      <p>
        Press <b>Spin</b>. As in Las Vegas you can keep betting while the ball circles, until the dealer calls <i>no more bets</i>.
        Then the dolly goes on the winning number, the losers are swept, and the winners are paid — and winning bets stay on the
        layout for the next spin, as they do at a real table. <b>Same bets</b> puts back anything that was swept.
      </p>
      <p>
        The oval under the layout is the racetrack: the wheel&apos;s own order. Click a number there to bet it and its neighbours on the
        wheel; on the single-zero table its sections place Voisins du zéro, Tiers, Orphelins and Jeu zéro. On a phone, the Track
        button opens it, and a long press on a bet takes it down.
      </p>
      <p>Seat colours are wheel chips: each player at a roulette table bets with a colour of their own. Add a seat from the rail.</p>
      <table className="w-full text-xs">
        <tbody className="[&_td]:py-0.5">
          <tr>
            <td className="w-28 font-mono text-brass-300">Space</td>
            <td>Spin</td>
          </tr>
          <tr>
            <td className="font-mono text-brass-300">1 – 6</td>
            <td>Pick a chip</td>
          </tr>
          <tr>
            <td className="font-mono text-brass-300">U · X · R · D</td>
            <td>Undo · clear · same bets · double</td>
          </tr>
          <tr>
            <td className="font-mono text-brass-300">[ ]</td>
            <td>Switch seat</td>
          </tr>
          <tr>
            <td className="font-mono text-brass-300">B · , · ?</td>
            <td>Bets and payouts · house rules · this help</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
