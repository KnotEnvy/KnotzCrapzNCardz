/**
 * What made a win, in the width of a label: `4 lines · Dragon 4×`.
 *
 * The number of lines that paid, then whatever paid the most and how many of it
 * there were. It names what the engine reported and works nothing out: the only
 * comparison is between amounts the spin already carries.
 */

import { SYMBOL_META } from '@/components/symbols/palette';
import type { SpinResult } from '@/lib/engine/types';

export function winBreakdown(result: Pick<SpinResult, 'lineWins' | 'scatter'>): string | null {
  const { lineWins, scatter } = result;
  const parts: string[] = [];
  if (lineWins.length > 0) {
    parts.push(`${lineWins.length} ${lineWins.length === 1 ? 'line' : 'lines'}`);
  }

  const best = lineWins.reduce<SpinResult['lineWins'][number] | null>(
    (top, w) => (top === null || w.amount > top.amount ? w : top),
    null,
  );
  if (scatter && scatter.amount > (best?.amount ?? 0)) parts.push(`Pearl ${scatter.count}×`);
  else if (best) parts.push(`${SYMBOL_META[best.symbol].label} ${best.count}×`);

  return parts.length > 0 ? parts.join(' · ') : null;
}
