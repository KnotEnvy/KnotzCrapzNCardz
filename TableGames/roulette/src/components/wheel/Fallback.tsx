'use client';

/**
 * The wheel from directly above, in SVG, for a browser that cannot open a
 * WebGL context.
 *
 * Nothing about the game depends on the 3D stage, so losing it must cost the
 * picture and nothing else: this draws the same wheel in the same box — the
 * bowl, the track, the eight diamonds, the pockets in their colours, the
 * turret's cross — and turns its rotor and moves its ball from the same
 * playback the 3D stage uses (`poseAt`). The box registers with the felt's
 * well exactly as the canvas does, because both put the rim at `FILL` of the
 * box.
 *
 * It prints no numbers. The pockets are colours only, so this DOM never holds
 * a digit a result check could mistake for the winning number.
 */

import * as React from 'react';
import type { Pocket, WheelKind } from '@/lib/engine/types';
import { WHEEL, diamondSeat, fretAngle, pocketAngle } from '@/lib/wheel/geometry';
import { rotorAngle, type BallRest, type RotorLaw, type SpinAnimation } from '@/lib/wheel/simulate';
import { FILL, POCKET_FILL, RING_FILL, UNIT, poseAt, ringCells } from './model';

export interface WheelFallbackProps {
  kind: WheelKind;
  winner: Pocket | null;
  law: RotorLaw;
  lawStart: number;
  rest: BallRest | null;
  spin: SpinAnimation | null;
  reducedMotion: boolean;
}

const HALF = 1 / FILL;
const R = (m: number) => m * UNIT;
const round = (v: number) => Math.round(v * 10000) / 10000;

/** A point in the SVG: world x to the right, world −z up the screen, as the camera sees it. */
function at(r: number, theta: number): [number, number] {
  return [round(R(r) * Math.cos(theta)), round(-R(r) * Math.sin(theta))];
}

/** An annular sector between two radii and two angles (anticlockwise from a0 to a1). */
function sector(r0: number, r1: number, a0: number, a1: number): string {
  const [ax, ay] = at(r1, a0);
  const [bx, by] = at(r1, a1);
  const [cx, cy] = at(r0, a1);
  const [dx, dy] = at(r0, a0);
  // SVG's y points down, so an anticlockwise arc on the wheel is sweep 0.
  return `M ${ax} ${ay} A ${round(R(r1))} ${round(R(r1))} 0 0 0 ${bx} ${by} L ${cx} ${cy} A ${round(R(r0))} ${round(R(r0))} 0 0 1 ${dx} ${dy} Z`;
}

export function WheelFallback({ kind, winner, law, lawStart, rest, spin, reducedMotion }: WheelFallbackProps) {
  const rotor = React.useRef<SVGGElement>(null);
  const ball = React.useRef<SVGCircleElement>(null);

  const cells = React.useMemo(() => {
    const all = ringCells(kind);
    const n = all.length;
    return all.map((cell) => {
      const a0 = fretAngle(cell.index, n);
      const a1 = fretAngle(cell.index - 1, n);
      return {
        key: cell.index,
        number: cell.pocket,
        wedge: sector(WHEEL.rPocketIn, WHEEL.rRotor, a0, a1),
        ring: sector(WHEEL.rPocketOut, WHEEL.rRotor, a0, a1),
        pocket: sector(WHEEL.rPocketIn, WHEEL.rPocketOut, a0, a1),
        ringFill: RING_FILL[cell.colour],
        pocketFill: POCKET_FILL[cell.colour],
        fret: [...at(WHEEL.rPocketIn, a0), ...at(WHEEL.rRotor, a0)],
        mark: at((WHEEL.rRotor + WHEEL.rPocketOut) / 2, pocketAngle(cell.index, n)),
        logo: cell.logo,
      };
    });
  }, [kind]);

  const lit = cells.find((c) => c.number === winner);

  const diamonds = React.useMemo(
    () =>
      Array.from({ length: WHEEL.diamondCount }, (_, i) => {
        const s = diamondSeat(i);
        const radial = (s.vertical ? WHEEL.diamondLong : WHEEL.diamondShort) / 2;
        const round_ = (s.vertical ? WHEEL.diamondShort : WHEEL.diamondLong) / 2;
        const tangent = s.angle + Math.PI / 2;
        const p = (dr: number, dt: number) => {
          const x = R(s.r) * Math.cos(s.angle) + R(dr) * Math.cos(s.angle) + R(dt) * Math.cos(tangent);
          const y = -(R(s.r) * Math.sin(s.angle) + R(dr) * Math.sin(s.angle) + R(dt) * Math.sin(tangent));
          return `${round(x)},${round(y)}`;
        };
        return { key: i, points: [p(radial, 0), p(0, round_), p(-radial, 0), p(0, -round_)].join(' ') };
      }),
    [],
  );

  // The rotor and the ball move every frame; React draws the wheel once and
  // this loop only rewrites two attributes.
  React.useEffect(() => {
    let frame = 0;
    let frozen: number | null = null;
    const draw = () => {
      const t = (performance.now() - lawStart) / 1000;
      if (reducedMotion && frozen === null) frozen = rotorAngle(law, t);
      const pose = poseAt({ law, rest, spin }, t, reducedMotion ? frozen : null);
      rotor.current?.setAttribute('transform', `rotate(${round((-pose.rotor * 180) / Math.PI)})`);
      const dot = ball.current;
      if (dot) {
        if (pose.ball) {
          const [x, y] = at(pose.ball.r, pose.ball.theta);
          dot.setAttribute('cx', String(x));
          dot.setAttribute('cy', String(y));
          dot.setAttribute('visibility', 'visible');
        } else dot.setAttribute('visibility', 'hidden');
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [law, lawStart, rest, spin, reducedMotion]);

  return (
    <svg className="absolute inset-0 h-full w-full" viewBox={`${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}`} aria-hidden>
      <defs>
        <radialGradient id="wheel-fallback-wood" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#8a3a1c" />
          <stop offset="70%" stopColor="#5a220f" />
          <stop offset="100%" stopColor="#2a0f07" />
        </radialGradient>
      </defs>
      <circle r={1} fill="url(#wheel-fallback-wood)" stroke="#1a0904" strokeWidth={0.01} />
      <circle r={R(WHEEL.rWall)} fill="#4a1d0e" stroke="#2a0f07" strokeWidth={0.008} />
      <circle r={R(0.3435)} fill="#2a1208" stroke="#c9a24e" strokeWidth={0.004} />
      {diamonds.map((d) => (
        <polygon key={d.key} points={d.points} fill="#dfe4ea" stroke="#8b929c" strokeWidth={0.003} />
      ))}
      <circle r={R(WHEEL.rStatorIn)} fill="#050302" />
      <g ref={rotor}>
        {cells.map((c) => (
          <g key={c.key}>
            <path d={c.ring} fill={c.ringFill} />
            <path d={c.pocket} fill={c.pocketFill} />
            <line x1={c.fret[0]} y1={c.fret[1]} x2={c.fret[2]} y2={c.fret[3]} stroke="#d8b460" strokeWidth={0.006} />
            {c.logo ? <circle cx={c.mark[0]} cy={c.mark[1]} r={0.022} fill="none" stroke="#f2d68a" strokeWidth={0.008} /> : null}
          </g>
        ))}
        <circle r={R(WHEEL.rPocketOut)} fill="none" stroke="#d8b460" strokeWidth={0.005} />
        <circle r={R(WHEEL.rPocketIn)} fill="#5a3a22" stroke="#d8b460" strokeWidth={0.008} />
        {lit ? (
          <g data-fx="winning-wedge" strokeLinejoin="round">
            <path d={lit.wedge} fill="#ffad24" fillOpacity={0.34} stroke="#ffa70c" strokeWidth={0.035} strokeOpacity={0.4} />
            <path d={lit.wedge} fill="none" stroke="#ffe69a" strokeWidth={0.012} />
          </g>
        ) : null}
        <circle r={R(0.08)} fill="#6e4a2c" />
        <path d="M -0.21 0 H 0.21 M 0 -0.21 V 0.21" stroke="#e6e9ee" strokeWidth={0.03} strokeLinecap="round" />
        <circle r={0.07} fill="#e6e9ee" stroke="#9aa1ab" strokeWidth={0.008} />
      </g>
      <circle ref={ball} r={R(WHEEL.ballR)} fill="#f6f3ec" stroke="#b8b2a4" strokeWidth={0.004} visibility="hidden" />
    </svg>
  );
}
