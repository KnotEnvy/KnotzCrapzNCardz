import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { expect, it, vi } from 'vitest';
import { FACE_AXES, MATERIAL_ORDER, type DicePose, type Quat } from '@/lib/dice/simulate';
import { DiceFallback } from './DiceFallback';

it('maps the six rounded geometry groups to the same outward normals as Rapier', () => {
  const cube = new RoundedBoxGeometry();
  const normals = cube.getAttribute('normal');
  expect(cube.groups.map((group) => group.materialIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  for (const { start, count, materialIndex } of cube.groups) {
    const normal = new Vector3();
    for (let i = start; i < start + count; i++) {
      normal.add(new Vector3().fromBufferAttribute(normals, i));
    }
    const face = MATERIAL_ORDER[materialIndex!];
    expect(normal.normalize().dot(new Vector3(...FACE_AXES[face]))).toBeCloseTo(1, 5);
  }
  cube.dispose();
});

const s = Math.SQRT1_2;
const rotations: Quat[] = [
  [0, 0, s, s], [0, 0, 0, 1], [-s, 0, 0, s],
  [s, 0, 0, s], [1, 0, 0, 0], [0, 0, -s, s],
];

it.each(rotations.map((q, index) => ({ q, face: index + 1 })))(
  'paints $face ivory pips on each upward SVG face at rest',
  ({ q, face }) => {
    const die: DicePose = { p: [0, 0.62, 0], q };
    const playback = { rest: { a: die, b: die }, sample: vi.fn() };
    const svg = renderToStaticMarkup(createElement(DiceFallback, { playback, rolling: false }));
    const tops = svg.split('<g data-face="').slice(1).filter((part) => part.includes('url(#dice-ruby)'));
    expect(tops).toHaveLength(2);
    for (const top of tops) {
      expect(top.match(/<circle /g)).toHaveLength(face);
    }
    expect(playback.sample).not.toHaveBeenCalled();
  },
);
