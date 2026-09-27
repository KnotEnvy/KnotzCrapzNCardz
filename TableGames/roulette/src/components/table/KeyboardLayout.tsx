'use client';

/**
 * The layout, for a player on the keyboard.
 *
 * The felt answers a pointer through one transparent hit layer; that layer is
 * no use to a keyboard, which is how the first play-test found a table on
 * which a keyboard player could spin and repeat bets but never place one.
 * This is the keyboard's own way in, under the pointer's layer so a mouse
 * never meets it:
 *
 * - The numbers are one focusable grid with a cursor. The arrows move it the
 *   way the layout reads — along a row toward the foot, across a street —
 *   and on into the zeros at the head. Enter or Space bets the number straight
 *   up; Shift and an arrow bets the split in that direction; Delete takes the
 *   straight-up bet back down.
 * - Every outside box (columns, dozens, the even-money row) is a button of its
 *   own, one Tab stop each, named as the dealer would call it.
 */

import * as React from 'react';
import { betAnchor, outsideBoxes, type RouletteGeometry } from '@/components/table/layout';
import { gridOf, insideBetId, numberAt, type Layout } from '@/lib/engine/bets';
import { DOUBLE_ZERO, TRIPLE_ZERO, ZERO, type Pocket } from '@/lib/engine/types';
import { pocketCall, pocketLabel } from '@/lib/engine/wheel';
import { useGame } from '@/lib/store/useGame';

type Dir = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** Where the cursor goes from `p`, on this wheel's layout; null at an edge. */
function step(p: Pocket, dir: Dir, layout: Layout): Pocket | null {
  const wheel = layout.wheel;
  if (p === ZERO || p === DOUBLE_ZERO || p === TRIPLE_ZERO) {
    if (dir === 'ArrowRight') {
      if (wheel === 'EUROPEAN') return 2;
      // The logo box sits beyond 0 and 00 on the triple-zero layout; right of it is the 0.
      return p === TRIPLE_ZERO ? ZERO : p === DOUBLE_ZERO ? 3 : 1;
    }
    if (wheel === 'EUROPEAN') return null;
    if (dir === 'ArrowUp' && p === ZERO) return DOUBLE_ZERO;
    if (dir === 'ArrowDown' && p === DOUBLE_ZERO) return ZERO;
    if (dir === 'ArrowLeft' && wheel === 'TRIPLE' && p !== TRIPLE_ZERO) return TRIPLE_ZERO;
    return null;
  }
  const { street, row } = gridOf(p);
  switch (dir) {
    case 'ArrowRight':
      return street < 11 ? numberAt(street + 1, row) : null;
    case 'ArrowLeft':
      if (street > 0) return numberAt(street - 1, row);
      if (wheel === 'EUROPEAN') return ZERO;
      return row === 2 ? DOUBLE_ZERO : ZERO;
    case 'ArrowUp':
      return row < 2 ? numberAt(street, row + 1) : null;
    case 'ArrowDown':
      return row > 0 ? numberAt(street, row - 1) : null;
  }
}

export function KeyboardLayout({ g, layout, open, colour }: { g: RouletteGeometry; layout: Layout; open: boolean; colour: number }) {
  const [picked, setCursor] = React.useState<Pocket>(17);
  // A cursor left on 00 or 000 when the table changes to a wheel without it comes back to 17.
  const cursor = layout.byId.has(insideBetId('STRAIGHT', [picked])) ? picked : 17;
  const [focused, setFocused] = React.useState(false);
  const [said, setSaid] = React.useState('');
  const straight = insideBetId('STRAIGHT', [cursor]);
  const at = betAnchor(g, layout, straight);

  const onKey = (e: React.KeyboardEvent) => {
    const s = useGame.getState();
    const key = e.key;
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
      e.preventDefault();
      const next = step(cursor, key, layout);
      if (next === null) return;
      if (e.shiftKey) {
        const split = insideBetId('SPLIT', [cursor, next]);
        if (!layout.byId.has(split)) {
          setSaid(`No split from ${pocketLabel(cursor)} that way.`);
          return;
        }
        if (!open) {
          s.toast('No more bets.', 'warn');
          setSaid('No more bets.');
          return;
        }
        s.addBet(split);
        setSaid(`Split ${pocketLabel(cursor)}-${pocketLabel(next)}.`);
        return;
      }
      setCursor(next);
      setSaid(pocketCall(next));
      return;
    }
    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (open) s.addBet(straight);
      else s.toast('No more bets.', 'warn');
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      if (open) s.removeBet(straight);
    }
  };

  const boxes = outsideBoxes(g, layout.wheel);

  return (
    <>
      <div
        tabIndex={0}
        role="application"
        aria-roledescription="roulette layout"
        aria-label={`Layout, on ${pocketCall(cursor)}. Arrow keys move, Enter bets it straight up, Shift and an arrow bets the split, Delete takes it down.`}
        className="pointer-events-none absolute outline-none"
        style={{ left: g.grid.x, top: g.grid.y, width: g.w - g.grid.x, height: g.grid.cellH * 3, zIndex: 29 }}
        onKeyDown={onKey}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {focused && at ? (
        <div
          className="pointer-events-none absolute rounded-full"
          aria-hidden
          style={{
            left: at.x - g.chipR * 1.5,
            top: at.y - g.chipR * 1.5,
            width: g.chipR * 3,
            height: g.chipR * 3,
            zIndex: 29,
            boxShadow: `0 0 0 3px var(--color-brass-300), 0 0 14px 3px var(--seat-${colour + 1})`,
          }}
        />
      ) : null}
      <div className="sr-only" aria-live="polite">
        {focused ? said : ''}
      </div>
      {boxes.map((b) => {
        const spec = layout.byId.get(b.bet);
        if (!spec) return null;
        return (
          <button
            key={b.bet}
            type="button"
            aria-label={`${spec.name}, pays ${spec.pays} to 1`}
            aria-disabled={!open}
            className="pointer-events-none absolute rounded-md outline-none focus-visible:ring-4 focus-visible:ring-brass-300"
            style={{ left: b.rect.x, top: b.rect.y, width: b.rect.w, height: b.rect.h, zIndex: 29 }}
            onClick={() => {
              const s = useGame.getState();
              if (open) s.addBet(b.bet);
              else s.toast('No more bets.', 'warn');
            }}
          />
        );
      })}
    </>
  );
}
