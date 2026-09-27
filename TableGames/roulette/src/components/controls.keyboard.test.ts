/**
 * The one piece of the keyboard handler worth testing on its own.
 *
 * Carried over from three-card-poker, which carried it from blackjack, where
 * two rounds of judging landed on this decision from opposite sides — the
 * game swallowing Enter from a focused header button, and then the fix
 * swallowing Space from the felt after a mouse click. At this table Space
 * spins the ball, so the same decision guards a whole spin's worth of money.
 *
 * The elements are stubs rather than real DOM: `closest` and `matches` are the
 * only two things the function asks of them.
 */

import { describe, expect, it } from 'vitest';
import { ignoresGameKey } from './Controls';

/** A stand-in for a focused element, with only what the function reads. */
function el(tagName: string, opts: { control?: boolean; focusVisible?: boolean; throws?: boolean } = {}): Element {
  const self = {
    tagName,
    closest: (sel: string) => (opts.control && sel.includes('button') ? self : null),
    matches: (sel: string) => {
      if (opts.throws) throw new Error('no :focus-visible here');
      return sel === ':focus-visible' && opts.focusVisible === true;
    },
  };
  return self as unknown as Element;
}

describe('who owns a keystroke', () => {
  it('leaves a form field entirely alone', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(ignoresGameKey('u', el(tag))).toBe(true);
      expect(ignoresGameKey(' ', el(tag))).toBe(true);
      expect(ignoresGameKey('enter', el(tag))).toBe(true);
    }
  });

  it('yields Enter and Space to a control the keyboard is on', () => {
    // Tab to "Bets", press Enter: the dialog opens, and no ball is spun.
    const tabbedTo = el('BUTTON', { control: true, focusVisible: true });
    expect(ignoresGameKey('enter', tabbedTo)).toBe(true);
    expect(ignoresGameKey(' ', tabbedTo)).toBe(true);
  });

  it('keeps Space for the table when a button merely holds focus from a click', () => {
    // Click Spin with a mouse, and Space still spins the next one.
    const clicked = el('BUTTON', { control: true, focusVisible: false });
    expect(ignoresGameKey(' ', clicked)).toBe(false);
    expect(ignoresGameKey('enter', clicked)).toBe(false);
  });

  it('never yields a single-key shortcut, whatever holds focus', () => {
    for (const key of ['u', 'x', 'r', 'd', '1', '6', '[', ']', 'b', ',', '?']) {
      expect(ignoresGameKey(key, el('BUTTON', { control: true, focusVisible: true })), key).toBe(false);
    }
  });

  it('keeps everything when nothing is focused', () => {
    expect(ignoresGameKey(' ', null)).toBe(false);
    expect(ignoresGameKey(' ', el('DIV'))).toBe(false);
  });

  it('yields, rather than spins, where the browser cannot say what is focus-visible', () => {
    expect(ignoresGameKey(' ', el('BUTTON', { control: true, throws: true }))).toBe(true);
  });
});
