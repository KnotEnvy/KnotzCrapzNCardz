/**
 * The app icon, rasterised from shapes rather than drawn in an editor.
 *
 * Copied from the three-card-poker table, which took the approach from Dragon's
 * Shrine: no image toolchain exists in this environment and none is wanted in
 * the repo, so the mark is a handful of analytic shapes painted with 4x4
 * supersampled coverage, and the artwork is diffable text.
 *
 * The mark is the wheel seen from above, under the table's lamp: a brass rim
 * round a mahogany bowl, sixteen pockets alternating red and black with the
 * green zero at twelve o'clock, a sunburst cone, the chrome cross turret, and
 * the ball resting in a red pocket at about two o'clock. Sixteen rather than
 * thirty-eight pockets because at favicon size thirty-eight is a grey ring;
 * sixteen still reads as red, black, red, black, which is the whole of what a
 * roulette wheel looks like from across a room.
 *
 * It also writes the favicon, as a 48px PNG in an ICO container.
 *
 * One change from the harness it was copied from: the maskable icon and the
 * Apple touch icon are painted full-bleed. Both are shapes the platform cuts
 * out itself, and the card table's copies carried the rounded corners into
 * them as transparency — seven thousand clear pixels inside the maskable
 * icon's square, and corners iOS fills with black. Here only the plain icons
 * are rounded.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// --- shape predicates, all in a 0..1 unit square ---
const roundedRect = (x, y, cx, cy, hw, hh, r) => {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r <= 0;
};

/* ------------------------------------------------------------------ *
 * The wheel
 *
 * Radii are fractions of the icon, outside in. The rim sits inside the 0.4
 * safe circle once the maskable copy is inset to 80%, so no platform's mask
 * can take a bite out of the brass.
 * ------------------------------------------------------------------ */

const RIM_OUT = 0.458;
const RIM_IN = 0.44;
const LIP = 0.39; // the bowl's inner edge, where the rotor starts
const POCKET_OUT = 0.383;
const POCKET_IN = 0.27;
const CONE = 0.262;
const POCKETS = 16;
const SEG = (Math.PI * 2) / POCKETS;

const RED = [194, 31, 48]; // --cell-red
const BLACK = [22, 24, 29];
const GREEN = [16, 128, 63]; // --cell-green
const BRASS_HI = [247, 233, 168];
const BRASS = [212, 175, 55];
const BRASS_LO = [109, 86, 21];
const MAHOGANY_HI = [138, 58, 28]; // --color-mahogany-500
const MAHOGANY_LO = [42, 15, 7]; // --color-mahogany-900
const CHROME_HI = [240, 244, 250];
const CHROME_LO = [96, 104, 116];

/** Clockwise angle from twelve o'clock, 0..2π — the way the wheel is read. */
const bearing = (x, y) => {
  const a = Math.atan2(x - 0.5, -(y - 0.5));
  return a < 0 ? a + Math.PI * 2 : a;
};

/** Brushed brass, lit from the upper left: bright where the rim faces the lamp. */
function brass(x, y) {
  const facing = clamp01(0.5 - (x - 0.5) * 0.9 - (y - 0.5) * 1.1);
  const band = 0.5 + 0.5 * Math.cos(bearing(x, y) * 3 + 0.6);
  return mix(mix(BRASS_LO, BRASS, smooth(0, 0.55, facing)), BRASS_HI, smooth(0.55, 1, facing) * 0.8 + band * 0.12);
}

/** A sphere's shading: a hot spot up and to the left, and a dark limb. */
function sphere(dx, dy, r, lo, hi) {
  const h = Math.hypot(dx + r * 0.35, dy + r * 0.4) / r;
  const limb = Math.hypot(dx, dy) / r;
  return mix(mix(hi, lo, smooth(0.15, 1.25, h)), lo, smooth(0.7, 1, limb) * 0.6);
}

/** The chrome cross turret, in the wheel's own frame (centre at 0,0). */
function turret(u, v) {
  const ARM = 0.15;
  const cap = Math.hypot(u, v);
  if (cap <= 0.05) return sphere(u, v, 0.05, CHROME_LO, CHROME_HI);
  for (const [fx, fy] of [
    [ARM, 0],
    [-ARM, 0],
    [0, ARM],
    [0, -ARM],
  ]) {
    if (Math.hypot(u - fx, v - fy) <= 0.027) return sphere(u - fx, v - fy, 0.027, CHROME_LO, CHROME_HI);
  }
  // The arms taper from the cap out to the finials. `t` runs -1..1 across an
  // arm, negative on its upper or left edge — the side facing the lamp.
  const across = (a, b) => {
    const w = 0.017 - (Math.abs(a) / ARM) * 0.006;
    return Math.abs(a) <= ARM && Math.abs(b) <= w ? b / w : null;
  };
  const t = across(u, v) ?? across(v, u);
  if (t === null) return null;
  // A rounded bar: bright along the edge facing the lamp, dark on the far one.
  return mix(CHROME_LO, CHROME_HI, 0.35 + clamp01(0.5 - t * 0.5) * 0.6);
}

/** The ball, resting in the red pocket nearest two o'clock. */
const BALL = (() => {
  const a = SEG * 3; // pocket 3 is red, centred at 67.5 degrees
  const r = (POCKET_OUT + POCKET_IN) / 2 + 0.004;
  return { x: 0.5 + r * Math.sin(a), y: 0.5 - r * Math.cos(a), r: 0.036 };
})();

function wheel(x, y) {
  const d = Math.hypot(x - 0.5, y - 0.5);
  if (d > RIM_OUT) return null;

  const bx = x - BALL.x;
  const by = y - BALL.y;
  if (Math.hypot(bx, by) <= BALL.r) return sphere(bx, by, BALL.r, [150, 146, 138], [255, 253, 247]);

  if (d >= RIM_IN) return brass(x, y);

  if (d >= LIP) {
    // The bowl: the ball track falling away into shadow toward the rotor.
    const depth = smooth(RIM_IN, LIP, d);
    const lit = clamp01(0.55 - (x - 0.5) * 0.8 - (y - 0.5) * 0.9);
    return mix(mix(MAHOGANY_LO, MAHOGANY_HI, 0.35 + lit * 0.65), MAHOGANY_LO, depth * 0.55);
  }

  if (d >= POCKET_OUT) return mix(brass(x, y), BRASS_LO, 0.25);

  if (d >= POCKET_IN) {
    const a = bearing(x, y);
    // Pocket k is centred at k·SEG, so pocket 0 (the zero) sits square at the top.
    const k = Math.round(a / SEG) % POCKETS;
    const off = Math.abs(a - Math.round(a / SEG) * SEG); // angle from the pocket's centre
    const toFret = (SEG / 2 - off) * d; // arc distance to the nearest fret
    if (toFret < 0.0055) return mix(brass(x, y), BRASS_LO, 0.15);
    const base = k === 0 ? GREEN : k % 2 === 1 ? RED : BLACK;
    // Deeper toward the cone, and a sliver of light along the outer lip.
    const depth = smooth(POCKET_OUT, POCKET_IN, d);
    const lit = mix(base, [255, 255, 255], (1 - smooth(0, 0.012, POCKET_OUT - d)) * 0.18);
    return mix(lit, [0, 0, 0], depth * 0.35);
  }

  if (d >= CONE) return mix(brass(x, y), BRASS_LO, 0.3);

  const t = turret(x - 0.5, y - 0.5);
  if (t) return t;

  // The cone: a sunburst veneer, lighter toward the turret where the lamp falls.
  const wedge = Math.floor(bearing(x, y) / (Math.PI / 8)) % 2;
  const veneer = wedge ? [110, 74, 44] : [90, 58, 34];
  return mix(mix(veneer, [150, 104, 64], smooth(CONE, 0.02, d) * 0.45), [0, 0, 0], smooth(0.12, CONE, d) * 0.25);
}

/** The pit behind the wheel: dark, with the lamp's green cast at the top. */
function background(x, y) {
  const rad = Math.hypot((x - 0.5) * 1.05, (y - 0.3) * 1.05);
  let col = mix([30, 44, 37], [6, 8, 9], smooth(0.02, 0.85, rad));
  // The bowl sits in the table, so the table is dark right round it.
  const shadow = 1 - smooth(RIM_OUT - 0.01, RIM_OUT + 0.07, Math.hypot(x - 0.5, y - 0.52));
  col = mix(col, [0, 0, 0], shadow * 0.6);
  return col;
}

function shade(x, y, { bleed = false } = {}) {
  const col = wheel(x, y) ?? background(x, y);
  const a = bleed || roundedRect(x, y, 0.5, 0.5, 0.5, 0.5, 0.22) ? 1 : 0;
  return [col[0], col[1], col[2], a * 255];
}

/**
 * Maskable icons must survive a circular crop, so their art is inset — and
 * they are full-bleed, as is the Apple touch icon: the platform cuts both.
 */
function render(size, { maskable = false, bleed = false } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const S = 4;
  const inset = maskable ? 0.8 : 1;
  const opts = { bleed: bleed || maskable };
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          let u = (pxi + (sx + 0.5) / S) / size;
          let v = (py + (sy + 0.5) / S) / size;
          if (maskable) {
            u = (u - 0.5) / inset + 0.5;
            v = (v - 0.5) / inset + 0.5;
          }
          const c = shade(u, v, opts);
          r += c[0];
          g += c[1];
          b += c[2];
          a += c[3];
        }
      }
      const n = S * S;
      const o = (py * size + pxi) * 4;
      px[o] = r / n;
      px[o + 1] = g / n;
      px[o + 2] = b / n;
      px[o + 3] = a / n;
    }
  }
  return px;
}

// --- minimal PNG writer (truecolour + alpha, one IDAT) ---
function crc32(buf) {
  const table =
    crc32.t ||
    (crc32.t = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    }));
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** An ICO holding one PNG image — the format every browser since Vista-era IE reads. */
function ico(size, pngData) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size;
  entry[1] = size;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngData.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, pngData]);
}

const [out, faviconDir] = process.argv.slice(2);
for (const [name, size, opts] of [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['apple-touch-icon.png', 180, { bleed: true }],
  ['icon-maskable-512.png', 512, { maskable: true }],
]) {
  writeFileSync(`${out}/${name}`, png(size, render(size, opts)));
  console.log('wrote', name, size);
}
if (faviconDir) {
  writeFileSync(`${faviconDir}/favicon.ico`, ico(48, png(48, render(48))));
  console.log('wrote favicon.ico', 48);
}

/*
 * Usage:  node tools/icons.mjs public/icons src/app
 *
 * Regenerate whenever the mark changes.
 */
