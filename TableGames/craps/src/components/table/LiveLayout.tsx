import { ATS_NUMBERS, atsOdds, fireOdds, formatRatio } from '@/lib/engine/odds';
import { POINT_NUMBERS, type AtsKind, type TableState } from '@/lib/engine/types';

/** The apron below the betting cells stays clear of both seats' stacks. */
export function LiveLayout({ table }: { table: TableState }) {
  const { rules, atsHits, firePoints } = table;
  const tier = fireOdds(firePoints.length);
  return (
    <g data-fx="trackers" pointerEvents="none" fontFamily="var(--font-display)">
      <g className="felt-text felt-text--muted" fontSize={12}>
        <text x={285} y={440}>PAYS {rules.fieldPays3OnTwo ? 'TRIPLE' : 'DOUBLE'}</text>
        <text x={909} y={440}>PAYS {rules.fieldPays3OnTwelve ? 'TRIPLE' : 'DOUBLE'}</text>
      </g>
      {rules.atsEnabled && (['SMALL', 'TALL', 'ALL'] as const).map((kind, i) => (
        <Progress key={kind} x={[46, 379, 712][i]} name={kind} numbers={ATS_NUMBERS[kind]}
          hits={atsHits} pays={formatRatio(atsOdds(kind))} />
      ))}
      {rules.fireBetEnabled && (
        <Progress x={1180} name="FIRE BET" numbers={POINT_NUMBERS} hits={firePoints}
          pays={tier ? formatRatio(tier) : `${firePoints.length}/6`} />
      )}
    </g>
  );
}

function Progress({ x, name, numbers, hits, pays }: {
  x: number;
  name: AtsKind | 'FIRE BET';
  numbers: readonly number[];
  hits: readonly number[];
  pays: string;
}) {
  const fire = name === 'FIRE BET';
  const missing = numbers.filter((n) => !hits.includes(n));
  const near = !fire && missing.length === 1;
  const color = fire ? '#ff953c' : '#ffdc77';
  const end = 91 + numbers.length * 30;
  return (
    <g transform={`translate(${x} 725)`} data-tracker={name} data-remaining={missing.length}
      role="img" aria-label={`${name} · ${pays} · ${missing.length ? 'Missing ' + missing.join(', ') : 'Complete'}`}>
      <rect x={0} y={-17} width={end + 57} height={34} rx={8} fill="#041c15" fillOpacity={0.9}
        stroke={near ? color : '#527160'} strokeWidth={near ? 2 : 1} className={near ? 'one-away' : ''} />
      <g dominantBaseline="central" textAnchor="middle" fontSize={18} fontWeight={600}>
        <text x={42} fill={color} letterSpacing={1}>{name}</text>
        {numbers.map((n, i) => {
          const lit = hits.includes(n);
          return (
            <g key={n} transform={`translate(${98 + i * 30} 0)`} data-hit={lit}>
              <circle r={12} fill={lit ? color : '#0b3026'} stroke={lit ? '#fff3be' : '#587666'}
                className={!lit && near ? 'one-away' : ''} />
              <text fill={lit ? '#27190a' : '#a2bbaf'}>{n}</text>
            </g>
          );
        })}
        <text x={end + 19} fill={color}>{pays}</text>
      </g>
    </g>
  );
}
