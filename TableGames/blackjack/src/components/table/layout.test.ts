/**
 * The table fits on the table.
 *
 * Both geometries, every seat, every number of side bets. These are the
 * overlaps a screenshot of the default preset does not show: it books two side
 * bets, and the row only reaches the rail at six.
 */

import { describe, expect, it } from 'vitest';
import {
  clothBottom,
  COMPACT,
  FULL,
  geometryFor,
  outerSize,
  payPoint,
  sideSpot,
  tableShape,
  tableViewBox,
} from './layout';

const GEOMETRIES = [
  ['full', FULL],
  ['compact', COMPACT],
] as const;

describe.each(GEOMETRIES)('the %s table', (_name, g) => {
  it('keeps the rail in a margin outside the playing surface', () => {
    const [x, y, w, h] = tableViewBox(g).split(' ').map(Number);
    // The wood is the cloth grown by exactly the margin, so it touches the
    // viewBox and never crosses it.
    expect([x, y]).toEqual([-g.rail, -g.rail]);
    expect(x + w).toBe(g.w + g.rail);
    expect(y + h).toBe(g.h + g.rail);
    expect(outerSize(g)).toEqual({ w, h });
    expect(tableShape(g, g.rail).startsWith(`M ${x} ${y} H ${x + w}`)).toBe(true);
    expect(g.arcTop + g.arcRy + g.rail).toBeLessThanOrEqual(y + h);
  });

  it('keeps every side-bet box on the cloth and out of the next seat', () => {
    const { w, h } = g.sideBox;
    for (let n = 1; n <= 6; n++) {
      g.seats.forEach((seat, s) => {
        for (let i = 0; i < n; i++) {
          const c = sideSpot(g, s, i, n);
          for (const x of [c.x - w / 2, c.x + w / 2]) {
            expect(c.y + h / 2, `seat ${s}, box ${i} of ${n}`).toBeLessThan(clothBottom(g, x));
          }
          // And clear of the circle above it.
          const nearestX = Math.max(c.x - w / 2, Math.min(seat.x, c.x + w / 2));
          expect(Math.hypot(nearestX - seat.x, c.y - h / 2 - seat.y)).toBeGreaterThanOrEqual(g.circle);
        }
        const next = g.seats[s + 1];
        if (next) {
          expect(sideSpot(g, s, n - 1, n).x + w / 2).toBeLessThan(sideSpot(g, s + 1, 0, n).x - w / 2);
        }
      });
    }
  });

  it('lays the row out as a mirror image either side of the dealer', () => {
    for (let i = 0; i < 6; i++) {
      const left = sideSpot(g, 0, i, 6);
      const right = sideSpot(g, 2, 5 - i, 6);
      expect(left.x + right.x).toBeCloseTo(g.w, 6);
      expect(left.y).toBeCloseTo(right.y, 6);
    }
  });

  it('pays inside the circle', () => {
    g.seats.forEach((seat, i) => {
      const p = payPoint(g, i);
      expect(Math.hypot(p.x - seat.x, p.y - seat.y) + g.chip * 0.42).toBeLessThan(g.circle);
    });
  });
});

describe('geometryFor', () => {
  it('gives a phone in landscape the shallow table and a desktop the full one', () => {
    expect(geometryFor(828, 290)).toBe(COMPACT);
    expect(geometryFor(1120, 760)).toBe(FULL);
    // Before the container has been measured.
    expect(geometryFor(0, 0)).toBe(FULL);
  });
});
