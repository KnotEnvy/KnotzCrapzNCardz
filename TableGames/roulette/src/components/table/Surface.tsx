'use client';

/**
 * The table: the wheel in its well at the head, the layout running away from
 * it, the reader board on its post, the seats along the rail — and what the
 * table does when a spin settles.
 *
 * One SVG holds the furniture, the print, the light and the effects that
 * belong on the cloth (the winning cell's glow); the wheel, the chips, the
 * dolly and the money in flight are HTML positioned in the same felt units on
 * a layer above it, scaled by one transform. SVG for what is printed, DOM for
 * what moves, WebGL for the wheel — the arrangement three-card-poker and
 * craps both reached.
 *
 * The result never reaches this component before the ball rests. Everything
 * here that names a pocket reads `showing`, which the store only creates when
 * the ball is still; `table.spin.pocket` is not read anywhere below.
 */

import * as React from 'react';
import { BetTooltip, Felt, type FeltLight } from '@/components/table/Felt';
import { callBets, describeBet, describeCall, lightSets, type BetInfo } from '@/components/table/hit';
import { payInsideStagger, payOutsideStagger, sweepStagger } from '@/lib/choreography';
import {
  anchorStreet,
  betAnchor,
  cellShape,
  geometryFor,
  hitTest,
  outerSize,
  paintOrder,
  plateRects,
  stackLabelled,
  trackHit,
  type FeltHit,
  type Point,
  type RouletteGeometry,
  type TrackHit,
} from '@/components/table/layout';
import { BoxFlashes, Flights, StraightUpBurst, Wash, Wave } from '@/components/table/Fx';
import { KeyboardLayout } from '@/components/table/KeyboardLayout';
import { Marquee } from '@/components/table/Marquee';
import { FinaleStrip, Racetrack } from '@/components/table/Racetrack';
import {
  GhostChip,
  WheelStackSvg,
  chipLabel,
  stackSegments,

  wheelStackBox,
} from '@/components/table/Chip';
import { LazyWheelStage } from '@/components/wheel/LazyWheelStage';
import { restTransformFor } from '@/components/wheel/model';
import { cn } from '@/components/ui/primitives';
import { layoutFor } from '@/lib/engine/bets';
import { fmt, fmtSigned } from '@/lib/engine/money';
import { onLayout } from '@/lib/engine/table';
import type { CallBet, Pocket, SeatId, Stake, StakeSettlement } from '@/lib/engine/types';
import { colourOf, pocketLabel } from '@/lib/engine/wheel';
import { betsAreOpen, reached, useGame, useShownTable, winningPocket, type Showing } from '@/lib/store/useGame';

interface Hover {
  hit: FeltHit | null;
  track: TrackHit | null;
  px: Point;
  flip: boolean;
}

/**
 * Keys a stake by seat, bet and whether it is held en prison — one seat can
 * have both on the same bet — so a stake before the settlement can be matched
 * to what became of it. A settlement's prisoner outcomes are FREED and
 * CONFISCATED; everything else was a free stake.
 */
const stakeKey = (s: Stake) => `${s.seat}|${s.bet}|${s.prison ? 'p' : 'f'}`;
const settledKey = (x: StakeSettlement) =>
  `${x.seat}|${x.bet}|${x.outcome === 'FREED' || x.outcome === 'CONFISCATED' ? 'p' : 'f'}`;

const losing = (x: StakeSettlement) => x.outcome === 'LOSE' || x.outcome === 'HALF' || x.outcome === 'CONFISCATED';
const paying = (x: StakeSettlement) => x.outcome === 'WIN' || x.outcome === 'FREED';

const REDUCED = '(prefers-reduced-motion: reduce)';
function subscribeReduced(cb: () => void): () => void {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function useReducedMotion(): boolean {
  return React.useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

/** What a hover is *of*, so a pointer moving within one bet's zone does not re-render the table. */
function hoverKey(h: Hover | null): string {
  if (!h) return '';
  if (h.hit) return `b:${h.hit.bet.id}:${h.hit.courtesy ? 1 : 0}`;
  return h.track ? `t:${JSON.stringify(h.track.call)}` : '';
}

export function Surface({
  trackOpen,
  onTrackClose,
  onGeometry,
}: {
  trackOpen: boolean;
  onTrackClose: () => void;
  /** Told which geometry the felt chose, so the header and the control bar can carry what COMPACT leaves off the cloth. */
  onGeometry: (kind: RouletteGeometry['kind']) => void;
}) {
  const table = useGame((s) => s.table);
  const prefs = useGame((s) => s.prefs);
  const wheel = useGame((s) => s.wheel);
  const winner = useGame(winningPocket);
  const stage = useGame((s) => s.stage);
  const closeUp = useGame((s) => s.closeUp);
  const showing = useGame((s) => s.showing);
  const placed = useGame((s) => s.placed);
  const reduced = useReducedMotion();

  const boxRef = React.useRef<HTMLDivElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState({ width: 0, height: 0 });
  React.useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setBox((prev) => (Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5 ? prev : { width, height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [hover, setHover] = React.useState<Hover | null>(null);
  const [sheetHover, setTrackHover] = React.useState<TrackHit | null>(null);
  const [finale, setFinale] = React.useState<CallBet | null>(null);
  const [pressed, setPressed] = React.useState(false);

  const rules = table.rules;
  const layout = layoutFor(rules.wheel, rules.topLine);
  const g = geometryFor(box.width, box.height, rules.wheel);
  const outer = outerSize(g);
  const scale = box.width === 0 ? 1 : Math.min(box.width / outer.w, box.height / outer.h);
  const open = betsAreOpen({ table, stage });
  const armed = table.seats.find((s) => s.id === prefs.armed && s.occupied) ?? table.seats.find((s) => s.occupied) ?? null;

  // One decision about the geometry, shared with the page: the felt's.
  const kind = g.kind;
  React.useEffect(() => onGeometry(kind), [kind, onGeometry]);

  // Keyed on the colours themselves, so the tray's memo survives renders that change nothing.
  const colourKey = table.seats.map((s) => `${s.id}:${s.colour}:${s.occupied ? 1 : 0}`).join(',');
  const seatColours = React.useMemo(
    () =>
      colourKey.split(',').map((part) => {
        const [id, colour] = part.split(':');
        return { id: id as SeatId, colour: Number(colour) };
      }),
    [colourKey],
  );
  const trayColours = React.useMemo(
    () => colourKey.split(',').filter((p) => p.endsWith(':1')).map((p) => Number(p.split(':')[1])),
    [colourKey],
  );

  /* ---------------- pointer ---------------- */

  const read = (e: React.PointerEvent | React.MouseEvent): Hover | null => {
    const el = layerRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / scale;
    const y = (e.clientY - r.top) / scale;
    const hit = hitTest(g, layout, x, y);
    const track = !hit && g.racetrack ? trackHit(g.racetrack, rules.wheel, x, y, prefs.neighbours) : null;
    if (!hit && !track) return null;
    // The card hangs off the chip's own spot, not the pointer: it holds still while the pointer moves inside a zone.
    const px = hit ? { x: r.left + hit.anchor.x * scale, y: r.top + hit.anchor.y * scale } : { x: e.clientX, y: e.clientY };
    return { hit, track, px, flip: px.x + 260 > window.innerWidth };
  };

  const onMove = (e: React.PointerEvent) => {
    const next = read(e);
    setHover((prev) => (hoverKey(prev) === hoverKey(next) ? prev : next));
  };

  /*
   * A long press takes a bet down on a touch screen, where there is no right
   * click. The press is timed from the finger going down; if it fires, the
   * click the finger's lift would make is swallowed so it does not put the
   * chip straight back.
   */
  const press = React.useRef<{ timer: ReturnType<typeof setTimeout> | null; fired: boolean }>({ timer: null, fired: false });
  const cancelPress = () => {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const onDown = (e: React.PointerEvent) => {
    setPressed(true);
    press.current.fired = false;
    cancelPress();
    if (e.pointerType !== 'touch') return;
    const id = read(e)?.hit?.bet.id;
    if (!id) return;
    press.current.timer = setTimeout(() => {
      press.current.fired = true;
      if (betsAreOpen(useGame.getState())) useGame.getState().removeBet(id);
    }, 450);
  };

  const onClick = (e: React.MouseEvent) => {
    if (press.current.fired) {
      press.current.fired = false;
      return;
    }
    const at = read(e);
    if (!at) return;
    const s = useGame.getState();
    if (!open) {
      s.toast(stage === 'IDLE' ? 'The layout is closed.' : 'No more bets.', 'warn');
      return;
    }
    if (at.hit) s.addBet(at.hit.bet.id);
    else if (at.track) s.addCall(at.track.call);
  };

  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    // Android raises a context menu on the same long press the timer is handling: one removal, not two.
    if (press.current.timer || press.current.fired) return;
    const id = read(e)?.hit?.bet.id;
    if (id && open) useGame.getState().removeBet(id);
  };

  /* ---------------- light and tooltip ---------------- */

  // A sheet can close without pointerleave (Escape, resize or Spin).
  const sheetOpen = kind === 'COMPACT' && trackOpen;
  const trackHover = sheetOpen ? sheetHover : null;
  const onTrack = hover?.track ?? trackHover;
  const showFinales = rules.wheel === 'EUROPEAN' && (!!g.racetrack || sheetOpen);
  const trackCall = onTrack?.call ?? (showFinales && open ? finale : null);
  const finales = showFinales ? (
    <FinaleStrip
      wheel={rules.wheel}
      chip={prefs.chip}
      blocked={!open}
      onHover={setFinale}
      onPick={(call) => {
        const s = useGame.getState();
        if (betsAreOpen(s) && s.table.rules.wheel === 'EUROPEAN') s.addCall(call);
      }}
    />
  ) : null;
  const marked = showing && reached(showing, 'DOLLY') && !reached(showing, 'LIFT') ? showing.pocket : null;
  const light: FeltLight | null = hover?.hit
    ? { bets: [hover.hit.bet.id], blocked: !open }
    : trackCall
      ? { bets: callBets(trackCall, rules), blocked: !open, section: onTrack?.kind === 'SECTION' ? onTrack.section : null }
      : marked !== null
        ? { bets: [], pockets: [marked] }
        : null;
  const sheetLight = sheetOpen && trackCall ? lightSets(layout, callBets(trackCall, rules)) : null;
  const choice = armed?.prisonChoice ?? 'PRISON';
  const info: BetInfo | null = hover?.hit
    ? describeBet(hover.hit.bet, rules, { courtesy: hover.hit.courtesy, choice })
    : trackCall
      ? describeCall(trackCall, rules)
      : null;

  /* ---------------- the stakes, in the dealer's order ---------------- */

  const inside = (bet: string) => layout.byId.get(bet)?.inside ?? true;
  // A loser leaves on its own beat: outside first, then inside.
  const sweptBy = (x: StakeSettlement) => reached(showing, inside(x.bet) ? 'SWEPT_INSIDE' : 'SWEPT_OUTSIDE');
  const paidBy = (x: StakeSettlement) => reached(showing, inside(x.bet) ? 'PAID_INSIDE' : 'PAID_OUTSIDE');

  const outcomes = new Map<string, StakeSettlement>();
  for (const x of showing?.sequence ?? []) outcomes.set(settledKey(x), x);
  const gone = (s: Stake) => {
    const o = outcomes.get(stakeKey(s));
    return Boolean(o && losing(o) && sweptBy(o));
  };

  // Until the dealer's hand reaches them, the losers are still on the layout.
  const shown: readonly Stake[] = showing ? showing.before.filter((s) => !gone(s)) : table.stakes;
  const stacks = groupStakes(shown, seatColours, g, layout);
  // Two sweeps, two lists: an outside ghost's delay must not change when the inside sweep joins it.
  const ghostsOut = showing ? groupStakes(showing.before.filter((s) => gone(s) && !inside(s.bet)), seatColours, g, layout) : [];
  const ghostsIn = showing ? groupStakes(showing.before.filter((s) => gone(s) && inside(s.bet)), seatColours, g, layout) : [];

  const figures: Array<{ key: string; at: Point; text: string; tone: 'win' | 'push' }> = [];
  const winners: Array<{ key: string; at: Point; delay: number }> = [];
  showing?.sequence.forEach((x, i) => {
    const shownNow = x.outcome === 'HALF' ? sweptBy(x) : paying(x) && paidBy(x);
    if (!shownNow) return;
    const at = betAnchor(g, layout, x.bet);
    if (!at) return;
    const key = `${showing.n}-${i}`;
    const text = x.outcome === 'WIN' ? `+${fmt(x.won)}` : x.outcome === 'HALF' ? `${fmt(x.returned)} back` : 'freed';
    figures.push({ key, at, text, tone: x.outcome === 'WIN' ? 'win' : 'push' });
    if (x.outcome === 'WIN') {
      // Inside winners are paid street by street from the foot, straight-ups last; outside ones far to near.
      const delay = inside(x.bet) ? payInsideStagger(anchorStreet(g, rules.wheel, at), x.bet.startsWith('straight:')) : payOutsideStagger(winners.length);
      winners.push({ key, at, delay });
    }
  });

  /* ---------------- the board lags the dolly ---------------- */

  const dollyDown = reached(showing, 'DOLLY');
  const history = showing && !dollyDown ? table.history.slice(0, -1) : table.history;
  const spins = showing && !dollyDown ? table.spins - 1 : table.spins;

  const hitCell = showing && dollyDown ? cellShape(g, rules.wheel, showing.pocket) : null;
  const ghostAt = open && hover?.hit ? hover.hit.anchor : null;
  const veiled = stage === 'CLOSED' || stage === 'LANDED';

  return (
    <div ref={boxRef} className="relative h-full w-full">
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative" style={{ width: outer.w * scale, height: outer.h * scale }}>
          <Felt g={g} layout={layout} light={light} veiled={veiled} trayColours={trayColours} defs={<FxDefs />}>
            {hitCell ? (
              <g key={`hit-${showing!.n}`} className="fx-hit-cell" data-fx="hit-cell">
                <path d={hitCell.d} fill="var(--hit-light)" fillOpacity={0.3} />
                <path d={hitCell.d} fill="none" stroke="#ffe9a3" strokeWidth={3} filter="url(#fxGlow)" />
                <path d={hitCell.d} fill="none" stroke="#fff6d8" strokeWidth={1.6} />
              </g>
            ) : null}
            {showing ? <BoxFlashes showing={showing} g={g} wheel={rules.wheel} /> : null}
          </Felt>

          <div
            ref={layerRef}
            className="absolute left-0 top-0 origin-top-left"
            style={{ width: g.w, height: g.h, transform: `translate(${g.rail * scale}px, ${g.rail * scale}px) scale(${scale})` }}
          >
            {/* The close-up's scrim sits under the wheel and over everything else. */}
            <div className={cn('fx-scrim pointer-events-none absolute inset-0', closeUp && !reduced && 'fx-scrim--on')} />

            <div
              className="pointer-events-none absolute"
              style={{
                left: g.closeUp.cx - g.closeUp.size / 2,
                top: g.closeUp.cy - g.closeUp.size / 2,
                width: g.closeUp.size,
                height: g.closeUp.size,
                zIndex: closeUp ? 40 : 1,
              }}
            >
              <LazyWheelStage
                kind={rules.wheel}
                winner={winner}
                law={wheel.law}
                lawStart={wheel.lawStart}
                rest={wheel.rest}
                spin={wheel.spin}
                closeUp={closeUp && !reduced}
                reducedMotion={reduced}
                restTransform={restTransformFor(g.wheel, g.closeUp)}
                layerScale={scale}
              />
            </div>

            {g.racetrack && finales ? (
              <div className="absolute z-[31]" style={{ left: g.racetrack.x, top: g.racetrack.y + g.racetrack.h + 5, width: g.racetrack.w, height: 32 }}>
                {finales}
              </div>
            ) : null}
            <Plates g={g} showing={showing} />

            {g.marquee ? <Marquee g={g} history={history} spins={spins} limits={rules.limits} fresh={dollyDown} /> : null}

            {stacks.map((s) => (
              <WheelStackSvg
                // A stake chips just arrived on is keyed anew, so it drops in; any other change leaves it be.
                key={placed.bets.includes(s.bet) ? `${s.key}-${placed.stamp}` : s.key}
                prison={s.prison}
                segments={stackSegments(s.row, rules.limits.minChip, g.maxChips)}
                r={g.chipR}
                label={stackLabelled(g, layout.byId.get(s.bet)!) ? chipLabel(s.total) : undefined}
                underMin={s.underMin && stage === 'IDLE' ? !layout.byId.get(s.bet)!.inside && s.row.some((r) => r.amount > 0 && r.amount < rules.limits.minOutside) : false}
                seed={Math.round(s.at.x)}
                className="chip-drop pointer-events-none absolute"
                style={{ left: s.at.x + s.box.minX, top: s.at.y + s.box.minY }}
              />
            ))}

            {[
              ...ghostsOut.map((x, i) => ({ ...x, delay: payOutsideStagger(i) / 4 })),
              // Inside losers go street by street from the foot toward the wheel, as the dealer's hand clears them.
              ...ghostsIn.map((x) => ({ ...x, delay: sweepStagger(anchorStreet(g, rules.wheel, x.at)) })),
            ].map((s) => (
              <WheelStackSvg
                key={`gone-${showing!.n}-${s.key}`}
                segments={stackSegments(s.row, rules.limits.minChip, g.maxChips)}
                r={g.chipR}
                seed={Math.round(s.at.x)}
                className="fx-swept pointer-events-none absolute"
                style={{ left: s.at.x + s.box.minX, top: s.at.y + s.box.minY, ['--fx-delay' as string]: `${s.delay}ms` }}
              />
            ))}

            {winners.map((w) => (
              <div
                key={`glow-${showing!.n}-${w.key}`}
                data-fx="glows"
                className="fx-win-ring pointer-events-none absolute rounded-full"
                style={{
                  left: w.at.x - g.chipR * 1.55,
                  top: w.at.y - g.chipR * 1.55,
                  width: g.chipR * 3.1,
                  height: g.chipR * 3.1,
                  ['--fx-delay' as string]: `${w.delay}ms`,
                }}
              />
            ))}

            {figures.map((f, i) => (
              <div
                key={f.key}
                className={cn('fx-figure pointer-events-none absolute font-mono font-bold whitespace-nowrap', f.tone === 'win' ? 'text-win' : 'text-push')}
                style={{ left: f.at.x, top: f.at.y - g.chipR * 1.6, fontSize: g.kind === 'FULL' ? 20 : 22, ['--fx-delay' as string]: `${i * 50}ms` }}
              >
                {f.text}
              </div>
            ))}

            {showing ? <Flights showing={showing} g={g} layout={layout} seats={table.seats} /> : null}
            {showing && hitCell ? (
              <StraightUpBurst key={`burst-${showing.n}`} showing={showing} at={hitCell.centre} loud={bigWin(showing, rules.limits.minInside)} />
            ) : null}
            {showing && reached(showing, 'PAID_INSIDE') && bigWin(showing, rules.limits.minInside) ? <Wash key={`wash-${showing.n}`} g={g} /> : null}
            {stage === 'CLOSED' ? <Wave key={`wave-${table.spins}`} g={g} wheel={rules.wheel} /> : null}

            {showing && dollyDown && hitCell ? (
              <Dolly key={`dolly-${showing.n}`} at={hitCell.centre} r={g.chipR} lifting={reached(showing, 'LIFT')} />
            ) : null}

            {ghostAt ? (
              <svg className="pointer-events-none absolute overflow-visible" style={{ left: ghostAt.x, top: ghostAt.y }} width={1} height={1} aria-hidden>
                <GhostChip r={g.chipR} colour={armed?.colour ?? 0} pressed={pressed} />
              </svg>
            ) : null}

            {stage === 'CLOSED' ? <NoMoreBets g={g} /> : null}

            {showing && showing.closeUp && showing.beat === 'RESULT' ? <ResultPlate g={g} pocket={showing.pocket} /> : null}

            <KeyboardLayout g={g} layout={layout} open={open} colour={armed?.colour ?? 0} />

            <div
              className={cn('absolute inset-0', hover ? (open ? 'felt-hit' : 'felt-hit felt-hit--blocked') : '')}
              style={{ zIndex: 30 }}
              onPointerMove={onMove}
              onPointerLeave={() => {
                setHover(null);
                setPressed(false);
                cancelPress();
              }}
              onPointerDown={onDown}
              onPointerUp={() => {
                setPressed(false);
                cancelPress();
              }}
              onPointerCancel={cancelPress}
              onClick={onClick}
              onContextMenu={onContext}
            />
          </div>
        </div>
      </div>

      {sheetOpen ? (
        <div className="absolute inset-x-2 bottom-1 z-40 mx-auto max-w-[900px] rounded-2xl border border-white/10 bg-pit-900/92 p-1.5 shadow-2xl backdrop-blur">
          <button
            type="button"
            onClick={onTrackClose}
            className="absolute -top-3 -right-1 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-pit-800 text-sm text-pit-200 shadow-lg hover:text-pit-100"
            aria-label="Close the racetrack"
          >
            ✕
          </button>
          <Racetrack
            wheel={rules.wheel}
            neighbours={prefs.neighbours}
            full={sheetLight?.full}
            faint={sheetLight?.faint}
            section={trackHover?.kind === 'SECTION' ? trackHover.section : null}
            blocked={!open}
            onHover={setTrackHover}
            onPick={(h) => {
              if (open) useGame.getState().addCall(h.call);
            }}
          />
          {finales ? <div className="mt-1 h-8">{finales}</div> : null}
        </div>
      ) : null}

      {/* The card is for choosing a bet; once the layout closes it would only cover the spin. */}
      {hover && info && open ? (
        <div
          className="pointer-events-none fixed z-50"
          style={{ left: hover.px.x + (hover.flip ? -14 : 14), top: hover.px.y - 14, translate: hover.flip ? '-100% -100%' : '0 -100%' }}
        >
          <BetTooltip
            info={info}
            seat={
              armed
                ? {
                    name: armed.name,
                    colour: armed.colour,
                    on: hover.hit ? table.stakes.filter((s) => s.seat === armed.id && s.bet === hover.hit!.bet.id).reduce((n, s) => n + s.amount, 0) : 0,
                    adds: open ? prefs.chip : null,
                    reason: open ? null : 'No more bets',
                  }
                : null
            }
          />
        </div>
      ) : null}
    </div>
  );
}

/** A win that stops the pit: a seat netting a hundred times the table minimum. */
function bigWin(showing: Showing, minimum: number): boolean {
  return showing.settlements.some((x) => x.net >= minimum * 100);
}

/* ------------------------------------------------------------------ *
 * Stacks
 * ------------------------------------------------------------------ */

interface StackView {
  key: string;
  bet: string;
  at: Point;
  row: Array<{ colour: number; amount: number }>;
  total: number;
  box: { minX: number; minY: number };
  prison: boolean;
  underMin: boolean;
}

/** Every seat's chips on one position form one stack, seat 1 at the base, as a real layout has them. */
function groupStakes(
  stakes: readonly Stake[],
  seats: ReadonlyArray<{ id: SeatId; colour: number }>,
  g: RouletteGeometry,
  layout: ReturnType<typeof layoutFor>,
): StackView[] {
  // A stake held en prison is its own stack beside the free one, with the prison marker, not a glow on the whole pile.
  const byBet = new Map<string, { bet: string; amounts: Map<SeatId, number>; prison: boolean }>();
  for (const s of stakes) {
    const key = `${s.bet}|${s.prison ? 'p' : 'f'}`;
    const entry = byBet.get(key) ?? { bet: s.bet, amounts: new Map(), prison: Boolean(s.prison) };
    entry.amounts.set(s.seat, (entry.amounts.get(s.seat) ?? 0) + s.amount);
    byBet.set(key, entry);
  }
  const out: StackView[] = [];
  for (const [key, { bet, amounts, prison }] of byBet) {
    const anchor = betAnchor(g, layout, bet);
    if (!anchor) continue;
    const at = prison ? { x: anchor.x - g.chipR * 1.8, y: anchor.y + g.chipR * 0.7 } : anchor;
    const row = seats.filter((s) => (amounts.get(s.id) ?? 0) > 0).map((s) => ({ colour: s.colour, amount: amounts.get(s.id)! }));
    const total = row.reduce((n, r) => n + r.amount, 0);
    const chips = Math.min(g.maxChips, Math.max(row.length, 1));
    out.push({ key, bet, at, row, total, box: wheelStackBox(chips, g.chipR), prison, underMin: true });
  }
  return out.sort((a, b) => paintOrder(a.at, b.at));
}

/* ------------------------------------------------------------------ *
 * Seats along the rail
 * ------------------------------------------------------------------ */

function Plates({ g, showing }: { g: RouletteGeometry; showing: Showing | null }) {
  // The plates show the money the ball rested on until the dealer pays the inside.
  const table = useShownTable();
  const armedId = useGame((s) => s.prefs.armed);
  const seats = table.seats.filter((s) => s.occupied);
  const rects = plateRects(g, Math.min(5, seats.length + (seats.length < 5 ? 1 : 0)));
  if (rects.length === 0) return null;
  const empty = table.seats.find((s) => !s.occupied);
  return (
    <>
      {seats.map((seat, i) => {
        const r = rects[i];
        const active = seat.id === armedId;
        const net = reached(showing, 'PAID_INSIDE') && showing ? showing.settlements.find((x) => x.seat === seat.id)?.net : undefined;
        return (
          <button
            key={seat.id}
            type="button"
            onClick={() => useGame.getState().arm(seat.id)}
            className={cn(
              'absolute flex items-center gap-3 rounded-lg px-3 text-left transition-colors',
              active ? 'border border-brass-400/60 bg-white/6' : 'border border-transparent hover:bg-white/4',
            )}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: 31 }}
            aria-pressed={active}
            aria-label={`${seat.name}: ${fmt(seat.bankroll)}. Bet with this seat's chips.`}
          >
            <WheelStackSvg segments={[{ colour: seat.colour, chips: 1 }]} r={16} style={{ translate: active ? '0 -3px' : undefined }} />
            <span className="leading-tight">
              <span className={cn('block font-display text-[15px] tracking-[0.16em] uppercase', active ? 'text-brass-300' : 'text-white/55')}>{seat.name}</span>
              <span className="block font-mono text-[15px] text-white/70">{fmt(seat.bankroll)}</span>
              <span className="block text-[13px] text-pit-400">on layout {fmt(onLayout(table, seat.id))}</span>
            </span>
            {net !== undefined ? (
              <span
                key={`net-${showing!.n}`}
                className={cn('fx-figure absolute -top-3 right-2 font-mono text-[18px] font-bold', net > 0 ? 'text-win' : net < 0 ? 'text-lose' : 'text-push')}
              >
                {fmtSigned(net)}
              </span>
            ) : null}
          </button>
        );
      })}
      {empty && rects[seats.length] ? (
        <button
          type="button"
          onClick={() => useGame.getState().sit(empty.id, true)}
          className="absolute flex items-center justify-center rounded-lg border border-dashed border-white/25 bg-black/30 font-display text-[15px] tracking-[0.2em] text-white/55 uppercase transition-colors hover:border-brass-500/60 hover:text-brass-300"
          style={{ left: rects[seats.length].x, top: rects[seats.length].y, width: rects[seats.length].w, height: rects[seats.length].h, zIndex: 31 }}
        >
          + Sit
        </button>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * The table reacting
 * ------------------------------------------------------------------ */

function FxDefs() {
  return (
    <filter id="fxGlow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="4" />
    </filter>
  );
}

/**
 * The dolly: a brass base and a crystal dome, set down on the winning number
 * on top of whatever chips are there, the way a dealer places it.
 */
function Dolly({ at, r, lifting }: { at: Point; r: number; lifting: boolean }) {
  const s = r / 17;
  return (
    <div className="pointer-events-none absolute" data-fx="dolly" style={{ left: at.x, top: at.y, zIndex: 25 }}>
      <svg className={cn('overflow-visible', lifting ? 'fx-dolly-lift' : 'fx-dolly-drop')} width={1} height={1} aria-hidden>
        <defs>
          <radialGradient id="dollyDome" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.95)" />
            <stop offset="60%" stopColor="rgba(210,235,255,0.32)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.08)" />
          </radialGradient>
          <linearGradient id="dollyBrass" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f0d484" />
            <stop offset="55%" stopColor="#c9a227" />
            <stop offset="100%" stopColor="#6b5414" />
          </linearGradient>
        </defs>
        <g transform={`scale(${s})`}>
          <ellipse cx={0} cy={6} rx={18} ry={6} fill="#010f07" opacity={0.5} />
          <ellipse cx={0} cy={2} rx={15} ry={5.5} fill="url(#dollyBrass)" />
          <rect x={-3.5} y={-8} width={7} height={10} fill="url(#dollyBrass)" />
          <circle cx={0} cy={-16} r={11} fill="url(#dollyDome)" stroke="rgba(255,255,255,0.55)" strokeWidth={0.8} />
          <circle cx={-3.5} cy={-20} r={2} fill="#fff" opacity={0.9} />
        </g>
      </svg>
      <span className="fx-dolly-ring" />
      <span className="fx-dolly-ring fx-dolly-ring--late" />
    </div>
  );
}

function NoMoreBets({ g }: { g: RouletteGeometry }) {
  const x = g.grid.x + (g.w - g.grid.x) / 2;
  return (
    <div
      className="fx-banner pointer-events-none absolute rounded-full border border-[rgba(242,193,78,.5)] bg-[rgba(6,10,8,.85)] px-5 py-1 font-display font-semibold tracking-[0.32em] text-brass-300 uppercase whitespace-nowrap"
      data-fx="banner"
      style={{ left: x, top: g.kind === 'FULL' ? 6 : 4, fontSize: g.kind === 'FULL' ? 20 : 24, zIndex: 45, translate: '-50% 0' }}
    >
      No more bets
    </div>
  );
}

/**
 * The number, big, over the close-up: the colour, and which outside boxes it
 * hits, so the table learns the layout from its own results.
 */
function ResultPlate({ g, pocket }: { g: RouletteGeometry; pocket: Pocket }) {
  const colour = colourOf(pocket);
  const n = pocket <= 36 ? pocket : 0;
  const facts =
    colour === 'GREEN'
      ? 'GREEN · EVERY OUTSIDE BET LOSES'
      : [colour, n % 2 ? 'ODD' : 'EVEN', n <= 18 ? '1-18' : '19-36'].join(' · ');
  const more = colour === 'GREEN' ? '' : `${['1ST', '2ND', '3RD'][Math.floor((n - 1) / 12)]} 12 · COLUMN ${((n - 1) % 3) + 1}`;
  const at = g.kind === 'FULL' ? { x: 1010, y: 350, w: 260 } : { x: 1090, y: 230, w: 230 };
  return (
    <div
      className="fx-result pointer-events-none absolute rounded-2xl border border-white/12 bg-[rgba(5,7,10,.88)] px-5 py-4 text-center shadow-2xl"
      data-fx="result"
      style={{ left: at.x, top: at.y, width: at.w, translate: '-50% -50%', zIndex: 46 }}
    >
      <div
        className="font-display font-bold leading-none"
        style={{
          fontSize: 96,
          color: colour === 'RED' ? 'var(--led-red)' : colour === 'GREEN' ? 'var(--led-green)' : 'var(--led-white)',
          textShadow: '0 0 18px currentColor',
        }}
      >
        {pocketLabel(pocket)}
      </div>
      <div className="mt-2 font-display text-[17px] tracking-[0.2em] text-pit-100">{facts}</div>
      {more ? <div className="mt-1 font-display text-[14px] tracking-[0.2em] text-pit-400">{more}</div> : null}
    </div>
  );
}

