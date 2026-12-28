'use client';

/**
 * The control bar under the felt, and the keyboard.
 *
 * While the layout is open: the seats (on a phone, where the rail has no
 * plates), the chip rack, the four things a player does to a layout —
 * undo, clear, same bets, double — and SPIN with what is riding. While the
 * ball is in the wheel it says where the spin is instead, because at a real
 * table that is what everybody is watching.
 */

import * as React from 'react';
import { Button, cn } from '@/components/ui/primitives';
import { Chip, DENOMINATIONS, WheelStackSvg } from '@/components/table/Chip';
import { fmt } from '@/lib/engine/money';
import { onLayout } from '@/lib/engine/table';
import { betsAreOpen, reached, useGame, useShownTable, type DialogId } from '@/lib/store/useGame';

export function Controls({ compact, onTrack }: { compact: boolean; onTrack: () => void }) {
  const table = useGame((s) => s.table);
  const stage = useGame((s) => s.stage);
  const prefs = useGame((s) => s.prefs);
  const s = useGame.getState();

  const shown = useShownTable();
  // Below 1180px the row cannot hold full labels and the Spin slot at once; it tightens rather than clip.
  const width = useWidthClass();
  const tight = width !== 'WIDE' || compact;
  // A phone: the four layout actions become glyphs, the chips shrink, and the seat pills show only money.
  const phone = width === 'PHONE';
  const open = betsAreOpen({ table, stage });
  const seated = shown.seats.filter((x) => x.occupied);
  const armed = seated.find((x) => x.id === prefs.armed) ?? seated[0] ?? null;
  // What this spin puts at risk now: a stake held en prison was committed last spin.
  const riding = table.stakes.reduce((n, x) => n + (x.prison ? 0 : x.amount), 0);
  const mine = armed ? onLayout(table, armed.id) : 0;

  /*
   * Fixed height, fixed slots, no wrapping. The felt takes whatever height
   * the bar leaves it, so a bar that grew or reflowed when the ball was spun
   * slid the whole layout under the pointer — mid-flight, exactly when a late
   * bet is being aimed. Everything here keeps its place in every phase: the
   * actions dim rather than disappear, and the status takes the Spin
   * button's own slot.
   *
   * The height follows the viewport, never the felt's geometry: the felt picks
   * its geometry from the height the bar leaves it, so a bar that changed
   * height with the geometry could flip the two back and forth every frame.
   * And the row centres itself only when it fits (`mx-auto` on a `min-w-max`
   * row), so a narrow window scrolls it from its first seat rather than
   * clipping that seat off the left edge where no scrollbar reaches.
   */
  return (
    <div className="control-bar flex h-[84px] w-full shrink-0 items-center overflow-x-auto border-t border-white/6 bg-pit-950/60 px-3 max-[520px]:h-[60px]">
      <div className="mx-auto flex min-w-max flex-nowrap items-center gap-3">
      {compact || seated.length > 1 ? (
        <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Seats">
          {seated.map((seat) => (
            <button
              key={seat.id}
              type="button"
              onClick={() => s.arm(seat.id)}
              aria-pressed={seat.id === armed?.id}
              aria-label={`${seat.name}, ${fmt(seat.bankroll)}`}
              className={cn(
                // A fixed width, so a bankroll gaining a digit does not slide the whole row.
                'flex h-8 items-center gap-1.5 rounded-full border px-2 text-xs tabular-nums',
                phone ? 'min-w-[5.25rem]' : 'min-w-[6.5rem]',
                seat.id === armed?.id ? 'border-brass-400/60 bg-white/8 text-brass-300' : 'border-white/10 text-pit-300 hover:bg-white/5',
              )}
            >
              <WheelStackSvg segments={[{ colour: seat.colour, chips: 1 }]} r={8} />
              {tight && seated.length > 1 ? null : <span className="font-display tracking-wider uppercase">{seat.name}</span>}
              <span className="font-mono text-pit-200">{fmt(seat.bankroll)}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="chip-rail flex shrink-0 items-center gap-1.5 rounded-xl px-2 py-1" role="group" aria-label="Chip rack">
        {DENOMINATIONS.map((d, i) => (
          <Chip
            key={d.cents}
            denom={d}
            size={phone || compact ? 28 : tight ? 32 : 40}
            selected={d.cents === prefs.chip}
            onClick={() => s.setPref('chip', d.cents)}
            title={`${fmt(d.cents)} chip (key ${i + 1})`}
          />
        ))}
      </div>

      <div className={cn('flex shrink-0 items-center gap-1', !open && 'pointer-events-none opacity-35')} aria-hidden={!open}>
        <Button size="sm" variant="ghost" onClick={s.undo} disabled={!open} title="Undo your last chip (U)" aria-label="Undo">
          {phone ? '↶' : 'Undo'}
        </Button>
        <Button size="sm" variant="ghost" onClick={s.clear} disabled={!open || mine === 0} title="Take your free bets back (X)" aria-label="Clear">
          {phone ? '✕' : 'Clear'}
        </Button>
        <Button size="sm" variant="secondary" onClick={s.sameBets} disabled={!open} title="Put last spin's bets back (R)" aria-label="Same bets">
          {phone ? '↻' : tight ? 'Same' : 'Same bets'}
        </Button>
        <Button size="sm" variant="secondary" onClick={s.double} disabled={!open || mine === 0} title="Double every bet you have down (D)">
          ×2
        </Button>
        {compact ? (
          <Button size="sm" variant="ghost" onClick={onTrack} disabled={!open} title={table.rules.wheel === 'EUROPEAN' ? 'Racetrack, neighbours and Finales en plein' : 'Racetrack and neighbours'}>
            Track
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="min-w-[3.5rem]"
          onClick={() => s.setPref('neighbours', (prefs.neighbours % 4) + 1)}
          title="How many neighbours either side a number on the racetrack takes (1 to 4)"
        >
          {tight ? `±${prefs.neighbours}` : `Neighbours ±${prefs.neighbours}`}
        </Button>
      </div>

      <div className={cn('flex shrink-0 flex-col items-center justify-center', phone ? 'w-[7.5rem]' : tight ? 'w-[8.5rem]' : 'w-[12rem]')}>
        {stage === 'IDLE' ? (
          <>
            <Button
              size={compact ? 'md' : 'lg'}
              variant="primary"
              className="w-full"
              onClick={(e) => {
                s.spin();
                // Spun from the keyboard (a click with no pointer), focus goes to the layout rather than to the page:
                // the button is about to be replaced by the spin's status, and the next bet is on the layout.
                if (e.detail === 0) document.querySelector<HTMLElement>('[aria-roledescription="roulette layout"]')?.focus();
              }}
              disabled={riding === 0}
              title="Spin the ball (Space)"
            >
              Spin
              <span className="ml-2 font-mono text-[11px] opacity-70">{fmt(riding)}</span>
            </Button>
            {tight ? null : (
              <span className="mt-0.5 text-[10px] whitespace-nowrap text-pit-500">
                {riding === 0 ? 'Pick a chip, then click the layout' : 'Right-click or long-press takes a bet down'}
              </span>
            )}
          </>
        ) : (
          <SpinStatus />
        )}
      </div>
      </div>
    </div>
  );
}

function SpinStatus() {
  const stage = useGame((s) => s.stage);
  const showing = useGame((s) => s.showing);
  const label =
    stage === 'FLIGHT'
      ? 'Ball in play · bets open'
      : stage === 'CLOSED'
        ? 'No more bets'
        : reached(showing, 'SWEPT_OUTSIDE')
          ? 'Paying'
          : 'Marking the number';
  return (
    <div className="flex w-full flex-col items-center" aria-live="off">
      <span className="text-center font-display text-[12px] leading-tight tracking-[0.12em] text-balance text-brass-300 uppercase">{label}</span>
      <span className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/8">
        <span
          className="block h-full rounded-full bg-brass-400 transition-[width] duration-500"
          style={{ width: stage === 'FLIGHT' ? '30%' : stage === 'CLOSED' ? '65%' : '100%' }}
        />
      </span>
    </div>
  );
}

function subscribeResize(cb: () => void): () => void {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}

/** How much room the bar has: full labels, short labels, or glyphs. */
function useWidthClass(): 'WIDE' | 'TIGHT' | 'PHONE' {
  return React.useSyncExternalStore(
    subscribeResize,
    () => (window.innerWidth < 900 ? 'PHONE' : window.innerWidth < 1180 ? 'TIGHT' : 'WIDE'),
    () => 'WIDE',
  );
}

/* ------------------------------------------------------------------ *
 * The keyboard
 * ------------------------------------------------------------------ */

/**
 * Whether a key belongs to a focused control rather than to the table: a text
 * field always, and Space or Enter on a button the keyboard focused. Copied
 * from three-card-poker, which learned it from blackjack.
 */
export function ignoresGameKey(key: string, target: Element | null): boolean {
  if (!target) return false;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  if (key !== ' ' && key !== 'enter') return false;
  const control = target.closest?.('button, a, [role="switch"], [role="radio"], [tabindex]');
  if (!control) return false;
  try {
    return control.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * Space spins; 1-6 pick a chip; U undoes, X clears, R puts last spin's bets
 * back, D doubles; [ and ] move between seats; ? help, B bets and payouts,
 * comma the house rules.
 */
export function useKeyboard(): void {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (ignoresGameKey(key, e.target as Element | null)) return;
      const s = useGame.getState();

      const dialogKey: Record<string, DialogId> = { '?': 'help', ',': 'rules', b: 'bets' };
      const wanted = dialogKey[e.key] ?? dialogKey[key];
      if (wanted) {
        e.preventDefault();
        s.openDialog(wanted === s.dialog ? null : wanted);
        return;
      }
      if (s.dialog) return;

      if (key === ' ' || key === 'enter') {
        e.preventDefault();
        s.spin();
        return;
      }
      const n = Number(key);
      if (Number.isInteger(n) && n >= 1 && n <= DENOMINATIONS.length) {
        s.setPref('chip', DENOMINATIONS[n - 1].cents);
        return;
      }
      const action: Record<string, () => void> = {
        u: s.undo,
        x: s.clear,
        r: s.sameBets,
        d: s.double,
        '[': () => s.cycleSeat(-1),
        ']': () => s.cycleSeat(1),
      };
      if (action[key]) {
        e.preventDefault();
        action[key]();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
