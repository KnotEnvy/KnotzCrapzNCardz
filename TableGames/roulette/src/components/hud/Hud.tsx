'use client';

/**
 * The stats rail: what each seat's session has come to against what the edge
 * said it would, and what the wheel has been doing — honestly labelled, since
 * a reader board full of "hot numbers" is the oldest illusion in the pit.
 */

import * as React from 'react';
import { Panel, Stat, cn } from '@/components/ui/primitives';
import { PocketEgg } from '@/components/table/Marquee';
import { WheelStackSvg } from '@/components/table/Chip';
import { pctLabel, tableHeadline } from '@/lib/engine/analysis';
import { fmt, fmtSigned } from '@/lib/engine/money';
import { onLayout } from '@/lib/engine/table';
import type { Pocket, TableState } from '@/lib/engine/types';
import { colourOf, wheelOf } from '@/lib/engine/wheel';
import { useGame, useShownTable } from '@/lib/store/useGame';

export function Hud({ className }: { className?: string }) {
  // The rail learns the number and the money when the dealer shows them, not when the engine does.
  const table = useShownTable();
  const settled = useGame((s) => s.table);
  const showing = useGame((s) => s.showing);
  const lag = showing && showing.beat === 'RESULT' ? 1 : 0;
  const history = lag ? settled.history.slice(0, -1) : settled.history;

  return (
    <aside className={cn('w-[19rem] shrink-0 flex-col gap-2 overflow-y-auto p-2', className)} aria-label="Statistics">
      <Seats table={table} />
      <WheelPanel table={settled} history={history} />
      <TablePanel table={table} />
    </aside>
  );
}

function Seats({ table }: { table: TableState }) {
  return (
    <>
      {table.seats
        .filter((s) => s.occupied)
        .map((seat) => {
          const net = seat.bankroll + onLayout(table, seat.id) - seat.boughtIn;
          const st = seat.stats;
          const luck = net + st.expectedLoss;
          return (
            <Panel key={seat.id} title={seat.name}>
              <div className="mb-1.5 flex items-center gap-2">
                <WheelStackSvg segments={[{ colour: seat.colour, chips: 2 }]} r={9} />
                <span className="font-mono text-sm text-pit-100">{fmt(seat.bankroll)}</span>
                <span className="text-[11px] text-pit-400">+ {fmt(onLayout(table, seat.id))} on the layout</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Stat label="Net" value={fmtSigned(net)} tone={net > 0 ? 'good' : net < 0 ? 'bad' : 'flat'} />
                <Stat label="Spins" value={st.spins} />
                <Stat label="Wagered" value={fmt(st.wagered)} title="Every stake at every spin, added up." />
                <Stat
                  label="Edge cost"
                  value={fmt(Math.round(st.expectedLoss))}
                  title="What the house edge was owed on everything wagered: the average loss, exactly. Net plus this is your luck."
                />
                <Stat label="Luck" value={fmtSigned(Math.round(luck))} tone={luck > 0 ? 'good' : luck < 0 ? 'bad' : 'flat'} title="Net plus the edge's share: how far this session is from average." />
                <Stat label="Best win" value={fmt(st.biggestWin)} />
              </div>
            </Panel>
          );
        })}
    </>
  );
}

function WheelPanel({ table, history }: { table: TableState; history: readonly Pocket[] }) {
  const wheel = wheelOf(table.rules.wheel);
  const N = wheel.size;
  const recent = history.slice(-100);
  const counts = new Map<Pocket, number>();
  for (const p of recent) counts.set(p, (counts.get(p) ?? 0) + 1);
  // Only numbers that have repeated: a "hot" list of numbers seen once each tells a player nothing.
  const hot = [...counts].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const since = (p: Pocket) => {
    const i = history.lastIndexOf(p);
    return i < 0 ? history.length : history.length - 1 - i;
  };
  const cold = [...wheel.pockets].sort((a, b) => since(b) - since(a)).slice(0, 5);

  const n = history.length;
  const share = (pred: (p: Pocket) => boolean) => (n ? history.filter(pred).length / n : 0);
  const rows: Array<{ label: string; measured: number; expected: number }> = [
    { label: 'Red', measured: share((p) => colourOf(p) === 'RED'), expected: 18 / N },
    { label: 'Black', measured: share((p) => colourOf(p) === 'BLACK'), expected: 18 / N },
    { label: 'Green', measured: share((p) => colourOf(p) === 'GREEN'), expected: (N - 36) / N },
    { label: '1st 12', measured: share((p) => p >= 1 && p <= 12), expected: 12 / N },
    { label: '2nd 12', measured: share((p) => p >= 13 && p <= 24), expected: 12 / N },
    { label: '3rd 12', measured: share((p) => p >= 25 && p <= 36), expected: 12 / N },
  ];

  return (
    <Panel title="The wheel">
      {history.length === 0 ? (
        <p className="text-xs text-pit-400">No spins yet.</p>
      ) : (
        <>
          <div className="mb-1 text-[10px] tracking-widest text-pit-400 uppercase">Hot · last {recent.length}</div>
          <div className="mb-2 flex min-h-[38px] gap-1.5">
            {hot.length === 0 ? <span className="self-center text-[11px] text-pit-500">No number has repeated yet.</span> : null}
            {hot.map(([p, c]) => (
              <span key={p} className="flex flex-col items-center gap-0.5">
                <PocketEgg pocket={p} size={22} />
                <span className="font-mono text-[10px] text-pit-300">×{c}</span>
              </span>
            ))}
          </div>
          <div className="mb-1 text-[10px] tracking-widest text-pit-400 uppercase">Sleepers · spins since</div>
          <div className="mb-2 flex gap-1.5">
            {cold.map((p) => (
              <span key={p} className="flex flex-col items-center gap-0.5">
                <PocketEgg pocket={p} size={22} />
                <span className="font-mono text-[10px] text-pit-300">{since(p)}</span>
              </span>
            ))}
          </div>
          <div className="space-y-1">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center gap-2 text-[11px]">
                <span className="w-12 text-pit-300">{r.label}</span>
                <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                  <span className="absolute inset-y-0 left-0 rounded-full bg-brass-500/70" style={{ width: `${Math.min(100, r.measured * 100)}%` }} />
                  <span className="absolute inset-y-[-2px] w-px bg-pit-100/70" style={{ left: `${r.expected * 100}%` }} title="Expected" />
                </span>
                <span className="w-12 text-right font-mono text-pit-200">{(r.measured * 100).toFixed(1)}%</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] leading-snug text-pit-500">
            Every number is 1 in {N}, every spin. The board remembers; the wheel does not. {history.length} spins on this wheel.
          </p>
        </>
      )}
    </Panel>
  );
}

function TablePanel({ table }: { table: TableState }) {
  const h = tableHeadline(table.rules);
  const { limits } = table.rules;
  return (
    <Panel title="This table">
      <div className="grid grid-cols-2 gap-1.5">
        <Stat label="House edge" value={pctLabel(h.standard)} title="On every standard bet at this wheel." />
        <Stat label="Inside min" value={fmt(limits.minInside)} title="The sum of your inside bets must reach this." />
        <Stat label="Outside min" value={fmt(limits.minOutside)} title="Each outside bet must reach this on its own." />
        <Stat label="Max straight" value={fmt(limits.maxStraight)} />
      </div>
    </Panel>
  );
}
