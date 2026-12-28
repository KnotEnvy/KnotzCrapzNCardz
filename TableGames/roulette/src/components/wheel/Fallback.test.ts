import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { idleLaw } from '@/lib/wheel/rotor';
import { WheelFallback } from './Fallback';

it('draws a single rotor wedge only with a result, including all three greens', () => {
  const render = (winner: number | null) => renderToStaticMarkup(createElement(WheelFallback, {
    kind: 'TRIPLE', winner, law: idleLaw({ angle: 0, omega: 1 }), lawStart: 0, rest: null, spin: null, reducedMotion: true,
  }));
  expect(render(null)).not.toContain('winning-wedge');
  const wedges = [0, 37, 38].map((p) => render(p).match(/data-fx="winning-wedge".*?<\/g>/g));
  for (const matches of wedges) expect(matches).toHaveLength(1);
  expect(new Set(wedges.flat()).size).toBe(3);
});
