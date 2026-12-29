'use client';

import * as React from 'react';
import { Modal } from './Dialogs';
import { PipPair, PRINT_DIE_FACE, PRINT_DIE_PIP } from './table/Pips';
import { cn, money, Segmented } from './ui/primitives';
import { stickmanCall } from '@/lib/engine/calls';
import { betEdge, betLabel, potentialWin, PROP_LABELS, type EdgeSpec } from '@/lib/engine/odds';
import { seatBetOn, wagerChip, type BetSpec } from '@/lib/engine/table';
import { POINT_NUMBERS, type PointNumber, type PropKind } from '@/lib/engine/types';
import { useGame } from '@/lib/store/useGame';

export function StickmanRail() {
  const table = useGame((s) => s.table);
  const record = table.history.at(-1);
  const call = record && stickmanCall(record);
  const net = record?.net[table.activeSeat] ?? 0;
  return (
    <div
      className="stickman flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden px-1.5 lg:gap-2 lg:px-2.5"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {record && call ? (
        <>
          <svg
            className="stickman-dice shrink-0"
            viewBox="-22 -10 44 20"
            role="img"
            aria-label={`${record.roll.d1} and ${record.roll.d2}`}
          >
            <PipPair
              x={0}
              y={0}
              size={18}
              a={record.roll.d1}
              b={record.roll.d2}
              face={PRINT_DIE_FACE}
              pip={PRINT_DIE_PIP}
            />
          </svg>
          <strong className="stickman-headline shrink-0 text-brass-300">{call.headline}</strong>
          <span className="stickman-detail min-w-0 truncate text-pit-100">{call.detail}</span>
          {call.slang ? (
            <span className="hidden min-w-0 truncate text-pit-300 xl:inline">{call.slang}</span>
          ) : null}
        </>
      ) : (
        <>
          <strong className="stickman-headline shrink-0 text-brass-300">Coming out!</strong>
          <span className="stickman-detail min-w-0 truncate text-pit-300">
            Tap Pass Line to play
          </span>
        </>
      )}
      <span className="tabular ml-auto hidden shrink-0 text-[10px] text-pit-300 sm:inline lg:text-[11px]">
        H·{table.shooterRollCount}
      </span>
      <strong
        className={cn(
          'tabular shrink-0 border-l border-white/15 pl-1.5 text-[10px] lg:pl-2 lg:text-[11px]',
          net > 0 ? 'text-win' : net < 0 ? 'text-lose' : 'text-pit-300',
        )}
      >
        {table.solo ? '' : `${table.activeSeat} `}
        {money(net, { sign: true })}
      </strong>
    </div>
  );
}

const percent = (edge: number) => `${(edge * 100).toFixed(2)}%`;

export function BetInspector({ spot }: { spot: BetSpec | null }) {
  const table = useGame((s) => s.table);
  const chip = useGame((s) => s.chip);
  const autoBuy = useGame((s) => s.autoBuyFourTen);
  const rolling = useGame((s) => s.rolling);
  if (!spot || rolling) return null;

  const hop = spot.kind === 'HOP' && !spot.hop;
  const { spec, result } = wagerChip(table, hop ? easyHop : spot, chip, autoBuy);
  const held = seatBetOn(table, table.activeSeat, spec)?.amount ?? 0;
  const total = result.ok ? seatBetOn(result.state, table.activeSeat, spec)!.amount : 0;
  const { edge, payout } = betEdge(spec, table.rules, total);
  const win = potentialWin(spec, total, table.rules);
  const hard = betEdge(hardHop, table.rules);
  return (
    <div className="inspector" role="status" aria-atomic="true">
      <strong>
        {hop ? 'Hop · easy / hard' : betLabel(spec)} · {payout}
        {hop && ` / ${hard.payout}`}
      </strong>
      <span className="text-pit-200">
        Edge {percent(edge)}
        {hop && ` / ${percent(hard.edge)}`} ·{' '}
        {result.ok ? (
          <b className="font-semibold text-emerald-300">
            {held ? 'Total ' : ''}
            {money(total)} → {money(win)}
            {hop && ` / ${money(potentialWin(hardHop, total, table.rules))}`}
          </b>
        ) : (
          <span className="text-rose-300">{result.reason}</span>
        )}
      </span>
      <span className="inspector-hint">
        {hop ? 'Open to choose faces' : 'Right/Shift-click removes'}
      </span>
    </div>
  );
}

const easyHop: BetSpec = { kind: 'HOP', hop: [1, 2] };
const hardHop: BetSpec = { kind: 'HOP', hop: [1, 1] };

function numbered(
  kind: 'PLACE' | 'BUY' | 'LAY' | 'HARDWAY' | 'BIG',
  numbers: readonly PointNumber[] = POINT_NUMBERS,
): BetSpec[] {
  return numbers.map((number) => ({ kind, number }));
}

// Teaching order is independent of the drawing order of the felt.
const prices: EdgeSpec[] = [
  { kind: 'PASS' }, { kind: 'DONT_PASS' },
  ...POINT_NUMBERS.map<EdgeSpec>((number) => ({ kind: 'ODDS', number })),
  ...POINT_NUMBERS.map<EdgeSpec>((number) => ({ kind: 'LAY_ODDS', number })),
  { kind: 'COME' }, { kind: 'DONT_COME' },
  ...numbered('PLACE', [6, 8, 5, 9, 4, 10]),
  ...numbered('BUY'), ...numbered('LAY'),
  { kind: 'FIELD' },
  ...numbered('HARDWAY', [4, 6, 8, 10]), ...numbered('BIG', [6, 8]),
  ...(Object.keys(PROP_LABELS) as PropKind[]).map<BetSpec>((prop) => ({ kind: 'PROP', prop })),
  easyHop, hardHop,
  { kind: 'FIRE' },
  { kind: 'ATS', ats: 'ALL' }, { kind: 'ATS', ats: 'TALL' }, { kind: 'ATS', ats: 'SMALL' },
];

function label(spec: EdgeSpec) {
  if (spec.kind === 'ODDS') return `Pass / Come odds · ${spec.number}`;
  if (spec.kind === 'LAY_ODDS') return `Don't odds · ${spec.number}`;
  if (spec.kind === 'HOP') return spec === easyHop ? 'Hop · any split' : 'Hop · any pair';
  return betLabel(spec);
}

function EdgeTable() {
  const rules = useGame((s) => s.table.rules);
  return (
    <>
      <p>Edge is the expected loss per wager over many decisions, including pushes. Payouts are profit.
        Split bets show net wins after the other legs lose. Buy and Lay assume an exact 5% fee.
        The dealer rounds it down to whole dollars with a $1 minimum, so the actual rate varies by stake.</p>
      <table className="tabular mt-3 w-full text-left">
        <thead className="sticky top-0 bg-pit-850 text-brass-300">
          <tr>{['Wager', 'Pays', 'Edge', 'House rule'].map((s) => <th key={s} className="p-2">{s}</th>)}</tr>
        </thead>
        <tbody>
          {prices.map((spec) => {
            const { edge, payout, note } = betEdge(spec, rules);
            const off = (spec.kind === 'FIRE' && !rules.fireBetEnabled) || (spec.kind === 'ATS' && !rules.atsEnabled);
            return (
              <tr key={label(spec)} className="border-b border-white/5 odd:bg-white/[.025]">
                <th className="p-2 font-medium text-pit-100">{label(spec)}</th>
                <td className="p-2">{payout}</td>
                <td className="p-2 font-semibold text-brass-300">{percent(edge)}</td>
                <td className="p-2">{off ? 'Closed' : note}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3">Small and Tall pay 30 to 1 here, and All pays 150 to 1.
        The lower edges sometimes quoted for these bets assume 34 and 175 to 1.
        Up-front Buy commission is spread across decisions until a loss.</p>
    </>
  );
}

const shortcuts = [
  ['Space / Enter', 'Roll, or activate the focused control'],
  ['1 – 7', 'Select a chip from left to right'],
  ['A / B', 'Choose a seat'],
  ['O', 'Take or lay maximum odds'],
  ['Z', 'Undo the last bet before the roll'],
  ['H', 'Show or hide stats'],
  ['S', 'Run the active strategy'],
  ['?', 'Open this guide'],
  ['Esc', 'Close the dialog'],
  ['Shift-click / Right-click', 'Remove a bet or its odds'],
];

function Procedure() {
  return (
    <div className="space-y-3">
      <p><b>Free play.</b> Chips have no cash value. Two independent, uniform dice decide each roll before the animation begins. Fast mode skips the animation. The dice settle once per throw.</p>
      <p><b>Coming out.</b> Pick a chip and select Pass Line. “Front line winner” means 7 or 11 wins. Craps (2, 3, 12) loses. Don’t Pass reverses that, with a push on 12. “Bar the Don’t” means the dealer returns that stake.</p>
      <p><b>Point on.</b> A 4, 5, 6, 8, 9 or 10 sets the point. Roll it again to win before a seven out. Seven out ends the hand. Come and Don’t Come start their own sequence while the point is on.</p>
      <p><b>Odds.</b> Tap a numbered line stack to back it with true odds. On a new come-out, Come odds default off and Don’t Come odds default on. Their shared switch changes both. The flat bets stay live.</p>
      <p><b>Box numbers.</b> The top strip lays against the number. The bottom places it. The middle follows Place, Buy or Lay. Place 6 and 8 use $6 units. Press adds one unit, Half Press uses roughly half the last profit and Power Press doubles the stack. Regress returns one unit per Place or Buy above minimum.</p>
      <p><b>Stick calls.</b> “Hard” means matching dice, “easy” means a split. A square pair is 4–4, fever is 5, yo is 11 and boxcars is 12. A hardway loses to the easy total or any 7 while working.</p>
      <p><b>Bonuses.</b> Small and Tall need every number in their rows to light before any 7. All needs both sets. Fire counts distinct points made, paying at seven out for four, five or six. Track progress along the bottom rail.</p>
    </div>
  );
}

export function QuickHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = React.useState('edge');
  return (
    <Modal open={open} onClose={onClose} title="Odds & rules" width="max-w-3xl" bodyClassName="p-3">
      <Segmented value={tab} onChange={setTab} options={[
        { label: 'House edge', value: 'edge' },
        { label: 'Procedure & calls', value: 'calls' },
        { label: 'Shortcuts', value: 'keys' },
      ]} />
      <div key={tab} className="thin-scroll mt-3 max-h-[55dvh] overflow-y-auto text-xs leading-relaxed text-pit-300">
        {tab === 'edge' ? <EdgeTable /> : tab === 'calls' ? <Procedure /> : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            {shortcuts.map(([key, description]) => (
              <React.Fragment key={key}><dt className="font-semibold text-brass-300">{key}</dt><dd>{description}</dd></React.Fragment>
            ))}
          </dl>
        )}
      </div>
    </Modal>
  );
}
