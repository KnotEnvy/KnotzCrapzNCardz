'use client';

/**
 * The table itself: the rail, the bumper, the cloth, the wheel's well, the
 * dealer's colour tray, and the light hanging over all of it.
 *
 * Read-only decoration. Nothing here knows about bets or the store — it draws
 * the furniture the printed layout sits on, in one place, so `Felt` can stay
 * geometry and lettering. It is three-card-poker's `Bed` in structure, which is
 * itself the craps table's `Surface`, and the order everything is painted in
 * is the order light actually arrives in: wood, then the padded bumper that
 * casts a shadow onto the cloth, then the cloth's weave and nap, then — after
 * the print, which is why the light is exported separately — the lamps, and
 * last the dark in the corners they never reach. A table painted out of that
 * order is flat vector art, and the card tables were judged short against the
 * craps table for exactly that before they were repainted this way.
 *
 * Roulette adds furniture of its own. The wheel sits *in* the table, in a
 * padded leather well with a brass lip, and a real table has a second, smaller
 * light over the head so the wheel does not sit in the dark corner of the
 * layout's lamp. The dealer's colour tray stands in front of the wheel with a
 * short stack of each seated player's wheel chips and a brass marker button on
 * each — where the losing chips go when they are raked. And the players' rail
 * carries cup holders, the one piece of furniture that says a seat is a seat.
 *
 * All of it is drawn in the margin `layout` reserves outside the playing
 * surface, or on cloth the print leaves bare, so none of it cost the layout a
 * coordinate.
 */

import * as React from 'react';
import { WHEEL_CHIP_COLOURS, WheelStack, stackRise } from './Chip';
import { tableShape, WELL_SQUASH, type RouletteGeometry } from './layout';

/** How much of the rail is the padded lip between the wood and the cloth. */
const BUMPER_SHARE = 0.34;

/* ------------------------------------------------------------------ *
 * Paint
 * ------------------------------------------------------------------ */

/**
 * Every gradient and filter the furniture uses. Rendered inside the felt's own
 * `defs`, so there is exactly one of each however the table is drawn.
 */
export function BedDefs() {
  return (
    <>
      {/* ---- Wood ---- */}
      <linearGradient id="bedWood" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#6d4a33" />
        <stop offset="16%" stopColor="#4a3021" />
        <stop offset="58%" stopColor="#2e1c11" />
        <stop offset="100%" stopColor="#180d08" />
      </linearGradient>
      {/* Long grain: stretched hard along the rail so it reads as one board
          bent round the table, rather than as noise sprinkled on brown. */}
      <filter id="bedGrain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.005 0.85" numOctaves="3" seed="7" />
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0.55" intercept="0" />
        </feComponentTransfer>
      </filter>

      {/* ---- Bumper ---- */}
      <linearGradient id="bedBumper" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#2b1a12" />
        <stop offset="42%" stopColor="#190f0a" />
        <stop offset="100%" stopColor="#0b0605" />
      </linearGradient>

      {/* ---- Cloth ---- */}
      {/*
        Vegas green, leaning about eleven degrees yellower than the craps
        table's emerald so the two green rooms are told apart at a glance, lit
        from over the middle of the layout and falling away to almost black at
        the corners. Five stops, every one darker than it looks like it should
        be: a casino is a dark room with a light over each table, and the
        cloth's job is to be the darkest bright thing in the frame — the eggs,
        the gold print and the chips all have to come off it.
      */}
      <radialGradient id="cloth" cx="60%" cy="34%" r="78%">
        <stop offset="0%" stopColor="#1f8049" />
        <stop offset="22%" stopColor="#16683b" />
        <stop offset="50%" stopColor="#0e4d2a" />
        <stop offset="76%" stopColor="#073019" />
        <stop offset="100%" stopColor="#02170b" />
      </radialGradient>

      {/* The weave, at the scale the threads actually are. */}
      <pattern id="weave" width="4" height="4" patternUnits="userSpaceOnUse">
        <rect width="4" height="4" fill="none" />
        <path d="M0 0h4M0 2h4" stroke="rgba(255,255,255,0.030)" strokeWidth="1" />
        <path d="M0 0v4M2 0v4" stroke="rgba(0,0,0,0.060)" strokeWidth="1" />
      </pattern>

      {/* The nap: fine, isotropic, and barely there. It is a texture you feel
          rather than see, and turning it up reads instantly as video noise. */}
      <filter id="clothNap" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="4" stitchTiles="stitch" seed="3" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      {/* A coarser, slower blotch underneath it, which is what keeps a large
          field of cloth from looking laminated. */}
      <filter id="clothMottle" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.013" numOctaves="3" seed="11" />
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0.7" intercept="0" />
        </feComponentTransfer>
      </filter>

      {/* ---- Light ---- */}
      {/*
        The lamp over the layout: centred over the numbers rather than the
        middle of the table, because that is where the pit hangs it, and tight
        enough to make a visible pool. A wide, weak cone is indistinguishable
        from raising the cloth's own brightness, and an evenly lit table is a
        diagram.
      */}
      <radialGradient id="lampCone" cx="62%" cy="36%" r="58%">
        <stop offset="0%" stopColor="#fff6d8" stopOpacity="0.15" />
        <stop offset="30%" stopColor="#fff2cc" stopOpacity="0.075" />
        <stop offset="66%" stopColor="#ffeec2" stopOpacity="0.02" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </radialGradient>
      {/* The smaller light over the head, so the wheel is not left in the dark
          corner of the layout's lamp. Static: the wheel's own rotor is motion
          enough at that end of the table. */}
      <radialGradient id="wheelLamp" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#fff6d8" stopOpacity="0.08" />
        <stop offset="55%" stopColor="#fff2cc" stopOpacity="0.035" />
        <stop offset="100%" stopColor="#fff2cc" stopOpacity="0" />
      </radialGradient>
      {/* What the lamps cannot reach. Multiplied, so it darkens the print as
          well as the cloth — otherwise the lettering floats above the table
          instead of being screened onto it. Green-black, never neutral. */}
      <radialGradient id="cornerFall" cx="58%" cy="40%" r="70%">
        <stop offset="24%" stopColor="#000000" stopOpacity="0" />
        <stop offset="54%" stopColor="#000a05" stopOpacity="0.26" />
        <stop offset="78%" stopColor="#000603" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#000302" stopOpacity="0.84" />
      </radialGradient>

      {/* The shadow the padded lip throws inward across the playing surface.
          Drawn as a fat blurred stroke clipped to the cloth, which is far
          cheaper than a real inset shadow over a surface this size. */}
      <filter id="bumperCast" x="-14%" y="-14%" width="128%" height="128%">
        <feGaussianBlur stdDeviation="10" />
      </filter>

      {/* ---- Brass ---- */}
      <linearGradient id="brass" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0%" stopColor="#f7e9a8" />
        <stop offset="28%" stopColor="#d4af37" />
        <stop offset="52%" stopColor="#8a6f1c" />
        <stop offset="74%" stopColor="#e0bd47" />
        <stop offset="100%" stopColor="#6d5615" />
      </linearGradient>

      {/* ---- The wheel's well ---- */}
      {/* Black leather, lit from above the layout: a touch warmer and lighter
          on the side the lamp is. */}
      <radialGradient id="wellLeather" cx="58%" cy="36%" r="72%">
        <stop offset="0%" stopColor="#2a211d" />
        <stop offset="46%" stopColor="#1a1412" />
        <stop offset="100%" stopColor="#070504" />
      </radialGradient>
      <radialGradient id="wellFloor" cx="50%" cy="46%" r="54%">
        <stop offset="0%" stopColor="#0b0706" />
        <stop offset="100%" stopColor="#030201" />
      </radialGradient>
      {/* The occlusion under the wheel, and the tray's recess: soft blurs. */}
      <filter id="wellShade" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="10" />
      </filter>
      <filter id="traySoft" x="-20%" y="-40%" width="140%" height="180%">
        <feGaussianBlur stdDeviation="3" />
      </filter>

      {/* Screen-printed ink sits *in* the nap, so it carries a little shadow of
          its own — in the cloth's own green-black, because a neutral shadow on
          a coloured cloth reads as a hole cut in it. */}
      <filter id="printInk" x="-8%" y="-8%" width="116%" height="116%">
        <feDropShadow dx="0" dy="1.1" stdDeviation="1" floodColor="#02140a" floodOpacity="0.6" />
      </filter>
    </>
  );
}

/** Clips for anything that must not spill past its surface. */
export function BedClips({ g }: { g: RouletteGeometry }) {
  return (
    <>
      <clipPath id="clothClip">
        <path d={tableShape(g, 0)} />
      </clipPath>
      <clipPath id="woodClip">
        <path d={tableShape(g, g.rail)} />
      </clipPath>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * The furniture
 * ------------------------------------------------------------------ */

/**
 * The well the wheel is set into, drawn under the print.
 *
 * A dark ring of occlusion where the bowl meets the table, a padded leather
 * ring stitched round its middle, a brass lip, and the floor — which is what
 * shows before the 3D wheel's first frame, or if WebGL is not there at all.
 * Every ring is squashed by the sine of the 3D camera's resting pitch, so the
 * well registers with the wheel's slightly elliptical silhouette rather than
 * with a circle it does not have.
 */
function WheelWell({ g }: { g: RouletteGeometry }) {
  const { cx, cy, r } = g.wheel;
  const k = WELL_SQUASH;
  const pad = r + 16;
  const lip = r + 18;
  const stitch = r + 8;
  // A highlight along the leather's upper-left edge, where the head lamp
  // catches it. Rounded, because this is rendered on the server too and the
  // last bit of a sine is not guaranteed to agree between the two engines.
  const a0 = (200 * Math.PI) / 180;
  const a1 = (290 * Math.PI) / 180;
  const q = (v: number) => Math.round(v * 100) / 100;
  const arc = (rr: number) =>
    `M ${q(cx + rr * Math.cos(a0))} ${q(cy + rr * k * Math.sin(a0))} A ${q(rr)} ${q(rr * k)} 0 0 1 ${q(cx + rr * Math.cos(a1))} ${q(cy + rr * k * Math.sin(a1))}`;
  return (
    <g>
      <ellipse
        cx={cx}
        cy={cy + 6}
        rx={r * 1.07}
        ry={r * 1.07 * k}
        fill="none"
        stroke="#000"
        strokeWidth={22}
        opacity={0.45}
        filter="url(#wellShade)"
      />
      <ellipse cx={cx} cy={cy} rx={pad} ry={pad * k} fill="url(#wellLeather)" />
      {/* The leather's own grain: the cloth's nap, turned up, so the ring is a
          material and not a flat fill. */}
      <ellipse
        cx={cx}
        cy={cy}
        rx={pad}
        ry={pad * k}
        filter="url(#clothNap)"
        opacity={0.1}
        style={{ mixBlendMode: 'overlay' }}
      />
      {/* Tuck-and-roll: a stitched seam round the middle of the pad. */}
      <ellipse
        cx={cx}
        cy={cy}
        rx={stitch}
        ry={stitch * k}
        fill="none"
        stroke="#000"
        strokeWidth={2.2}
        opacity={0.5}
      />
      <ellipse
        cx={cx}
        cy={cy}
        rx={stitch}
        ry={stitch * k}
        fill="none"
        stroke="#e9dcc4"
        strokeWidth={0.8}
        strokeDasharray="2.4 3.2"
        opacity={0.16}
      />
      <path d={arc(pad - 1.2)} fill="none" stroke="#fff" strokeWidth={1} opacity={0.12} />
      <ellipse cx={cx} cy={cy} rx={lip} ry={lip * k} fill="none" stroke="url(#brass)" strokeWidth={2.2} opacity={0.7} />
      <ellipse cx={cx} cy={cy} rx={r} ry={r * k} fill="url(#wellFloor)" />
      <ellipse cx={cx} cy={cy} rx={r} ry={r * k} fill="none" stroke="#000" strokeWidth={3} opacity={0.6} />
    </g>
  );
}

/**
 * Cup holders in the players' rail, one in each gap between the seat plates:
 * a dark ring with a shadowed inside and a worn brass lip. Subtle on purpose —
 * they are there to say "you are seated at this table", not to be looked at.
 */
function CupHolders({ g }: { g: RouletteGeometry }) {
  if (!g.plates) return null;
  const p = g.plates;
  const gap = (p.x1 - p.x0 - 5 * p.w) / 4;
  const y = g.h + g.rail * 0.69;
  const xs = [1, 2, 3, 4].map((i) => p.x0 + i * p.w + (i - 0.5) * gap);
  return (
    <g>
      {xs.map((x) => (
        <g key={x}>
          <circle cx={x} cy={y} r={7} fill="#0b0605" />
          <circle cx={x} cy={y + 1.2} r={5.4} fill="#000" opacity={0.7} />
          <circle cx={x} cy={y} r={7} fill="none" stroke="url(#brass)" strokeWidth={1.2} opacity={0.5} />
        </g>
      ))}
    </g>
  );
}

/**
 * Everything under the printed layout.
 *
 * Memoised on the geometry, which changes only when the window changes shape.
 * The felt above it re-renders on every hover and every chip placed, and this
 * subtree is the expensive part of it: three `feTurbulence` filters over the
 * whole surface, which the browser is happy to rasterise once and reuse but
 * would otherwise be asked to reconsider on every pointer move.
 */
function TableBedInner({ g }: { g: RouletteGeometry }) {
  const bumper = g.rail * BUMPER_SHARE;
  const wood = tableShape(g, g.rail);
  const lip = tableShape(g, bumper);
  const cloth = tableShape(g, 0);

  return (
    <g pointerEvents="none">
      {/* Wood */}
      <path d={wood} fill="url(#bedWood)" />
      <g clipPath="url(#woodClip)">
        {/* Clipped to the wood's own shape: a turbulence filter fills its
            filter region, which is a rectangle, so round the head of this table
            an unclipped one paints grain across the floor. */}
        <path d={wood} filter="url(#bedGrain)" opacity={0.28} style={{ mixBlendMode: 'overlay' }} />
      </g>
      {/* The rail's own top light, so its outer edge is rounded over and not cut. */}
      <path d={tableShape(g, g.rail - 1.2)} fill="none" stroke="#8a5f3f" strokeWidth={1.4} opacity={0.38} />
      <CupHolders g={g} />

      {/* The padded lip between the wood and the playing surface */}
      <path d={lip} fill="url(#bedBumper)" />

      {/* Cloth */}
      <path d={cloth} fill="url(#cloth)" />
      <g clipPath="url(#clothClip)">
        <path d={cloth} fill="url(#weave)" />
        <path d={cloth} filter="url(#clothMottle)" opacity={0.085} style={{ mixBlendMode: 'overlay' }} />
        <path d={cloth} filter="url(#clothNap)" opacity={0.095} style={{ mixBlendMode: 'overlay' }} />

        {/* The bumper's shadow falling inward onto the cloth. */}
        <path d={tableShape(g, 9)} fill="none" stroke="#000000" strokeWidth={20} opacity={0.5} filter="url(#bumperCast)" />
      </g>

      <WheelWell g={g} />
    </g>
  );
}

/** A dealer racks wheel chips in columns of twenty, which is also what a lammer on one says it is worth. */
const TRAY_COLUMN = 20;

/**
 * The dealer's colour tray, in front of the wheel: a recess in the cloth with
 * a column of every colour the table sells standing in it — the house keeps
 * all of them racked, whoever is seated — and a brass marker button on each
 * colour that is in play, the lammer a real dealer sets on a column to show it
 * has been sold and what a stack of it is worth. Losing chips are raked here
 * (`g.bank`), so it is also where the eye goes when a bet is lost.
 *
 * The columns are drawn full height, twenty chips each, with the same walls
 * as a stack on the layout. Short stacks were tried first and read as a row
 * of coloured pebbles: what makes a dealer's rack read as a rack is the
 * height, the ribbing of the chip edges down each column, and the brass
 * buttons catching the light on top.
 *
 * The felt paints it after the lamps, as it does the chips on the layout: it
 * is an object standing on the table rather than ink in the cloth, and under
 * the corner falloff its columns went to mud.
 *
 * Its own memo, on the colours rather than on the table, because a player
 * sitting down changes the tray and nothing else on the cloth.
 */
function ColourTrayInner({ g, colours }: { g: RouletteGeometry; colours: readonly number[] }) {
  const t = g.tray;
  if (!t) return null;
  const racked = WHEEL_CHIP_COLOURS.map((_, i) => i);
  const inset = 8;
  const col = (t.w - inset * 2) / racked.length;
  const x0 = t.x + inset;
  const r = Math.min(12, col * 0.4);
  const base = t.y + t.h - r - 5;
  const top = stackRise(TRAY_COLUMN, r);
  return (
    <g pointerEvents="none">
      {/* The recess: a darker floor, a soft shadow along its upper wall where
          the cloth's edge overhangs it, a padded lip like the table's own
          bumper, and a brass hairline inside it. */}
      <rect x={t.x} y={t.y} width={t.w} height={t.h} rx={10} fill="#020d06" opacity={0.62} />
      <g clipPath="url(#trayClip)">
        <rect x={t.x - 4} y={t.y - 6} width={t.w + 8} height={14} rx={6} fill="#000" opacity={0.6} filter="url(#traySoft)" />
        {/* Each column's channel, a shallow groove in the floor. */}
        {racked.map((c) => (
          <rect
            key={`ch-${c}`}
            x={x0 + (c + 0.5) * col - r - 1.5}
            y={t.y + 5}
            width={(r + 1.5) * 2}
            height={t.h - 8}
            rx={r + 1.5}
            fill="#000"
            opacity={0.28}
          />
        ))}
      </g>
      <rect x={t.x - 1.5} y={t.y - 1.5} width={t.w + 3} height={t.h + 3} rx={11.5} fill="none" stroke="url(#bedBumper)" strokeWidth={3.6} />
      <rect
        x={t.x + 0.6}
        y={t.y + 0.6}
        width={t.w - 1.2}
        height={t.h - 1.2}
        rx={9.4}
        fill="none"
        stroke="url(#brass)"
        strokeWidth={1}
        opacity={0.55}
      />
      {/* The lip's top edge, lit, as the rail's is. */}
      <path d={`M ${t.x + 10} ${t.y - 2.6} H ${t.x + t.w - 10}`} stroke="#8a5f3f" strokeWidth={1} opacity={0.4} />
      {racked.map((c) => {
        const x = x0 + (c + 0.5) * col;
        const sold = colours.includes(c);
        return (
          <g key={c} transform={`translate(${x} ${base})`}>
            <WheelStack segments={[{ colour: c, chips: TRAY_COLUMN }]} r={r} seed={c * 13 + 5} />
            {sold ? (
              // The lammer, sitting on the column's top chip, a little off
              // centre the way a dealer drops one.
              <g transform={`translate(${r * 0.28} ${-top - r * 0.22})`}>
                <ellipse cy={r * 0.12} rx={r * 0.5} ry={r * 0.42} fill="#010f07" opacity={0.45} />
                <circle r={r * 0.46} fill="#3b2c06" />
                <circle r={r * 0.4} fill="url(#brass)" />
                <circle r={r * 0.24} fill="none" stroke="#241610" strokeWidth={0.7} opacity={0.6} />
                <ellipse cx={-r * 0.12} cy={-r * 0.16} rx={r * 0.16} ry={r * 0.09} fill="#fff" opacity={0.35} />
              </g>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

/**
 * Everything over the printed layout but under the chips: the lamps, and the
 * dark they leave behind.
 *
 * Split from the bed on purpose — light falls on the print, not under it, and
 * the corner falloff has to dim the lettering as well as the cloth.
 *
 * The layout's lamp sways. A few units of drift at a few percent of opacity
 * over nineteen seconds is not consciously visible, and it is the difference
 * between a table and a paused screenshot of one. It is a CSS animation on a
 * `<g>` (`.lamp-sway`, in `felt.css`) rather than anything driven from React,
 * so it costs one compositor layer and no renders, and it stops dead under
 * `prefers-reduced-motion`.
 */
function TableLightInner({ g }: { g: RouletteGeometry }) {
  const bumper = g.rail * BUMPER_SHARE;
  const cloth = tableShape(g, 0);
  // Wide enough to reach the dealer's tray, which would otherwise sit in the
  // darkest corner of the cloth.
  const wr = g.wheel.r * 1.75;

  return (
    <g pointerEvents="none">
      <g clipPath="url(#clothClip)">
        <g className="lamp-sway">
          <path d={cloth} fill="url(#lampCone)" style={{ mixBlendMode: 'screen' }} />
        </g>
        <circle cx={g.wheel.cx} cy={g.wheel.cy} r={wr} fill="url(#wheelLamp)" style={{ mixBlendMode: 'screen' }} />
        <path d={cloth} fill="url(#cornerFall)" style={{ mixBlendMode: 'multiply' }} />
      </g>

      {/* Brass trim, last, so nothing dims it. */}
      <path
        d={tableShape(g, bumper * 0.55)}
        fill="none"
        stroke="url(#brass)"
        strokeWidth={Math.max(1.6, g.rail * 0.1)}
        opacity={0.62}
      />
      {/* A dark seam where the cloth is tucked under the lip. */}
      <path d={cloth} fill="none" stroke="#02140a" strokeWidth={1.6} opacity={0.85} />
    </g>
  );
}

/** The clip the tray's inner shadow needs; rendered in the felt's `defs`. */
export function TrayClip({ g }: { g: RouletteGeometry }) {
  if (!g.tray) return null;
  const t = g.tray;
  return (
    <clipPath id="trayClip">
      <rect x={t.x} y={t.y} width={t.w} height={t.h} rx={10} />
    </clipPath>
  );
}

export const TableBed = React.memo(TableBedInner);
export const TableLight = React.memo(TableLightInner);

/**
 * `colours` compared by content, not identity: a caller deriving the seated
 * colours from the table on every render would otherwise redraw the tray on
 * every render.
 */
export const ColourTray = React.memo(
  ColourTrayInner,
  (a, b) => a.g === b.g && a.colours.length === b.colours.length && a.colours.every((c, i) => c === b.colours[i]),
);
