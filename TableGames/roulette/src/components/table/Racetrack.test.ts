import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { WheelKind } from '@/lib/engine/types';
import { FinaleStrip } from './Racetrack';

function strip(wheel: WheelKind, blocked = false) {
  return renderToStaticMarkup(createElement(FinaleStrip, { wheel, blocked, chip: 500, onHover: vi.fn(), onPick: vi.fn() }));
}

describe('Finales en plein', () => {
  it('offers ten priced buttons on single zero only, including zero and three-chip endings', () => {
    const html = strip('EUROPEAN');
    expect(html.match(/<button/g)).toHaveLength(10);
    expect(html).toContain('Finale 0 · 0, 10, 20, 30 · $20 total');
    expect(html).toContain('Finale 9 · 9, 19, 29 · $15 total');
    expect(strip('EUROPEAN', true).match(/disabled=/g)).toHaveLength(10);
    expect(strip('AMERICAN')).toBe('');
    expect(strip('TRIPLE')).toBe('');
  });
});
