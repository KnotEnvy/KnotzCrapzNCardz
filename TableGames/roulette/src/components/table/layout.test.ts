import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { callPockets, layoutFor, type Layout } from '@/lib/engine/bets';
import { presetRules } from '@/lib/engine/rules';
import { DOUBLE_ZERO, WHEEL_KINDS, ZERO, type TopLine, type WheelKind } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';
import { WHEEL_CHIP_COLOURS, inkOn, stackRise, stackSegments } from './Chip';
import { betTitle, callBets, describeBet, describeCall, lightSets } from './hit';
import {
  COMPACT,
  FULL,
  SHEET_TRACK,
  anchorStreet,
  plateRects,
  WELL_SQUASH,
  betAnchor,
  bettingArea,
  cellShape,
  courtesyAnchor,
  frameOf,
  geometryFor,
  hitTest,
  sectionCall,
  trackCells,
  trackFieldCentre,
  trackHit,
  trackRegions,
  zeroPolygon,
  type Point,
  type RouletteGeometry,
} from './layout';

/*
 * The layout is a finite list of places a chip can go, and the felt is the only
 * way a player reaches it. These tests hold the two against each other for
 * every catalogue the engine books: each bet has one place, a pointer on that
 * place means that bet, nothing the pointer can reach is a bet the table does
 * not book, and nothing the table books is out of reach.
 */

const TABLES: ReadonlyArray<{ name: string; wheel: WheelKind; topLine: TopLine }> = [
  { name: 'double zero', wheel: 'AMERICAN', topLine: 'SANDS' },
  { name: 'single zero', wheel: 'EUROPEAN', topLine: 'SANDS' },
  { name: 'triple zero, Sands', wheel: 'TRIPLE', topLine: 'SANDS' },
  { name: 'triple zero, MGM', wheel: 'TRIPLE', topLine: 'MGM' },
];

const GEOMETRIES: readonly RouletteGeometry[] = [FULL, COMPACT];

const CASES = TABLES.flatMap((t) => GEOMETRIES.map((g) => ({ ...t, g, layout: layoutFor(t.wheel, t.topLine) })));

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A small seeded generator, so a failing point is the same point every run. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isGridOnly(layout: Layout, id: string): boolean {
  const spec = layout.byId.get(id)!;
  return spec.inside && spec.pockets.every((p) => p >= 1 && p <= 36);
}

describe('geometryFor', () => {
  it('takes the compact table only for a container shallower than 0.40 of its width', () => {
    expect(geometryFor(0, 0)).toBe(FULL);
    expect(geometryFor(1264, 660)).toBe(FULL);
    expect(geometryFor(1600, 944)).toBe(FULL);
    expect(geometryFor(836, 294)).toBe(COMPACT);
    expect(geometryFor(1000, 399)).toBe(COMPACT);
    expect(geometryFor(1000, 400)).toBe(FULL);
  });
});

describe.each(CASES)('$name on the $g.kind table', ({ g, layout, wheel }) => {
  const area = bettingArea(g, wheel);

  it('gives every bet in the catalogue a place on the layout', () => {
    for (const spec of layout.bets) {
      const at = betAnchor(g, layout, spec.id);
      expect(at, spec.id).not.toBeNull();
      expect(at!.x, spec.id).toBeGreaterThanOrEqual(area.x);
      expect(at!.x, spec.id).toBeLessThanOrEqual(area.x + area.w);
      expect(at!.y, spec.id).toBeGreaterThanOrEqual(area.y);
      expect(at!.y, spec.id).toBeLessThanOrEqual(area.y + area.h);
    }
    expect(betAnchor(g, layout, 'split:0-37')).toBeNull();
  });

  it('never puts two bets on the same point', () => {
    const seen = new Map<string, string>();
    for (const spec of layout.bets) {
      const at = betAnchor(g, layout, spec.id)!;
      const key = `${at.x.toFixed(3)},${at.y.toFixed(3)}`;
      expect(seen.get(key), `${spec.id} shares ${key}`).toBeUndefined();
      seen.set(key, spec.id);
    }
  });

  it('reads a pointer on each bet’s own place as that bet', () => {
    const wrong: string[] = [];
    for (const spec of layout.bets) {
      const at = betAnchor(g, layout, spec.id)!;
      const hit = hitTest(g, layout, at.x, at.y);
      if (hit?.bet.id !== spec.id || hit.courtesy || hit.anchor.x !== at.x || hit.anchor.y !== at.y) {
        wrong.push(`${spec.id} read as ${hit?.bet.id}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('adds to a stack on the numbers wherever its face is clicked', () => {
    // Chips on the felt take no pointer events, so a click on a stack is a
    // click on the cloth under it; within most of a band of its centre it has
    // to mean the same bet.
    const f = frameOf(g, wheel);
    const reach = Math.min(f.bandX, f.bandY) * 0.9;
    const wrong: string[] = [];
    for (const spec of layout.bets) {
      if (!isGridOnly(layout, spec.id)) continue;
      const at = betAnchor(g, layout, spec.id)!;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const id = hitTest(g, layout, at.x + reach * Math.cos(a), at.y + reach * Math.sin(a))?.bet.id;
        if (id !== spec.id) wrong.push(`${spec.id} read as ${id} at ${k}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('spaces the stacks on the numbers so a centre and an edge just touch', () => {
    const grid = layout.bets.filter((b) => isGridOnly(layout, b.id)).map((b) => betAnchor(g, layout, b.id)!);
    let closest = Infinity;
    for (let i = 0; i < grid.length; i++) {
      for (let j = i + 1; j < grid.length; j++) closest = Math.min(closest, dist(grid[i], grid[j]));
    }
    expect(closest).toBeGreaterThanOrEqual(2 * g.chipR - 1e-9);
  });

  it('only ever returns a bet this catalogue books, with its own anchor', () => {
    const rand = mulberry32(wheel.length * 7919 + g.w);
    const pad = 40;
    const wrong: string[] = [];
    for (let i = 0; i < 5_000; i++) {
      const x = area.x - pad + rand() * (area.w + pad * 2);
      const y = area.y - pad + rand() * (area.h + pad * 2);
      const hit = hitTest(g, layout, x, y);
      if (!hit) continue;
      const own = hit.courtesy ? courtesyAnchor(g, layout) : betAnchor(g, layout, hit.bet.id);
      if (layout.byId.get(hit.bet.id) !== hit.bet) wrong.push(`${hit.bet.id} is not booked (${x}, ${y})`);
      else if (!own || own.x !== hit.anchor.x || own.y !== hit.anchor.y) wrong.push(`${hit.bet.id} anchored elsewhere (${x}, ${y})`);
    }
    expect(wrong).toEqual([]);
  });

  it('leaves nothing in the catalogue out of reach', () => {
    // Three units is under a third of the narrowest zone on any layout (the
    // compact logo box's line band, 10.8 units), so no zone can fall between
    // two probes.
    const reached = new Set<string>();
    const step = 3;
    for (let y = area.y - 4; y <= area.y + area.h + 4; y += step) {
      for (let x = area.x - 4; x <= area.x + area.w + 4; x += step) {
        const hit = hitTest(g, layout, x, y);
        if (hit) reached.add(hit.bet.id);
      }
    }
    const missing = layout.bets.map((b) => b.id).filter((id) => !reached.has(id));
    expect(missing).toEqual([]);
  });

  it('is bare cloth outside the printed layout', () => {
    const f = frameOf(g, wheel);
    expect(hitTest(g, layout, area.x - 1, f.mid)).toBeNull();
    expect(hitTest(g, layout, f.cx1 + 1, f.mid)).toBeNull();
    expect(hitTest(g, layout, (f.nx0 + f.nx1) / 2, f.gy0 - 1)).toBeNull();
    expect(hitTest(g, layout, (f.nx0 + f.nx1) / 2, f.oy1 + 1)).toBeNull();
    // Under the "2 to 1" column, where the dozens stop.
    expect(hitTest(g, layout, (f.nx1 + f.cx1) / 2, f.gy1 + 30)).toBeNull();
    expect(hitTest(g, layout, g.wheel.cx, g.wheel.cy)).toBeNull();
  });

  it('prints every green where its straight-up is read', () => {
    for (const p of wheelOf(wheel).pockets) {
      const cell = cellShape(g, wheel, p);
      const hit = hitTest(g, layout, cell.centre.x, cell.centre.y);
      expect(hit?.bet.id, String(p)).toBe(layout.bets.find((b) => b.kind === 'STRAIGHT' && b.pockets[0] === p)!.id);
    }
  });

  it('keeps the zeros clear of the wheel’s well', () => {
    const f = frameOf(g, wheel);
    const rx = g.wheel.r + 18 + 8;
    const ry = (g.wheel.r + 18) * WELL_SQUASH + 8;
    for (const p of wheelOf(wheel).zeros) {
      for (const v of zeroPolygon(g, f, p)) {
        const e = ((v.x - g.wheel.cx) / rx) ** 2 + ((v.y - g.wheel.cy) / ry) ** 2;
        expect(e, `${p} at ${v.x},${v.y}`).toBeGreaterThan(1);
      }
      // And the edge between the point and each shoulder, sampled.
      const pts = zeroPolygon(g, f, p);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        for (let t = 0; t <= 1; t += 0.05) {
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          expect(((x - g.wheel.cx) / rx) ** 2 + ((y - g.wheel.cy) / ry) ** 2).toBeGreaterThan(1);
        }
      }
    }
  });

  it('keeps the layout on the cloth', () => {
    expect(area.x + area.w).toBeLessThan(g.w - 24);
    expect(area.y + area.h).toBeLessThan(g.h - 24);
  });
});

describe('the furniture’s places', () => {
  it('fills the players’ rail with five plates and centres fewer', () => {
    const five = plateRects(FULL, 5);
    expect(five.map((r) => r.x)).toEqual([620, 816, 1012, 1208, 1404]);
    expect(five[4].x + five[4].w).toBe(FULL.plates!.x1);
    const two = plateRects(FULL, 2);
    expect(two[1].x - (two[0].x + two[0].w)).toBe(24);
    expect(two[0].x - FULL.plates!.x0).toBeCloseTo(FULL.plates!.x1 - (two[1].x + two[1].w), 9);
    expect(plateRects(COMPACT, 3)).toEqual([]);
    expect(plateRects(FULL, 0)).toEqual([]);
  });

  it('counts a stack’s street from the wheel end, greens first', () => {
    const layout = layoutFor('AMERICAN');
    const at = (id: string) => anchorStreet(FULL, 'AMERICAN', betAnchor(FULL, layout, id)!);
    expect(at('straight:0')).toBe(-1);
    expect(at('split:0-00')).toBe(-1);
    expect(at('trio:0-1-2')).toBe(0);
    expect(at('straight:2')).toBe(0);
    expect(at('split:17-20')).toBe(6);
    expect(at('straight:36')).toBe(11);
  });
});

describe('the courtesy line', () => {
  it('books the 0-00 split between the 2nd and 3rd dozens on a table with a 00', () => {
    for (const wheel of ['AMERICAN', 'TRIPLE'] as const) {
      for (const g of GEOMETRIES) {
        const layout = layoutFor(wheel);
        const at = courtesyAnchor(g, layout)!;
        const f = frameOf(g, wheel);
        expect(at.x).toBe(f.nx0 + 8 * f.cw);
        const hit = hitTest(g, layout, at.x, at.y);
        expect(hit?.bet.id).toBe('split:0-00');
        expect(hit?.courtesy).toBe(true);
        expect(hit?.anchor).toEqual(at);
        // Either side of the line, the dozens are themselves again.
        expect(hitTest(g, layout, at.x - f.bandX - 1, at.y)?.bet.id).toBe('dozen:2');
        expect(hitTest(g, layout, at.x + f.bandX + 1, at.y)?.bet.id).toBe('dozen:3');
        // The top of the dozens box on that line is still the six line above it.
        expect(hitTest(g, layout, at.x, f.gy1 + 2)?.bet.id).toBe('six-line:22-23-24-25-26-27');
      }
    }
  });

  it('is not there on the single-zero table', () => {
    const layout = layoutFor('EUROPEAN');
    expect(courtesyAnchor(FULL, layout)).toBeNull();
    const f = frameOf(FULL, 'EUROPEAN');
    const hit = hitTest(FULL, layout, f.nx0 + 8 * f.cw, (f.gy1 + f.dy1) / 2);
    expect(hit?.bet.id).toBe('dozen:3');
    expect(hit?.courtesy).toBe(false);
  });
});

describe('the zero bets sit where the regulators put them', () => {
  it('puts the five-number bet on the corner of 0, 1 and the 1st 12', () => {
    const layout = layoutFor('AMERICAN');
    const f = frameOf(FULL, 'AMERICAN');
    expect(betAnchor(FULL, layout, 'five:0-00-1-2-3')).toEqual({ x: f.nx0, y: f.gy1 });
    // Reached from the 1, from the 0, from the dozens box and from the cloth under the 0.
    expect(hitTest(FULL, layout, f.nx0 + 4, f.gy1 - 4)?.bet.id).toBe('five:0-00-1-2-3');
    expect(hitTest(FULL, layout, f.nx0 - 4, f.gy1 - 4)?.bet.id).toBe('five:0-00-1-2-3');
    expect(hitTest(FULL, layout, f.nx0 + 4, f.gy1 + 4)?.bet.id).toBe('five:0-00-1-2-3');
    expect(hitTest(FULL, layout, f.nx0 - 4, f.gy1 + 4)?.bet.id).toBe('five:0-00-1-2-3');
  });

  it('puts the Sands top line on the outside line between 0 and 1', () => {
    const layout = layoutFor('TRIPLE', 'SANDS');
    const f = frameOf(FULL, 'TRIPLE');
    expect(betAnchor(FULL, layout, 'top-line:0-00-000-1-2-3')).toEqual({ x: f.nx0, y: f.gy1 });
    expect(layout.byId.has('five:0-00-1-2-3')).toBe(false);
  });

  it('puts streets and six lines on the dozens’ edge of the numbers, not in a box', () => {
    const layout = layoutFor('AMERICAN');
    const f = frameOf(FULL, 'AMERICAN');
    expect(betAnchor(FULL, layout, 'street:10-11-12')!.y).toBe(f.gy1);
    expect(betAnchor(FULL, layout, 'six-line:13-14-15-16-17-18')).toEqual({ x: f.nx0 + 5 * f.cw, y: f.gy1 });
  });

  it('draws the double-zero layout with 0 against the 1 and 00 against the 3', () => {
    const layout = layoutFor('AMERICAN');
    const f = frameOf(FULL, 'AMERICAN');
    expect(betAnchor(FULL, layout, 'split:0-1')!.y).toBeGreaterThan(f.gy0 + 2 * f.ch);
    expect(betAnchor(FULL, layout, 'split:00-3')!.y).toBeLessThan(f.gy0 + f.ch);
    // The 0/00 line meets the middle of the 2.
    expect(betAnchor(FULL, layout, 'trio:0-00-2')).toEqual({ x: f.nx0, y: f.gy0 + 1.5 * f.ch });
    // There is no first four and no 0-2-3 trio to hit.
    for (const g of GEOMETRIES) {
      const fr = frameOf(g, 'AMERICAN');
      for (let y = fr.gy0; y <= fr.gy1; y += 1) {
        const id = hitTest(g, layout, fr.nx0, y)?.bet.id;
        expect(id).not.toBe('trio:0-2-3');
        expect(id).not.toBe('first-four:0-1-2-3');
      }
    }
  });

  it('puts the logo box beyond 0 and 00, touching only them', () => {
    const layout = layoutFor('TRIPLE');
    for (const g of GEOMETRIES) {
      const f = frameOf(g, 'TRIPLE');
      const logo = cellShape(g, 'TRIPLE', 38);
      expect(logo.rect.x + logo.rect.w).toBe(f.zx);
      expect(logo.rect.y).toBe(f.gy0);
      expect(logo.rect.h).toBe(3 * f.ch);
      // Everything on its line is a bet with a zero, and never with a number.
      for (let y = f.gy0; y <= f.gy1; y += 1) {
        const spec = hitTest(g, layout, f.zx, y)?.bet;
        expect(spec, `y ${y}`).toBeDefined();
        expect(spec!.pockets.some((p) => p >= 1 && p <= 36), spec!.id).toBe(false);
      }
    }
  });
});

describe('the racetrack', () => {
  const box = FULL.racetrack!;

  it('prints each wheel in its own order, 0 at the right apex', () => {
    for (const wheel of WHEEL_KINDS) {
      const cells = trackCells(box, wheel);
      const order = wheelOf(wheel).order;
      expect(cells.map((c) => c.pocket)).toEqual([...order]);
      expect(cells[0].centre.x).toBeCloseTo(box.x + box.w - box.band / 2, 6);
      expect(cells[0].centre.y).toBeCloseTo(box.y + box.h / 2, 6);
    }
    // 00 lands exactly on the left apex: 19 of 38 cells round.
    const zz = trackCells(box, 'AMERICAN').find((c) => c.pocket === DOUBLE_ZERO)!;
    expect(zz.centre.x).toBeCloseTo(box.x + box.band / 2, 6);
    expect(zz.centre.y).toBeCloseTo(box.y + box.h / 2, 6);
  });

  it('reads a number on the track as that number and its neighbours', () => {
    for (const wheel of WHEEL_KINDS) {
      for (const cell of trackCells(box, wheel)) {
        const hit = trackHit(box, wheel, cell.centre.x, cell.centre.y, 2);
        expect(hit).toEqual({ kind: 'NUMBER', pocket: cell.pocket, call: { kind: 'NEIGHBOURS', pocket: cell.pocket, each: 2 } });
      }
    }
    const one = trackHit(box, 'AMERICAN', box.x + box.w - box.band / 2, box.y + box.h / 2, 0);
    expect(one?.call).toEqual({ kind: 'NEIGHBOURS', pocket: ZERO, each: 1 });
    const many = trackHit(box, 'AMERICAN', box.x + box.w - box.band / 2, box.y + box.h / 2, 9);
    expect(many?.call).toEqual({ kind: 'NEIGHBOURS', pocket: ZERO, each: 4 });
  });

  it('prints the French sectors on the single-zero track only, and books them', () => {
    expect(trackRegions(box, 'AMERICAN')).toEqual([]);
    expect(trackRegions(box, 'TRIPLE')).toEqual([]);
    expect(trackHit(box, 'AMERICAN', trackFieldCentre(box).x, trackFieldCentre(box).y, 2)).toBeNull();
    const regions = trackRegions(box, 'EUROPEAN');
    expect(regions.map((r) => r.section)).toEqual(['TIERS', 'ORPHELINS', 'VOISINS', 'JEU_ZERO']);
    for (const r of regions) {
      expect(trackHit(box, 'EUROPEAN', r.label.x, r.label.y, 2)).toEqual({ kind: 'SECTION', section: r.section, call: sectionCall(r.section) });
    }
  });

  it('draws each sector against the numbers it covers', () => {
    // Just inside the field, beside every number on a straight, the region is
    // the one whose call covers that number.
    const cells = trackCells(box, 'EUROPEAN');
    const xl = box.x + box.h / 2;
    const xr = box.x + box.w - box.h / 2;
    const yc = box.y + box.h / 2;
    const ri = box.h / 2 - box.band;
    let checked = 0;
    for (const cell of cells) {
      if (cell.centre.x < xl || cell.centre.x > xr) continue;
      const y = cell.centre.y < yc ? yc - ri + 3 : yc + ri - 3;
      const hit = trackHit(box, 'EUROPEAN', cell.centre.x, y, 2);
      expect(hit?.kind).toBe('SECTION');
      expect(callPockets('EUROPEAN', hit!.call), `${cell.pocket} under ${hit && 'section' in hit ? hit.section : ''}`).toContain(cell.pocket);
      checked++;
    }
    expect(checked).toBeGreaterThan(28);
  });

  it('is bare cloth off the track', () => {
    expect(trackHit(box, 'EUROPEAN', box.x - 2, box.y + box.h / 2, 2)).toBeNull();
    expect(trackHit(box, 'EUROPEAN', box.x + box.w / 2, box.y - 2, 2)).toBeNull();
    expect(trackHit(box, 'EUROPEAN', box.x + 3, box.y + 3, 2)).toBeNull();
    // The sheet's track is the same track.
    expect(trackCells(SHEET_TRACK, 'EUROPEAN')).toHaveLength(37);
  });
});

describe('what the server and the browser both print', () => {
  // The felt is rendered on the server and hydrated in the browser, and the
  // two engines' sines may differ in the last bit. Anything printed off a
  // sine is rounded before it reaches an attribute, or hydration fails.
  const places = (v: number, n: number) => Math.abs(v * 10 ** n - Math.round(v * 10 ** n)) < 1e-6;

  it('rounds the well’s squash to six places and keeps it the camera’s', () => {
    expect(WELL_SQUASH).toBeCloseTo(Math.sin((74 * Math.PI) / 180), 6);
    expect(places(WELL_SQUASH, 6)).toBe(true);
  });

  it('rounds every racetrack centre, the ends’ included', () => {
    for (const wheel of WHEEL_KINDS) {
      for (const box of [FULL.racetrack!, SHEET_TRACK]) {
        for (const c of trackCells(box, wheel)) {
          expect(places(c.centre.x, 2) && places(c.centre.y, 2), `${wheel} ${c.pocket}`).toBe(true);
        }
      }
    }
  });
});

describe('wheel chips', () => {
  it('rise a fixed share of a chip’s radius each, from the bottom chip', () => {
    expect(stackRise(1, 17)).toBe(0);
    expect(stackRise(0, 17)).toBe(0);
    expect(stackRise(5, 17)).toBeCloseTo(4 * 17 * 0.17, 9);
  });

  it('mirror the seat colours the stylesheet declares', () => {
    const css = readFileSync(fileURLToPath(new URL('../../app/globals.css', import.meta.url)), 'utf8');
    WHEEL_CHIP_COLOURS.forEach((hex, i) => {
      const m = css.match(new RegExp(`--seat-${i + 1}:\\s*(#[0-9a-fA-F]{6})`));
      expect(m?.[1].toLowerCase(), `--seat-${i + 1}`).toBe(hex);
    });
  });

  it('stack every seat on a position in seat order, each with at least one chip', () => {
    const unit = 100;
    expect(stackSegments([{ colour: 0, amount: 300 }], unit, 5)).toEqual([{ colour: 0, chips: 3 }]);
    expect(stackSegments([{ colour: 0, amount: 5000 }], unit, 5)).toEqual([{ colour: 0, chips: 5 }]);
    const mixed = stackSegments(
      [
        { colour: 3, amount: 900 },
        { colour: 1, amount: 100 },
        { colour: 0, amount: 250 },
      ],
      unit,
      5,
    );
    expect(mixed.map((s) => s.colour)).toEqual([3, 1, 0]);
    expect(mixed.reduce((n, s) => n + s.chips, 0)).toBe(5);
    expect(mixed.every((s) => s.chips >= 1)).toBe(true);
    // Five seats on a four-chip table: everybody still shows.
    const crowd = stackSegments([0, 1, 2, 3, 4].map((colour) => ({ colour, amount: 1000 })), unit, 4);
    expect(crowd).toHaveLength(5);
    expect(crowd.every((s) => s.chips === 1)).toBe(true);
    expect(stackSegments([{ colour: 2, amount: 0 }], unit, 5)).toEqual([]);
  });
});

describe('what the felt says about a bet', () => {
  const spec = (wheel: WheelKind, id: string, topLine: TopLine = 'SANDS') => layoutFor(wheel, topLine).byId.get(id)!;

  it('names bets the way a dealer calls them', () => {
    expect(betTitle(spec('AMERICAN', 'split:17-20'))).toBe('Split 17 / 20');
    expect(betTitle(spec('AMERICAN', 'split:0-00'), true)).toBe('Split 0 / 00 · courtesy line');
    expect(betTitle(spec('AMERICAN', 'trio:0-00-2'))).toBe('Basket 0-00-2');
    expect(betTitle(spec('AMERICAN', 'six-line:13-14-15-16-17-18'))).toBe('Six line 13-18');
    expect(betTitle(spec('AMERICAN', 'column:2'))).toBe('Column 2 (2 to 1)');
    expect(betTitle(spec('AMERICAN', 'dozen:2'))).toBe('2nd dozen');
    expect(betTitle(spec('AMERICAN', 'low'))).toBe('Low 1-18');
    expect(betTitle(spec('TRIPLE', 'top-line:0-00-000-1-2-3'))).toBe('Top line 0-00-000-1-2-3');
    expect(betTitle(spec('EUROPEAN', 'first-four:0-1-2-3'))).toBe('First four 0-1-2-3');
  });

  it('quotes the exact edge under each table’s rules', () => {
    const strip = presetRules('strip-00');
    expect(describeBet(spec('AMERICAN', 'split:17-20'), strip)).toMatchObject({
      pays: 'Pays 17 to 1',
      chance: 'wins 2 in 38 (5.26%)',
      edge: 'House edge 5.26%',
      note: null,
    });
    const five = describeBet(spec('AMERICAN', 'five:0-00-1-2-3'), strip);
    expect(five.edge).toBe('House edge 7.89%');
    expect(five.edgeRatio).toEqual({ num: 3, den: 38 });
    expect(five.note).not.toBeNull();
    expect(describeBet(spec('AMERICAN', 'red'), presetRules('atlantic-city')).edge).toBe('House edge 2.63%');
    expect(describeBet(spec('EUROPEAN', 'red'), presetRules('french'))).toMatchObject({
      edge: 'House edge 1.35%',
      note: 'Half back on a 0 (la partage)',
    });
    expect(describeBet(spec('EUROPEAN', 'even'), presetRules('monte-carlo')).edge).toBe('House edge 1.39%');
    expect(describeBet(spec('EUROPEAN', 'even'), presetRules('monte-carlo'), { choice: 'HALF' }).edge).toBe('House edge 1.35%');
    expect(describeBet(spec('EUROPEAN', 'straight:0'), presetRules('european')).edge).toBe('House edge 2.70%');
    const sands = presetRules('strip-000');
    expect(describeBet(spec('TRIPLE', 'green'), sands)).toMatchObject({ pays: 'Pays 11 to 1', edge: 'House edge 7.69%' });
    expect(describeBet(spec('TRIPLE', 'top-line:0-00-000-1-2-3'), sands).edge).toBe('House edge 7.69%');
    const mgm = { ...sands, topLine: 'MGM' as const };
    expect(describeBet(spec('TRIPLE', 'five:0-00-1-2-3', 'MGM'), mgm).edge).toBe('House edge 10.26%');
    expect(describeBet(spec('AMERICAN', 'split:0-00'), strip, { courtesy: true }).sentence).toContain('courtesy line');
  });

  it('prices a call as the bundle of ordinary bets it is', () => {
    const european = presetRules('european');
    expect(describeCall({ kind: 'VOISINS' }, european)).toMatchObject({ title: 'Voisins du Zéro', pays: '9 chips', edge: 'House edge 2.70%' });
    expect(describeCall({ kind: 'VOISINS' }, european)!.pockets).toHaveLength(17);
    expect(describeCall({ kind: 'NEIGHBOURS', pocket: 17, each: 2 }, presetRules('strip-00'))).toMatchObject({
      title: 'Neighbours of 17 (±2)',
      pays: '5 chips',
      edge: 'House edge 5.26%',
    });
    expect(describeCall({ kind: 'VOISINS' }, presetRules('strip-00'))).toBeNull();
    expect(callBets({ kind: 'VOISINS' }, presetRules('strip-00'))).toEqual([]);
  });

  it('lights an inside bet’s numbers fully and an outside bet’s box and faintly its numbers', () => {
    const layout = layoutFor('AMERICAN');
    const split = lightSets(layout, ['split:17-20']);
    expect([...split.full].sort((a, b) => a - b)).toEqual([17, 20]);
    expect(split.faint.size).toBe(0);
    expect(split.boxes.size).toBe(0);
    const red = lightSets(layout, ['red']);
    expect([...red.boxes]).toEqual(['red']);
    expect(red.faint.size).toBe(18);
    expect(red.full.size).toBe(0);
    // A number both lit and washed is lit.
    const both = lightSets(layout, ['red', 'straight:1']);
    expect(both.full.has(1)).toBe(true);
    expect(both.faint.has(1)).toBe(false);
    expect(lightSets(layout, ['not-a-bet'])).toEqual({ full: new Set(), faint: new Set(), boxes: new Set() });
    // A call lights every number it covers.
    const voisins = lightSets(layoutFor('EUROPEAN'), callBets({ kind: 'VOISINS' }, presetRules('european')));
    expect(voisins.full.size).toBe(17);
  });

  it('prints a total on a wheel chip in whichever ink reads', () => {
    for (const hex of WHEEL_CHIP_COLOURS) expect(inkOn(hex)).toBe('#1b1f26');
    expect(inkOn('#111317')).toBe('#ffffff');
  });
});
