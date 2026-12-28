'use client';

/**
 * What the player sees when a screen has failed.
 *
 * By the time this is drawn the money has already been settled -- whoever
 * renders it calls `recoverFromError` first -- so it can state a figure rather
 * than promise one, and either button is safe to press. It is drawn with plain
 * elements and no animation library, on the principle that the thing explaining
 * a failure should share as little as possible with whatever just failed.
 */

import * as React from 'react';
import { Button } from '@/components/ui/primitives';
import { money } from '@/lib/format';
import type { RecoveryReport } from '@/lib/store/contract';
import { useSlots } from '@/lib/store/useSlots';

const SOURCE: Record<RecoveryReport['source'], string> = {
  SPIN: 'The spin in play',
  FREE_SPINS: 'Free spins',
  HOLD_AND_WIN: 'The Shrine Link',
  GAMBLE: 'The gamble',
};

export function RecoveryPanel({ onReturn }: { onReturn: () => void }): React.JSX.Element {
  const report = useSlots((s) => s.recovery);
  const bankroll = useSlots((s) => s.bankroll);

  /* The deck listens for Space and Enter on the window. While this is up those
     keys belong to its buttons, not to a spin nobody can see. */
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.focus();
    const hush = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') e.stopPropagation();
    };
    document.addEventListener('keydown', hush);
    return () => document.removeEventListener('keydown', hush);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3">
      <div
        ref={ref}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ds-recovery-title"
        aria-describedby="ds-recovery-body"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-xl border-2 border-gold-700 bg-[linear-gradient(180deg,#2a0c0c,#0a0c12_55%,#05060a)] p-4 text-center shadow-[0_0_0_1px_#000_inset,0_1px_0_1px_rgba(255,240,194,0.25)_inset,0_30px_80px_-20px_#000] outline-none sm:p-6 tight:p-3"
      >
        <h2
          id="ds-recovery-title"
          className="display text-base font-black tracking-[0.12em] text-gold-300 sm:text-lg"
        >
          The display has stopped
        </h2>

        <div id="ds-recovery-body">
          {report ? (
            <div className="mx-auto mt-3 rounded-md border border-gold-800/50 bg-ink-950/80 px-3 py-2">
              <p className="text-[11px] text-ink-300">{SOURCE[report.source]} settled at</p>
              <p className="numeric text-2xl leading-tight font-black text-gold-300">
                {money(report.amount)}
              </p>
              {report.unplayedSpins > 0 ? (
                <p className="mt-1 text-[11px] leading-snug text-ink-300">
                  {report.unplayedSpins} free {report.unplayedSpins === 1 ? 'spin was' : 'spins were'}{' '}
                  not played and {report.unplayedSpins === 1 ? 'has' : 'have'} ended.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-[12px] text-ink-200">Nothing was in play when it happened.</p>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-ink-200">
            Your credit is <span className="numeric text-gold-300">{money(bankroll)}</span>
            {report ? ', with that already in it' : ''}. Both choices keep it.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap justify-center gap-2 tight:mt-3">
          <Button variant="gilt" onClick={onReturn}>
            Settle &amp; Return to Reels
          </Button>
          <Button variant="deck" onClick={() => window.location.reload()}>
            Reload Cabinet
          </Button>
        </div>
      </div>
    </div>
  );
}
