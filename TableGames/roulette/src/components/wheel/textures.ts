/**
 * The wheel's surfaces, painted on canvases.
 *
 * Craps paints its dice faces rather than loading images, and the wheel does
 * the same: no file to fetch, nothing for the static export or the offline
 * PWA to miss, and every figure — where a number sits, where the ball track
 * ends and the apron begins — comes from the same geometry the ball was
 * simulated on. Each painter lays its canvas out for a `LatheGeometry`: `u`
 * runs anticlockwise round the wheel from the canvas's left edge, and `v` runs
 * along the lathe's profile from its first point (the canvas's bottom row) to
 * its last (the top row).
 *
 * Every texture is made once per page and kept (`cached`). The stage mounts
 * and unmounts with the table, and craps' dice rebuilt their textures on
 * every mount without ever releasing them; here a remount finds them ready.
 */

import * as THREE from 'three';
import type { WheelKind } from '@/lib/engine/types';
import { WHEEL, rotorFloor } from '@/lib/wheel/geometry';
import { mulberry32 } from '@/lib/wheel/simulate';
import { POCKET_FILL, RING_FILL, cellSpan, ringCells, type RingCell } from './model';

type RGB = readonly [number, number, number];

/** The digits: the felt's print cream. */
const CREAM = '#f6f0de';

/* ------------------------------------------------------------------ *
 * Plumbing
 * ------------------------------------------------------------------ */

const cache = new Map<string, THREE.CanvasTexture>();

function cached(key: string, make: () => THREE.CanvasTexture): THREE.CanvasTexture {
  let texture = cache.get(key);
  if (!texture) {
    texture = make();
    cache.set(key, texture);
  }
  return texture;
}

function surface(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('A 2D canvas is needed to paint the wheel.');
  return [canvas, ctx];
}

/** A colour texture that wraps round the lathe: sRGB, mipmapped, and sharp at a glancing angle. */
function toTexture(canvas: HTMLCanvasElement, wrapV = false): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = wrapV ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return texture;
}

/**
 * Smooth value noise on a lattice that wraps in both directions, so grain
 * painted with it meets itself at the lathe's seam. Seeded, so the wheel's
 * wood is the same wood on every visit.
 *
 * Painting runs over hundreds of thousands of texels on the frame the wheel
 * mounts, so the field is laid out for the painters' loops: the columns'
 * lattice lookups are worked out once for the texture's width (every column
 * samples the same x on every row), a row is chosen once per row, and a
 * sample is then four reads and a bilinear blend.
 */
class Field {
  private readonly cells: Float32Array;
  private readonly x0: Int32Array;
  private readonly x1: Int32Array;
  private readonly sx: Float32Array;
  private row0 = 0;
  private row1 = 0;
  private sy = 0;

  /** `cx` lattice cells across `width` columns (so the field wraps exactly once round the lathe), `cy` down. */
  constructor(
    seed: number,
    private readonly cx: number,
    private readonly cy: number,
    width: number,
  ) {
    const rand = mulberry32(seed);
    this.cells = new Float32Array(cx * cy);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = rand();
    this.x0 = new Int32Array(width);
    this.x1 = new Int32Array(width);
    this.sx = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      const c = (x / width) * cx;
      const f = Math.floor(c);
      const t = c - f;
      this.x0[x] = f % cx;
      this.x1[x] = (f + 1) % cx;
      this.sx[x] = t * t * (3 - 2 * t);
    }
  }

  /** Chooses the row at lattice coordinate `c` (any real; it wraps). */
  row(c: number): void {
    const f = Math.floor(c);
    const t = c - f;
    const y0 = ((f % this.cy) + this.cy) % this.cy;
    this.row0 = y0 * this.cx;
    this.row1 = ((y0 + 1) % this.cy) * this.cx;
    this.sy = t * t * (3 - 2 * t);
  }

  /** The field at column `x` of the chosen row, 0–1. */
  at(x: number): number {
    const i0 = this.x0[x];
    const i1 = this.x1[x];
    const a = this.cells[this.row0 + i0];
    const b = this.cells[this.row0 + i1];
    const c = this.cells[this.row1 + i0];
    const d = this.cells[this.row1 + i1];
    const sx = this.sx[x];
    return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * this.sy;
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Writes one texel. */
function put(data: Uint8ClampedArray, i: number, r: number, g: number, b: number) {
  data[i] = r;
  data[i + 1] = g;
  data[i + 2] = b;
  data[i + 3] = 255;
}

/* ------------------------------------------------------------------ *
 * Wood
 * ------------------------------------------------------------------ */

interface Wood {
  seed: number;
  dark: RGB;
  mid: RGB;
  light: RGB;
  /** Growth rings across the whole field, from one end to the other. */
  rings: number;
  /** How far the rings wander as they go round, in rings: the figure. */
  figure: number;
  /** How dark the pores run, 0–1. */
  pores: number;
}

/** Polished Honduras mahogany: the bowl, the rim and the ball track. */
const MAHOGANY: Wood = {
  seed: 0x6d61686f,
  dark: [58, 19, 8],
  mid: [112, 42, 19],
  light: [150, 66, 32],
  rings: 11,
  figure: 1.6,
  pores: 0.5,
};

/** The lower track the diamonds sit on: darker, closer-grained, so the chrome reads against it. */
const APRON: Wood = {
  seed: 0x6170726e,
  dark: [22, 9, 5],
  mid: [44, 18, 9],
  light: [66, 29, 15],
  rings: 16,
  figure: 1.1,
  pores: 0.35,
};

/**
 * Turned wood, one row at a time. Rings run round the lathe — the bowl is
 * turned, so its grain circles the spindle — and wander with the figure as
 * they go; the latewood darkens toward each ring's end and stops sharply where
 * the next year's growth begins; pores are short dark streaks along the grain.
 */
class Grain {
  private readonly warp: Field;
  private readonly fine: Field;
  private readonly broad: Field;
  private readonly pore: Field;

  constructor(
    private readonly wood: Wood,
    width: number,
    /** Pore rows across the whole field. */
    private readonly poreRows: number,
  ) {
    this.warp = new Field(wood.seed, 7, 3, width);
    this.fine = new Field(wood.seed + 1, 29, 11, width);
    this.broad = new Field(wood.seed + 2, 4, 2, width);
    this.pore = new Field(wood.seed + 3, 110, Math.max(2, Math.round(poreRows)), width);
  }

  /** Paints columns 0..width−1 of the row at `ny` (0–1 across the field), scaled by `shade`, into `data` from texel `offset`. */
  paintRow(data: Uint8ClampedArray, offset: number, width: number, ny: number, shade = 1): void {
    const { wood } = this;
    this.warp.row(ny * 3);
    this.fine.row(ny * 11);
    this.broad.row(ny * 2);
    this.pore.row(ny * this.poreRows);
    const ringBase = ny * wood.rings;
    const [d0, d1, d2] = wood.dark;
    const [m0, m1, m2] = wood.mid;
    const [l0, l1, l2] = wood.light;
    for (let x = 0; x < width; x++) {
      const ring = ringBase + (this.warp.at(x) * 0.7 + this.fine.at(x) * 0.3) * wood.figure;
      const phase = ring - Math.floor(ring);
      const late = phase * phase * phase * phase;
      let tone = 0.42 + 0.34 * (1 - late) + 0.3 * (this.broad.at(x) - 0.5);
      const pore = this.pore.at(x);
      if (pore > 0.7) tone -= (pore - 0.7) * 1.6 * wood.pores;
      tone = clamp01(tone);
      const i = offset + x * 4;
      if (tone < 0.5) {
        const t = tone * 2;
        put(data, i, (d0 + (m0 - d0) * t) * shade, (d1 + (m1 - d1) * t) * shade, (d2 + (m2 - d2) * t) * shade);
      } else {
        const t = (tone - 0.5) * 2;
        put(data, i, (m0 + (l0 - m0) * t) * shade, (m1 + (l1 - m1) * t) * shade, (m2 + (l2 - m2) * t) * shade);
      }
    }
  }
}

/** A plain turned-mahogany texture for the bowl's outside, its rim and its back wall. */
export function woodTexture(): THREE.CanvasTexture {
  return cached('wood', () => {
    const W = 1024;
    const H = 128;
    const [canvas, ctx] = surface(W, H);
    const image = ctx.createImageData(W, H);
    const grain = new Grain(MAHOGANY, W, H * 0.4);
    for (let y = 0; y < H; y++) grain.paintRow(image.data, y * W * 4, W, y / H);
    ctx.putImageData(image, 0, 0);
    return toTexture(canvas);
  });
}

/* ------------------------------------------------------------------ *
 * The bowl's inside: the ball track and the apron
 * ------------------------------------------------------------------ */

/** Where the ball track gives way to the apron, metres from the spindle: a brass inlay marks it. */
const TRACK_EDGE = 0.3435;
/** Half the inlay's width, metres. */
const INLAY = 0.0011;

/** A brass stripe across a row: `k` is 0 at its edge and 1 at its brightest. */
function brassRow(data: Uint8ClampedArray, offset: number, width: number, k: number) {
  const r = 128 + (222 - 128) * k;
  const g = 92 + (186 - 92) * k;
  const b = 38 + (100 - 38) * k;
  for (let x = 0; x < width; x++) put(data, offset + x * 4, r, g, b);
}

/**
 * The ball track and the apron as one texture for the stator's lathe. Each
 * row is placed at the radius the profile puts it at, so the brass inlay and
 * the lip sit exactly where the geometry does, however the profile is
 * sampled.
 */
export function statorTexture(profile: ReadonlyArray<readonly [number, number]>): THREE.CanvasTexture {
  return cached('stator', () => {
    // Grain runs round the bowl, so it needs its detail across the rows (the
    // radius) far more than along them: 1024 round by 256 across.
    const W = 1024;
    const H = 256;
    const [canvas, ctx] = surface(W, H);
    const image = ctx.createImageData(W, H);
    const track = new Grain({ ...MAHOGANY, seed: MAHOGANY.seed + 17 }, W, H * 0.5);
    const apron = new Grain(APRON, W, H * 0.5);
    const last = profile.length - 1;
    const lipV = (last - 1) / last;
    for (let y = 0; y < H; y++) {
      const offset = y * W * 4;
      // Canvas row 0 is the top of the texture, which is v = 1: the profile's last point.
      const v = 1 - (y + 0.5) / H;
      if (v >= lipV) {
        // The lip's face: a brass edge where the bowl ends.
        brassRow(image.data, offset, W, clamp01(1 - Math.abs((v - lipV) / (1 - lipV) - 0.4) * 1.6));
        continue;
      }
      const j = Math.min(last - 1e-9, v * last);
      const j0 = Math.floor(j);
      const r = profile[j0][0] + (profile[j0 + 1][0] - profile[j0][0]) * (j - j0);
      const ny = (WHEEL.rWall - r) / (WHEEL.rWall - WHEEL.rStatorIn);
      if (Math.abs(r - TRACK_EDGE) < INLAY) brassRow(image.data, offset, W, 1 - Math.abs(r - TRACK_EDGE) / INLAY);
      else if (r > TRACK_EDGE) {
        // The corner where the track meets the back wall catches less light.
        const corner = clamp01((WHEEL.rWall - r) / 0.007);
        track.paintRow(image.data, offset, W, ny * 0.9, 0.55 + 0.45 * corner);
      } else apron.paintRow(image.data, offset, W, ny);
    }
    ctx.putImageData(image, 0, 0);
    return toTexture(canvas);
  });
}

/* ------------------------------------------------------------------ *
 * The cone
 * ------------------------------------------------------------------ */

/**
 * The cone's sunburst veneer: sixteen wedges of alternating mahogany with the
 * grain running out from the spindle, chrome lines inlaid between every other
 * pair, and a brass ring where the cone meets the pockets.
 */
export function coneTexture(): THREE.CanvasTexture {
  return cached('cone', () => {
    const W = 1024;
    const H = 128;
    const wedges = 16;
    /** Inlay widths, in texels: about 2 mm of chrome and a 1 mm hairline at the cone's rim. */
    const inlayW = 1.6;
    const hairW = 0.8;
    const [canvas, ctx] = surface(W, H);
    const image = ctx.createImageData(W, H);
    const grain = new Field(0x636f6e65, 384, 4, W);
    const figure = new Field(0x636f6e66, 32, 2, W);

    // What each column is — which wedge, and whether it is a seam or an
    // inlay — is the same on every row, so it is worked out once.
    const base = new Float32Array(W * 3);
    const kind = new Uint8Array(W); // 0 veneer, 1 seam, 2 chrome
    const chrome = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const w = (x / W) * wedges;
      const k = Math.floor(w);
      const inWedge = w - k;
      const [r, g, b] = k % 2 === 0 ? [120, 76, 42] : [80, 44, 22];
      base[x * 3] = r;
      base[x * 3 + 1] = g;
      base[x * 3 + 2] = b;
      const seam = Math.min(inWedge, 1 - inWedge) * (W / wedges);
      // Chrome inlay on every other seam; a dark hairline on the rest.
      const inlaid = (k % 2 === 1 && inWedge > 0.5) || (k % 2 === 0 && inWedge < 0.5);
      if (seam < inlayW && inlaid) {
        kind[x] = 2;
        chrome[x] = seam / inlayW;
      } else if (seam < hairW) kind[x] = 1;
    }

    for (let y = 0; y < H; y++) {
      const offset = y * W * 4;
      const v = 1 - (y + 0.5) / H;
      if (v < 0.075) {
        // A brass band at the cone's rim, over the pockets.
        brassRow(image.data, offset, W, clamp01(1 - Math.abs(v / 0.075 - 0.5) * 1.7));
        continue;
      }
      grain.row(v * 4);
      figure.row(v * 2);
      for (let x = 0; x < W; x++) {
        const i = offset + x * 4;
        if (kind[x] === 2) {
          const t = chrome[x];
          put(image.data, i, 220 - 70 * t, 226 - 70 * t, 232 - 66 * t);
          continue;
        }
        // Grain along the radius: streaks that change fast round the cone and slowly along it.
        const dark = clamp01((grain.at(x) - 0.45) * 0.9 + (figure.at(x) - 0.5) * 0.25);
        let r = base[x * 3] + (40 - base[x * 3]) * dark;
        let g = base[x * 3 + 1] + (18 - base[x * 3 + 1]) * dark;
        let b = base[x * 3 + 2] + (8 - base[x * 3 + 2]) * dark;
        if (kind[x] === 1) {
          r += (30 - r) * 0.6;
          g += (14 - g) * 0.6;
          b += (6 - b) * 0.6;
        }
        put(image.data, i, r, g, b);
      }
    }
    ctx.putImageData(image, 0, 0);
    return toTexture(canvas);
  });
}

/* ------------------------------------------------------------------ *
 * The pockets
 * ------------------------------------------------------------------ */

/**
 * One lit wedge centred at u = ½. Offset this repeating mask on the rotor
 * instead of repainting the full ring for each result. The thin bright edge
 * keeps the number readable through the warmer, much dimmer centre.
 */
export function winnerTexture(kind: WheelKind): THREE.CanvasTexture {
  return cached(`winner:${kind}`, () => {
    const w = 2048;
    const h = 64;
    const width = w / ringCells(kind).length;
    const [canvas, ctx] = surface(w, h);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const x = (w - width) / 2;
    ctx.fillStyle = '#503008';
    ctx.fillRect(x, 0, width, h);
    ctx.shadowColor = '#ff9f16';
    ctx.shadowBlur = 9;
    ctx.strokeStyle = '#ffdf80';
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 3, 2, width - 6, h - 4);
    return toTexture(canvas);
  });
}

/**
 * The pocket floors and walls: each pocket its colour, a shade darker toward
 * its frets and toward its walls, where less light gets in.
 */
export function pocketTexture(kind: WheelKind): THREE.CanvasTexture {
  return cached(`pockets:${kind}`, () => {
    const W = 2048;
    const H = 64;
    const [canvas, ctx] = surface(W, H);
    const cells = ringCells(kind);
    const n = cells.length;
    for (const cell of cells) {
      const { x0, x1 } = cellSpan(cell, n, W);
      for (const shift of [-W, 0, W]) {
        const across = ctx.createLinearGradient(x0 + shift, 0, x1 + shift, 0);
        across.addColorStop(0, 'rgba(0,0,0,0.42)');
        across.addColorStop(0.2, 'rgba(0,0,0,0)');
        across.addColorStop(0.8, 'rgba(0,0,0,0)');
        across.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctx.fillStyle = POCKET_FILL[cell.colour];
        ctx.fillRect(x0 + shift, 0, x1 - x0 + 0.5, H);
        ctx.fillStyle = across;
        ctx.fillRect(x0 + shift, 0, x1 - x0 + 0.5, H);
      }
    }
    const along = ctx.createLinearGradient(0, 0, 0, H);
    along.addColorStop(0, 'rgba(0,0,0,0.35)');
    along.addColorStop(0.25, 'rgba(0,0,0,0)');
    along.addColorStop(0.75, 'rgba(0,0,0,0)');
    along.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = along;
    ctx.fillRect(0, 0, W, H);
    return toTexture(canvas);
  });
}

/* ------------------------------------------------------------------ *
 * The number ring
 * ------------------------------------------------------------------ */

const RING_W = 4096;
const RING_H = 128;

/**
 * How much taller a glyph must be painted than it is wide to come out true
 * on the ring. The canvas is 4096 texels round a ring 1.65 m long but only 128
 * across a ring 33 mm wide, so a texel is half again as long as it is wide.
 */
function ringStretch(): number {
  const rMid = (WHEEL.rRotor + WHEEL.rPocketOut) / 2;
  const across = Math.hypot(WHEEL.rRotor - WHEEL.rPocketOut, rotorFloor(WHEEL.rRotor) - rotorFloor(WHEEL.rPocketOut + 1e-9));
  const texelRound = (2 * Math.PI * rMid) / RING_W;
  const texelAcross = across / RING_H;
  return texelRound / texelAcross;
}

function brassBand(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, vertical: boolean) {
  const g = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#6e521f');
  g.addColorStop(0.45, '#f2d68a');
  g.addColorStop(0.6, '#d8b460');
  g.addColorStop(1, '#6e521f');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** The house's mark in the 000's place on the ring: a brass medallion with the Knotz K. */
function paintLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, stretch: number, family: string) {
  const R = RING_H * 0.33 / stretch;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, stretch);
  const rim = ctx.createLinearGradient(-R, -R, R, R);
  rim.addColorStop(0, '#f6dc92');
  rim.addColorStop(0.5, '#b8913e');
  rim.addColorStop(1, '#f0d27e');
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, 2 * Math.PI);
  ctx.fillStyle = rim;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.8, 0, 2 * Math.PI);
  ctx.fillStyle = '#0a5a2c';
  ctx.fill();
  ctx.fillStyle = '#f2d68a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${Math.round(R * 1.35)}px ${family}`;
  const m = ctx.measureText('K');
  ctx.fillText('K', 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

function paintRing(ctx: CanvasRenderingContext2D, cells: readonly RingCell[], family: string) {
  const W = RING_W;
  const H = RING_H;
  const n = cells.length;
  const stretch = ringStretch();
  ctx.clearRect(0, 0, W, H);

  for (const cell of cells) {
    const { x0, x1 } = cellSpan(cell, n, W);
    for (const shift of [-W, 0, W]) {
      ctx.fillStyle = RING_FILL[cell.colour];
      ctx.fillRect(x0 + shift, 0, x1 - x0 + 0.5, H);
    }
  }
  // Lacquer over the paint: a touch of light toward the rotor's rim, a touch
  // of shade where the ring dips toward the pockets.
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(0,0,0,0.28)');
  shade.addColorStop(0.35, 'rgba(0,0,0,0)');
  shade.addColorStop(0.8, 'rgba(255,255,255,0.05)');
  shade.addColorStop(1, 'rgba(255,255,255,0.1)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // Brass separators, in line with the frets below them.
  for (const cell of cells) {
    const { x0 } = cellSpan(cell, n, W);
    for (const shift of [-W, 0, W]) brassBand(ctx, x0 + shift - 2, 0, 4, H, true);
  }
  // Brass edges: the rotor's rim (the bottom rows) and the lip over the pockets (the top rows).
  brassBand(ctx, 0, 0, W, 7, false);
  brassBand(ctx, 0, H - 9, W, 9, false);

  // The numbers, cream, tops toward the spindle as a wheel reads from outside.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const probe = 100;
  ctx.font = `700 ${probe}px ${family}`;
  const eight = ctx.measureText('8');
  const digitRatio = (eight.actualBoundingBoxAscent + eight.actualBoundingBoxDescent) / probe || 0.72;
  // The digits stand 52% of the ring's width tall, on their true proportions.
  const glyph = (H * 0.52) / stretch;
  const size = glyph / digitRatio;
  const cellW = W / n;
  ctx.font = `700 ${size.toFixed(1)}px ${family}`;
  const cy = H / 2 + 1;
  for (const cell of cells) {
    const { cx } = cellSpan(cell, n, W);
    if (cell.logo) {
      paintLogo(ctx, cx, cy, stretch, family);
      continue;
    }
    const m = ctx.measureText(cell.label);
    const squeeze = Math.min(1, (cellW * 0.74) / Math.max(1, m.width));
    const lift = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(squeeze, stretch);
    // A hairline of shadow under the paint so the digits sit on the lacquer.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(cell.label, 0.8, lift + 0.8);
    ctx.fillStyle = CREAM;
    ctx.fillText(cell.label, 0, lift);
    ctx.restore();
  }
}

/**
 * The display face's real family name. next/font hashes it, so the canvas
 * has to read the name from the CSS variable the layout sets.
 */
function displayFamily(): string {
  const declared = getComputedStyle(document.documentElement).getPropertyValue('--font-oswald').trim();
  return declared ? `${declared}, 'Arial Narrow', sans-serif` : `'Arial Narrow', sans-serif`;
}

const ringReady = new Map<WheelKind, Promise<void>>();

/**
 * The number ring for `kind`, with a promise that settles once it has been
 * painted in Oswald. It is painted at once in whatever face is available, so
 * the ring is never blank, and painted again when the web font has loaded
 * (design.md §1.9: a ring baked before the font arrives stays in the
 * fallback face for good).
 */
export function ringTexture(kind: WheelKind): { texture: THREE.CanvasTexture; ready: Promise<void> } {
  const texture = cached(`ring:${kind}`, () => {
    const [canvas, ctx] = surface(RING_W, RING_H);
    const cells = ringCells(kind);
    const family = displayFamily();
    paintRing(ctx, cells, family);
    const tex = toTexture(canvas);
    const ready =
      typeof document.fonts?.load === 'function'
        ? document.fonts
            .load(`700 64px ${family}`)
            .then(() => {
              paintRing(ctx, cells, family);
              tex.needsUpdate = true;
            })
            .catch(() => undefined)
        : Promise.resolve();
    ringReady.set(kind, ready);
    return tex;
  });
  return { texture, ready: ringReady.get(kind) ?? Promise.resolve() };
}

/* ------------------------------------------------------------------ *
 * The wheel's shadow on the cloth
 * ------------------------------------------------------------------ */

/**
 * The soft dark the wheel's cabinet throws on the cloth round its rim, for a
 * ring `inner`..`outer` (in any unit) laid flat on the table. RingGeometry
 * maps its outer radius to the canvas's edge, so the gradient is drawn on
 * those proportions.
 */
export function haloTexture(inner: number, outer: number): THREE.CanvasTexture {
  return cached(`halo:${inner}:${outer}`, () => {
    const S = 512;
    const [canvas, ctx] = surface(S, S);
    const c = S / 2;
    const r0 = (inner / outer) * c;
    const g = ctx.createRadialGradient(c, c, r0, c, c, c);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.1, 'rgba(0,0,0,0.38)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}
