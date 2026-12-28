'use client';

import * as React from 'react';
import { VIEW } from '../table/layout';
import { PipFace } from '../table/Pips';
import { FACE_AXES, MATERIAL_ORDER, qRotate, TABLE, type DiceFrame, type DicePose, type Vec3 } from '@/lib/dice/simulate';
import type { Playback } from '@/lib/dice/playback';

// Orthographic view tilted slightly toward the shooter. Express everything
// in felt units so the shadow, body and printed betting bands scale together.
const UNIT = 60;
const SIDE = TABLE.dieHalf * 2 * UNIT;
const SIN = 0.4;
const COS = Math.sqrt(1 - SIN * SIN);
const depth = ([, y, z]: Vec3) => y * COS + z * SIN;
const vertical = ([, y, z]: Vec3) => z * COS - y * SIN;

function Shadow({ p }: DicePose) {
  const lift = Math.max(0, p[1] - TABLE.dieHalf);
  return (
    <ellipse cx={596 + p[0] * UNIT} cy={422 + p[2] * COS * UNIT}
      rx={SIDE * (0.83 + lift * 0.14)} ry={SIDE * (0.68 + lift * 0.12)}
      fill="url(#dice-shadow)" opacity={0.78 / (1 + lift)} />
  );
}

function Die({ p, q }: DicePose) {
  const x = 596 + p[0] * UNIT;
  const y = 422 + vertical(p) * UNIT;
  // Project the three rotated local axes once. Each visible plane uses
  // two as its printed face and the third to locate its centre.
  const axes = [qRotate(q, FACE_AXES[1]), qRotate(q, FACE_AXES[2]), qRotate(q, FACE_AXES[3])];
  return (
    <g transform={`translate(${x} ${y}) scale(${SIDE / 100})`}>
      {axes.map((normal, i) => {
        const facing = depth(normal);
        if (Math.abs(facing) < 0.001) return null;
        const sign = Math.sign(facing);
        const value = MATERIAL_ORDER[2 * i + (sign < 0 ? 1 : 0)];
        // Use the same texture axes as BoxGeometry, including the six's columns.
        const u = i === 0 ? axes[2] : axes[0];
        const v = i === 1 ? axes[2] : axes[1];
        const a = i === 0 ? -sign : i === 2 ? sign : 1;
        const b = i === 1 ? sign : -1;
        const matrix = [u[0] * a, vertical(u) * a, v[0] * b, vertical(v) * b,
          sign * 50 * normal[0], sign * 50 * vertical(normal)];
        const light = normal[1] * sign;
        return (
          <g key={i} data-face={value} transform={`matrix(${matrix.join(' ')})`}>
            <PipFace x={-50} y={-50} size={100} value={value}
              face={light > 0.55 ? 'url(#dice-ruby)' : 'url(#dice-garnet)'}
              pip={light > 0.55 ? '#fffdf3' : '#f9e3d6'} />
          </g>
        );
      })}
    </g>
  );
}

export function DiceFallback({ playback, rolling }: { playback: Playback; rolling: boolean }) {
  const [drawn, setDrawn] = React.useState<DiceFrame>();
  React.useEffect(() => {
    if (!rolling) return;
    let request: number;
    function tick() {
      setDrawn(playback.sample(performance.now()));
      request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playback, rolling]);

  const frame = rolling ? drawn : playback.rest;
  if (!frame) return null;
  const { a, b } = frame;
  const aNear = depth(a.p) > depth(b.p);
  return (
    <svg className="dice-fallback h-full w-full" data-fx="dice" viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}>
      <defs>
        <radialGradient id="dice-shadow">
          <stop stopColor="#000" />
          <stop offset="0.65" stopColor="#000" stopOpacity="0.65" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="dice-ruby" cx="38%" cy="28%" r="85%">
          <stop stopColor="#fb2740" />
          <stop offset="0.74" stopColor="#c40024" />
          <stop offset="1" stopColor="#8d0017" />
        </radialGradient>
        <linearGradient id="dice-garnet" x2="0.4" y2="1">
          <stop stopColor="#c40622" />
          <stop offset="1" stopColor="#640013" />
        </linearGradient>
      </defs>
      <Shadow {...a} />
      <Shadow {...b} />
      <Die {...(aNear ? b : a)} />
      <Die {...(aNear ? a : b)} />
    </svg>
  );
}
