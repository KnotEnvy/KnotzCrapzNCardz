'use client';

/**
 * The table.
 *
 * A header, the felt with the wheel at its head, the control bar under it,
 * and a stats rail that sits beside the felt on a wide screen and slides over
 * it on a narrow one. That is the whole application shell; everything with an
 * opinion lives in the engine, the physics or the store.
 */

import * as React from 'react';
import { Button, cn } from '@/components/ui/primitives';
import { Controls, useKeyboard } from '@/components/Controls';
import { Dialogs } from '@/components/Dialogs';
import { Hud } from '@/components/hud/Hud';
import { MarqueeStrip } from '@/components/table/Marquee';
import { Surface } from '@/components/table/Surface';
import { initAudio } from '@/lib/audio';
import { fmt, fmtSigned } from '@/lib/engine/money';
import { rulesShorthand } from '@/lib/engine/rules';
import { onLayout } from '@/lib/engine/table';
import { pocketCall } from '@/lib/engine/wheel';
import { useGame, useShownTable } from '@/lib/store/useGame';

export default function Page() {
  useKeyboard();
  useEscapeClosesDrawer();
  const panelOpen = useGame((s) => s.prefs.panelOpen);
  const hydrated = useHydrated();
  // The felt decides the geometry from the room it actually has; the header
  // and the control bar carry whatever the compact felt leaves off the cloth.
  const [geometry, setGeometry] = React.useState<'FULL' | 'COMPACT'>('FULL');
  const compact = geometry === 'COMPACT';
  /*
   * The racetrack sheet is open for one betting window: it remembers the spin
   * count it was opened at, so the ball being spun closes it — the sheet
   * covers the wheel and the layout, which is everything worth watching then.
   */
  const spins = useGame((s) => s.table.spins);
  const stage = useGame((s) => s.stage);
  const [trackAt, setTrackAt] = React.useState<number | null>(null);
  const trackOpen = trackAt === spins && stage === 'IDLE';
  const closeTrack = React.useCallback(() => setTrackAt(null), []);
  useEscape(trackOpen, closeTrack);

  if (!hydrated) {
    return (
      <main className="flex h-full items-center justify-center">
        <span className="font-display text-sm tracking-[0.3em] text-brass-500/60 uppercase">Knotz Roulette</span>
      </main>
    );
  }

  return (
    <main className="flex h-full flex-col overflow-hidden" onPointerDown={() => initAudio()}>
      <Header compact={compact} />
      <div className="table-shell flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 px-2 pt-1">
            <Surface trackOpen={trackOpen} onTrackClose={closeTrack} onGeometry={setGeometry} />
          </div>
          <Controls compact={compact} onTrack={() => setTrackAt(trackOpen ? null : spins)} />
        </div>
        {panelOpen ? (
          <button
            type="button"
            aria-label="Close the statistics panel"
            onClick={() => useGame.getState().setPref('panelOpen', false)}
            className="rail-scrim fixed inset-0 z-30 cursor-default bg-black/40 xl:hidden"
          />
        ) : null}
        <Hud
          className={cn(
            'stats-rail border-l border-white/6 bg-pit-950/80 backdrop-blur',
            panelOpen ? 'flex' : 'hidden',
            // A drawer over the table below 1280px — starting under the header, whose Stats button closes it.
            'max-xl:fixed max-xl:top-[var(--header-h,44px)] max-xl:bottom-0 max-xl:right-0 max-xl:z-40 max-xl:shadow-2xl',
          )}
        />
      </div>
      <Toasts />
      <Announcer />
      <Dialogs />
    </main>
  );
}

function Header({ compact }: { compact: boolean }) {
  const table = useShownTable();
  const prefs = useGame((s) => s.prefs);
  const showing = useGame((s) => s.showing);
  const s = useGame.getState();
  const seated = table.seats.filter((x) => x.occupied);
  const bankroll = seated.reduce((n, x) => n + x.bankroll + onLayout(table, x.id), 0);
  // The strip reads the board's numbers from the settled table, lagged until the dolly, as the reader board does.
  const settled = useGame((s) => s.table);
  const lag = showing && showing.beat === 'RESULT' ? 1 : 0;

  return (
    <header className="app-header relative z-50 flex h-11 shrink-0 flex-nowrap items-center gap-x-2 overflow-x-auto border-b border-white/6 bg-pit-950/70 px-3 whitespace-nowrap max-[520px]:h-9">
      <h1 className="mr-1 font-display text-sm tracking-[0.2em] text-brass-400 uppercase">
        Knotz <span className="text-brass-700">Roulette</span>
      </h1>
      <span className="font-mono text-xs text-pit-200 tabular-nums" title="Every seat's chips, in the rack and on the layout">
        {fmt(bankroll)}
      </span>
      <button
        type="button"
        onClick={() => s.openDialog('rules')}
        className="rounded-md bg-brass-500/15 px-2 py-0.5 text-[11px] tracking-widest text-brass-300 hover:bg-brass-500/25"
        title="House rules"
      >
        {compact ? rulesShorthand(table.rules).split(' · ').filter((_, i) => i !== 1).join(' · ') : rulesShorthand(table.rules)}
      </button>
      {compact ? (
        <MarqueeStrip history={lag ? settled.history.slice(0, -1) : settled.history} spins={settled.spins - lag} fresh={!!showing && !lag} className="ml-1" />
      ) : null}
      <div className="flex-1" />
      <Button size="sm" variant="ghost" onClick={() => s.openDialog('bets')}>
        Bets
      </Button>
      {compact ? null : (
        <Button size="sm" variant="ghost" className="max-[900px]:hidden" onClick={() => s.openDialog('rules')}>
          Rules
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => s.openDialog('help')} aria-label="Help">
        {compact ? '?' : 'Help'}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => s.setPref('sound', !prefs.sound)} aria-label={prefs.sound ? 'Mute' : 'Unmute'} title={prefs.sound ? 'Mute' : 'Unmute'}>
        {prefs.sound ? '🔊' : '🔇'}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          const next = { RELAXED: 'NORMAL', NORMAL: 'FAST', FAST: 'RELAXED' } as const;
          s.setPref('speed', next[prefs.speed]);
        }}
        title="Speed: FAST skips the ball's flight"
        className={compact ? undefined : 'min-w-[5.5rem]'}
        aria-label={`Speed: ${prefs.speed.toLowerCase()}. Click to change.`}
      >
        {prefs.speed === 'FAST' ? '⏩' : prefs.speed === 'RELAXED' ? '🐢' : '▶'}
        {compact ? null : <span>{prefs.speed === 'FAST' ? 'Fast' : prefs.speed === 'RELAXED' ? 'Relaxed' : 'Normal'}</span>}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => s.setPref('closeUp', prefs.closeUp === 'NEVER' ? 'AUTO' : 'NEVER')}
        aria-pressed={prefs.closeUp !== 'NEVER'}
        title="Bring the wheel up close when the dealer calls no more bets"
      >
        {compact ? (
          '🔍'
        ) : (
          <>
            <span className="max-[900px]:hidden">Close-up:</span>
            <span>{prefs.closeUp === 'NEVER' ? 'off' : 'on'}</span>
          </>
        )}
      </Button>
      <Button size="sm" variant={prefs.panelOpen ? 'secondary' : 'ghost'} onClick={() => s.setPref('panelOpen', !prefs.panelOpen)} aria-expanded={prefs.panelOpen}>
        Stats
      </Button>
    </header>
  );
}

function Toasts() {
  const toasts = useGame((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-1.5" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'sweep-in rounded-full border px-3 py-1.5 text-xs shadow-lg backdrop-blur',
            t.tone === 'warn' && 'border-lose/40 bg-lose/15 text-lose',
            t.tone === 'win' && 'border-win/40 bg-win/15 text-win',
            t.tone === 'ok' && 'border-white/12 bg-pit-900/90 text-pit-200',
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/**
 * The result, for anyone not looking at the wheel — spoken only once the
 * ball rests, since the store knows the number from the release onward.
 */
function Announcer() {
  const showing = useGame((s) => s.showing);
  const table = useGame((s) => s.table);
  const message = React.useMemo(() => {
    if (!showing) return '';
    const seats = showing.settlements.map((x) => `${table.seats.find((s) => s.id === x.seat)?.name ?? x.seat} ${x.net === 0 ? 'breaks even' : fmtSigned(x.net)}.`);
    return [`${pocketCall(showing.pocket)}.`, ...seats].join(' ');
  }, [showing, table.seats]);
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}

const NEVER = () => () => {};

function useHydrated(): boolean {
  return React.useSyncExternalStore(
    NEVER,
    () => true,
    () => false,
  );
}

/** Escape closes something that is open over the table, when no dialog has the keyboard. */
function useEscape(open: boolean, close: () => void): void {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useGame.getState().dialog === null) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
}

/** Escape closes the stats drawer where it covers the table, and only there. */
function useEscapeClosesDrawer(): void {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const { prefs, dialog } = useGame.getState();
      if (dialog !== null || !prefs.panelOpen) return;
      if (window.innerWidth >= 1280) return;
      useGame.getState().setPref('panelOpen', false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
