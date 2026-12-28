'use client';

/**
 * The dice, in three dimensions, over the felt.
 *
 * No physics runs here. The tumble was solved before the throw started (see
 * `lib/dice/simulate`), so this component is a playback head: it walks the
 * recorded poses at sixty frames a second, plays the recorded
 * contact impulses, and tells the store to settle up the
 * moment both dice come to rest.
 */

import { Environment, Lightformer, PerspectiveCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as React from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { diceClack, diceClink, diceWallBounce } from '@/lib/audio';
import { TABLE, MATERIAL_ORDER, type Impact } from '@/lib/dice/simulate';
import { createPlayback, type Playback } from '@/lib/dice/playback';
import { DiceFallback } from './DiceFallback';
import { useGame } from '@/lib/store/useGame';
import type { DieFace } from '@/lib/engine/types';

/* ------------------------------------------------------------------ *
 * Die faces, painted onto a canvas
 * ------------------------------------------------------------------ */

const PIPS: Record<DieFace, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.25, 0.25],
    [0.5, 0.5],
    [0.75, 0.75],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.5, 0.5],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  6: [
    [0.27, 0.22],
    [0.73, 0.22],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.78],
    [0.73, 0.78],
  ],
};

/** The fill is opaque even where the ruby body transmits the lamp. */
function faceMaterial(value: DieFace) {
  const size = 512;
  const surface = document.createElement('canvas');
  const mask = document.createElement('canvas');
  surface.width = surface.height = mask.width = mask.height = size;
  const paint = surface.getContext('2d')!;
  const resin = mask.getContext('2d')!;
  const ruby = paint.createRadialGradient(188, 155, 24, 256, 256, 354);
  ruby.addColorStop(0, '#ee1332');
  ruby.addColorStop(0.65, '#bc001c');
  ruby.addColorStop(1, '#770011');
  paint.fillStyle = ruby;
  paint.fillRect(0, 0, size, size);
  // Thin bands of red light just inside the polished bevel.
  for (const [width, ink] of [[28, '#ff14334d'], [13, '#ff454d88'], [5, '#ffbaa4']] as const) {
    paint.lineWidth = width;
    paint.strokeStyle = ink;
    paint.strokeRect(0, 0, size, size);
  }
  resin.fillStyle = '#fff';
  resin.fillRect(0, 0, size, size);
  resin.fillStyle = '#000';
  const r = size * 0.091;
  for (const [px, py] of PIPS[value]) {
    const x = px * size;
    const y = py * size;
    const ivory = paint.createRadialGradient(x, y + 3, r * 0.73, x, y, r);
    ivory.addColorStop(0, '#fffdf3');
    ivory.addColorStop(0.88, '#f5ebdc');
    ivory.addColorStop(1, '#a69089');
    paint.beginPath();
    paint.arc(x, y, r, 0, Math.PI * 2);
    paint.strokeStyle = '#6e0016';
    paint.lineWidth = 7;
    paint.stroke();
    paint.fillStyle = ivory;
    paint.fill();
    resin.beginPath();
    resin.arc(x, y, r + 3, 0, Math.PI * 2);
    resin.fill();
  }
  const map = new THREE.CanvasTexture(surface);
  const transmissionMap = new THREE.CanvasTexture(mask);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = transmissionMap.anisotropy = 8;
  return new THREE.MeshPhysicalMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    // Three's legacy reflectivity setter rewrites IOR (0.9 would produce
    // 2.125). Use the independent dielectric reflection strength instead.
    ior: 1.5,
    specularIntensity: 0.9,
    envMapIntensity: 1.1,
    transmissionMap,
    transmission: 0.16,
    thickness: 0.8,
    attenuationColor: new THREE.Color('#dd0024'),
    attenuationDistance: 1.2,
  });
}

const Studio = React.memo(function Studio() {
  return (
    <Environment resolution={256} frames={1} background={false}>
      <color attach="background" args={['#201813']} />
      {[-1, 1].map((side) => (
        <React.Fragment key={side}>
          <Lightformer form="rect" color="#fff2dc" intensity={2.8} scale={[5.2, 1.35]}
            position={[side * 3.1, 7, 0.6]} rotation={[Math.PI / 2, 0, 0]} />
          <Lightformer form="rect" color="#ffce88" intensity={0.75} scale={[6, 2.5]}
            position={[side * 6, 2, 0]} rotation={[0, -side * Math.PI / 2, 0]} />
        </React.Fragment>
      ))}
      <Lightformer form="rect" color="#fff2d1" intensity={0.5} scale={[13, 1]}
        position={[0, 3, -7]} />
      <Lightformer form="rect" color="#238257" intensity={0.36} scale={[18, 14]}
        position={[0, -3, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </Environment>
  );
});

/* ------------------------------------------------------------------ *
 * Contact shadow
 * ------------------------------------------------------------------ */

/**
 * The dark pool directly under a die.
 *
 * The shadow map already puts the die's cast shadow on the felt, but a mapped
 * shadow of a small object at this light distance stays roughly the same
 * weight whether the die is resting or six units up. What sells contact is the
 * opposite: a tight, dark blob when it lands and a wide, faint one while it is
 * in the air. This is that, driven straight off the die's height.
 */
function useContactBlobs(count: number) {
  return React.useMemo(
    () =>
      Array.from(
        { length: count },
        () =>
          new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.4,
            depthWrite: false,
          }),
      ),
    [count],
  );
}

/** Height above the felt at which a die stops darkening the cloth under it. */
const CONTACT_FADE = 5.5;

function applyContact(blob: THREE.Mesh | null, p: readonly number[], dieHalf: number) {
  if (!blob) return;
  const h = Math.max(0, p[1] - dieHalf);
  const k = Math.max(0, 1 - h / CONTACT_FADE);
  blob.position.set(p[0], 0.015, p[2]);
  const spread = 1 + h * 0.16;
  blob.scale.set(spread, spread, spread);
  (blob.material as THREE.MeshBasicMaterial).opacity = 0.44 * k * k;
}

/* ------------------------------------------------------------------ *
 * Playback
 * ------------------------------------------------------------------ */

function playImpact({ surface, force, xNorm }: Impact) {
  switch (surface) {
    case 'FELT': diceClack(force, xNorm); break;
    case 'PYRAMID_WALL': diceWallBounce(force, xNorm); break;
    case 'DIE_TO_DIE': diceClink(force, xNorm); break;
    case 'SIDE_RAIL': diceWallBounce(force * 0.55, xNorm); break;
  }
}

/**
 * Where the dice box sits relative to the felt, in world units: pushed toward
 * the viewer so the dice land on the open bands rather than the box numbers,
 * and to the left so they stay clear of the proposition column.
 */
const DICE_Z_OFFSET = 2.4;
const DICE_X_OFFSET = -2.7;

function Dice({ playback, rolling }: { playback: Playback; rolling: boolean }) {
  const materials = React.useMemo(() => MATERIAL_ORDER.map(faceMaterial), []);
  const geometry = React.useMemo(() => {
    const side = TABLE.dieHalf * 2;
    return new RoundedBoxGeometry(side, side, side, 2, 0.022);
  }, []);
  React.useEffect(() => () => {
    geometry.dispose();
    for (const material of materials) {
      material.map?.dispose();
      material.transmissionMap?.dispose();
      material.dispose();
    }
  }, [geometry, materials]);
  // One material per blob: opacity is written per die every frame, so a shared
  // instance would leave both dice wearing whichever one was updated last.
  const blobMaterials = useContactBlobs(2);
  const a = React.useRef<THREE.Mesh>(null);
  const b = React.useRef<THREE.Mesh>(null);
  const blobA = React.useRef<THREE.Mesh>(null);
  const blobB = React.useRef<THREE.Mesh>(null);

  useFrame(() => {
    if (!a.current || !b.current) return;
    const frame = rolling ? playback.sample(performance.now()) : playback.rest;
    a.current.position.fromArray(frame.a.p);
    a.current.quaternion.fromArray(frame.a.q);
    b.current.position.fromArray(frame.b.p);
    b.current.quaternion.fromArray(frame.b.q);

    applyContact(blobA.current, frame.a.p, TABLE.dieHalf);
    applyContact(blobB.current, frame.b.p, TABLE.dieHalf);
  });

  const half = TABLE.dieHalf;
  return (
    <>
      {/* Written out rather than mapped: collecting the two refs into an array
          to loop over reads them during render, which is what
          react-hooks/refs is there to stop. */}
      <mesh ref={blobA} material={blobMaterials[0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[half * 1.5, 24]} />
      </mesh>
      <mesh ref={blobB} material={blobMaterials[1]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[half * 1.5, 24]} />
      </mesh>
      <mesh ref={a} geometry={geometry} material={materials} castShadow receiveShadow />
      <mesh ref={b} geometry={geometry} material={materials} castShadow receiveShadow />
    </>
  );
}

/**
 * Frames the world so the table fills the felt behind it.
 *
 * The camera is declared rather than aimed with lookAt: with no yaw or roll,
 * pointing at the table is a single pitch angle, and stating it as a prop keeps
 * this component from reaching in and mutating three's camera every resize.
 */
function Rig() {
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  // Pull back on narrow windows so the throw never leaves the frame.
  const pullback = aspect < 1.9 ? 1.9 / Math.max(1.1, aspect) : 1;
  const y = 20.5 * pullback;
  const z = 14.5 * pullback;
  const target = 0.5;

  return (
    <PerspectiveCamera
      makeDefault
      fov={33}
      near={0.5}
      far={120}
      position={[0, y, z]}
      rotation={[-Math.atan2(y, z - target), 0, 0]}
    />
  );
}

// Probe the actual surface before Fiber measures it. Using a throwaway
// context here can exhaust a browser's last available WebGL slot.
function supportsWebGL(canvas: HTMLCanvasElement) {
  try {
    return canvas.getContext('webgl2', {
      alpha: true, antialias: true, powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
    });
  } catch {
    // Privacy settings may throw instead of returning null.
    return null;
  }
}

class WebGLBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  private renderer?: THREE.WebGLRenderer;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  private fail = () => this.setState({ failed: true });

  // Canvas.configure creates its renderer in an async effect. A rejection
  // there escapes React error boundaries. Prepare it in the synchronous
  // canvas ref instead, before the first nonzero measurement.
  private prepare = (canvas: HTMLCanvasElement | null) => {
    if (!canvas || this.renderer?.domElement === canvas) return;
    const context = supportsWebGL(canvas);
    if (!context) return this.fail();
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    } catch {
      this.fail();
    }
  };

  componentDidMount() {
    this.renderer?.domElement.addEventListener('webglcontextlost', this.fail, { once: true });
  }

  componentWillUnmount() {
    this.renderer?.domElement.removeEventListener('webglcontextlost', this.fail);
  }

  componentDidUpdate() {
    if (this.state.failed && this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.fail);
      // Fiber disposes its renderer on Canvas unmount. Release our reference too.
      this.renderer = undefined;
    }
  }

  render() {
    if (this.state.failed) return this.props.fallback;
    return (
      <Canvas
        ref={this.prepare}
        gl={() => this.renderer!}
        onCreated={({ gl }) => {
          if ('transmissionResolutionScale' in gl) gl.transmissionResolutionScale = 0.5;
        }}
        shadows="percentage"
        // On-demand rendering previously left the settled dice blank.
        frameloop="always"
        dpr={[1, 2]}
        style={{ pointerEvents: 'none', background: 'transparent' }}
      >
        {this.props.children}
      </Canvas>
    );
  }
}

export function DiceStage() {
  const animation = useGame((s) => s.animation);
  const rolling = useGame((s) => s.rolling);
  const settleDice = useGame((s) => s.settleDice);
  const playback = React.useMemo(
    () => animation && createPlayback(animation, playImpact, settleDice),
    [animation, settleDice],
  );
  React.useLayoutEffect(() => {
    // Start with the throw, even if the GPU takes time to draw its first frame.
    if (rolling && playback) playback.sample(performance.now());
  }, [playback, rolling]);

  // The canvas measures its container on mount. If the surrounding flex layout
  // has not settled by then the observer can miss the first pass and leave the
  // drawing buffer at its 300x150 default, so nudge it once the frame is laid
  // out. Harmless if it already measured correctly.
  // A timer rather than requestAnimationFrame: rAF is suspended in a hidden or
  // throttled tab, which is exactly the case where the first measurement is
  // most likely to have been missed.
  React.useEffect(() => {
    const id = setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <WebGLBoundary fallback={playback && <DiceFallback playback={playback} rolling={rolling} />}>
        <Rig />
        <Studio />
        {/* Enough fill to read the pips in shadow, not so much that the
            crimson washes out to pink under the key light. */}
        <ambientLight intensity={0.42} />
        <hemisphereLight args={['#dff3e6', '#06301f', 0.32]} />
        <directionalLight
          position={[6, 18, 10]}
          intensity={1.75}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-14}
          shadow-camera-right={14}
          shadow-camera-top={10}
          shadow-camera-bottom={-10}
          shadow-bias={-0.0008}
        />
        <directionalLight position={[-10, 8, -6]} intensity={0.35} color="#ffe6b0" />
        {/* Bounce off the cloth. A die sitting on a green table picks up green
            along its lower edges, and without it the crimson reads as if the
            dice were photographed against nothing. */}
        <directionalLight position={[0, -6, 3]} intensity={0.3} color="#2f9c62" />

        {/* The whole box sits forward of centre so the dice land on the open
            felt below the box numbers rather than on top of them. */}
        <group position={[DICE_X_OFFSET, 0, DICE_Z_OFFSET]}>
          {/* Invisible floor that catches the dice shadow and nothing else. */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[TABLE.halfX * 2, TABLE.halfZ * 2]} />
            <shadowMaterial opacity={0.42} />
          </mesh>

          {playback && <Dice playback={playback} rolling={rolling} />}
        </group>
      </WebGLBoundary>
    </div>
  );
}
