'use client';

/**
 * The wheel, in three dimensions, in the well at the head of the table.
 *
 * No physics runs here. The ball's flight was solved on the click that spun
 * it (`lib/wheel/simulate`), and the rotor's motion is a law with a clock, so
 * this is a playback head, as craps' dice stage is: each frame it reads the
 * time, asks `poseAt` where the rotor and the ball are, and puts them there.
 * The store's timers read the same clock (`performance.now()` against the
 * law's start), so the ball lands in the picture on the frame the store
 * settles — neither waits for the other, and a hidden tab that stops drawing
 * cannot stop the game.
 *
 * Every surface the ball touches is lathed from the physics' own profiles
 * (`lib/wheel/geometry`) at the physics' own dimensions; the whole wheel is
 * then scaled so its rim is one unit from the spindle, the units the camera
 * and the lights are written in (design.md §3.12). A renderer that typed its
 * own figures would leave the ball floating over the track or sunk into it.
 *
 * The canvas is transparent and fills its box. The box is the close-up's
 * size; at rest the table scales it down about the well (`restTransform`), so
 * the canvas never reallocates as the close-up comes and goes and is crisp at
 * both ends. The result never reaches the DOM from here: the canvas is
 * `aria-hidden` and nothing in this file writes a number anywhere.
 */

import { Environment, Lightformer, PerspectiveCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as React from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pocket, WheelKind } from '@/lib/engine/types';
import { wheelOf } from '@/lib/engine/wheel';
import {
  FURNITURE,
  WHEEL,
  bowlProfile,
  coneProfile,
  diamondSeat,
  fretAngle,
  rotorProfile,
  statorProfile,
  turretProfile,
} from '@/lib/wheel/geometry';
import { FPS, rotorAngle, type BallRest, type RotorLaw, type SpinAnimation } from '@/lib/wheel/simulate';
import { WheelFallback } from './Fallback';
import {
  FOV,
  PITCH_CLOSE,
  PITCH_REST,
  TABLE_Y,
  UNIT,
  cameraPose,
  closeUpEase,
  closeUpTransition,
  contactOf,
  poseAt,
  ringCells,
  tweenAt,
  type Tween,
} from './model';
import { coneTexture, haloTexture, pocketTexture, ringTexture, statorTexture, winnerTexture, woodTexture } from './textures';

/* ------------------------------------------------------------------ *
 * Props
 * ------------------------------------------------------------------ */

export interface WheelStageProps {
  /** The wheel on the table. It must be the wheel `spin` and `rest` were made on. */
  kind: WheelKind;
  winner: Pocket | null;
  /**
   * The rotor's law: `spin.rotor` once a spin has been made, `idleLaw(...)`
   * before the first. It is drawn for every moment, so the rotor turns on
   * between spins without being told to.
   */
  law: RotorLaw;
  /**
   * `performance.now()`, in ms, at the law's t = 0 — for a spin's law, the
   * moment SPIN was pressed. The spin's frames play on this same clock. It
   * must be `performance.now()`, not `Date.now()`: the two clocks drift apart,
   * and the store's timers must agree with the picture.
   */
  lawStart: number;
  /**
   * Where the ball rests between spins (`spin.rest`, or `restFor(...)` after a
   * FAST spin), drawn riding its pocket. Null draws no ball. While `spin` is
   * in flight this is not read — the store knows the result from SPIN
   * onward, and the picture must not show it early.
   */
  rest: BallRest | null;
  /** The spin to play, or null. Leaving a finished spin here is harmless: after its rest frame the ball rides `rest`. */
  spin: SpinAnimation | null;
  /**
   * The close-up: the camera leans back from 74° to 50° and the box scales up
   * from `restTransform` to its full size, together, on design.md's curves.
   * The table raises it at "No more bets" and lowers it after the result.
   */
  closeUp: boolean;
  /**
   * prefers-reduced-motion. The rotor stops turning, the close-up cuts rather
   * than tweens, and a spin's ball is not flown: it is absent until the
   * flight's rest time and then sits in its pocket. The canvas renders on
   * demand, since nothing moves.
   */
  reducedMotion: boolean;
  /**
   * A CSS transform for the box while not in close-up — design.md §3.12's
   * `translate(wheel − closeUp) scale(restScale)`, which `restTransformFor`
   * in `./model` builds. It is tweened on the same curve as the camera. Omit
   * it when the parent moves the box itself.
   */
  restTransform?: string;
  /**
   * The CSS scale of the layer the box is laid out in — the Surface's felt
   * units to screen pixels, 0.747 on FULL at 1280 wide. The canvas is sized
   * from the box's layout size, which ignores every transform, so this is
   * what brings its drawing buffer down to the pixels it really covers at the
   * close-up. Default 1.
   */
  layerScale?: number;
}

/* ------------------------------------------------------------------ *
 * The wheel's parts, lathed from the physics' profiles
 * ------------------------------------------------------------------ */

const TAU = 2 * Math.PI;
const SEGMENTS = 192;

type Profile = ReadonlyArray<readonly [number, number]>;
const lathePoints = (profile: Profile) => profile.map(([r, y]) => new THREE.Vector2(r, y));

/** The bowl's outside from the cloth up, its rim, and its back wall down to the track. */
const BOWL = lathePoints([[WHEEL.rOuter, TABLE_Y], ...bowlProfile().slice(1)]);
/** The ball track and the apron, one smooth surface, and the lip where the bowl ends. */
const STATOR_PROFILE = statorProfile();
const STATOR = lathePoints(STATOR_PROFILE);
/** The rotor: the number ring, the outer pocket wall, the pocket floor — one lathe each, so each crease stays sharp. */
const [RING_OUT, RING_IN, WALL_FOOT, FLOOR_IN] = rotorProfile();
const RING = lathePoints([RING_OUT, RING_IN]);
const OUTER_WALL = lathePoints([RING_IN, WALL_FOOT]);
const FLOOR = lathePoints([WALL_FOOT, FLOOR_IN]);
/** The inner pocket wall, then the cone rising from its top to the turret. */
const CONE_PROFILE = coneProfile();
const INNER_WALL = lathePoints(CONE_PROFILE.slice(0, 2));
const CONE = lathePoints(CONE_PROFILE.slice(1));
/**
 * The turret on its flange. The flange sits on the cone's last few
 * millimetres and closes the ring between the cone's top and the turret's
 * foot, which the two profiles leave open.
 */
const TURRET: Profile = [
  [0.086, FURNITURE.coneTopY - 0.0008],
  [0.083, FURNITURE.coneTopY + 0.003],
  [0.062, FURNITURE.coneTopY + 0.0045],
  ...turretProfile().slice(1),
];

/** The frets, one chrome capsule per pocket boundary, merged into one mesh in the rotor's frame. */
function fretGeometry(n: number): THREE.BufferGeometry {
  const length = WHEEL.rPocketOut - WHEEL.rPocketIn;
  const stemH = WHEEL.fretH - WHEEL.fretC;
  const stem = new THREE.BoxGeometry(length, stemH, 2 * WHEEL.fretC);
  stem.translate(0, stemH / 2, 0);
  const crown = new THREE.CylinderGeometry(WHEEL.fretC, WHEEL.fretC, length, 12, 1);
  crown.rotateZ(Math.PI / 2);
  crown.translate(0, stemH, 0);
  const one = mergeGeometries([stem, crown]);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const fret = one.clone();
    fret.translate((WHEEL.rPocketOut + WHEEL.rPocketIn) / 2, 0, 0);
    fret.rotateY(fretAngle(i, n));
    parts.push(fret);
  }
  const merged = mergeGeometries(parts);
  for (const g of [stem, crown, one, ...parts]) g.dispose();
  return merged;
}

/**
 * The eight diamonds: rhombic pyramids on the apron, seated and tilted where
 * the physics put the ones the ball hits, long axis radial on the even ones
 * and tangential on the odd. Faceted, because a deflector is.
 */
function diamondGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < WHEEL.diamondCount; i++) {
    const seat = diamondSeat(i);
    // ConeGeometry's four base corners lie on ±x and ±z: x becomes radial, z tangential.
    const g = new THREE.ConeGeometry(1, 1, 4, 1, true).toNonIndexed();
    g.translate(0, 0.5, 0);
    const radial = (seat.vertical ? WHEEL.diamondLong : WHEEL.diamondShort) / 2;
    const tangential = (seat.vertical ? WHEEL.diamondShort : WHEEL.diamondLong) / 2;
    g.scale(radial, WHEEL.diamondH, tangential);
    // Lean with the apron, which rises toward the rim, and sink a hair so the
    // flat base meets the gently curved surface along its whole length.
    g.rotateZ(seat.tilt);
    g.translate(seat.r, seat.y - 0.0004, 0);
    g.rotateY(seat.angle);
    g.computeVertexNormals();
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** The turret, its flange and the cross handle with its four knobs, as one chrome mesh. */
function turretGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.LatheGeometry(lathePoints(TURRET), 96)];
  const hub = 0.012;
  const length = FURNITURE.handleReach - hub;
  for (let k = 0; k < FURNITURE.handleArms; k++) {
    const a = (k * TAU) / FURNITURE.handleArms;
    // Tapered toward the knob, as a cast handle is.
    const arm = new THREE.CylinderGeometry(FURNITURE.handleArmR * 0.72, FURNITURE.handleArmR, length, 20, 1);
    arm.rotateZ(-Math.PI / 2);
    arm.translate(hub + length / 2, FURNITURE.handleY, 0);
    arm.rotateY(a);
    const knob = new THREE.SphereGeometry(FURNITURE.handleKnobR, 24, 16);
    knob.scale(1.12, 1, 1);
    knob.translate(FURNITURE.handleReach, FURNITURE.handleY, 0);
    knob.rotateY(a);
    parts.push(arm, knob);
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/* ------------------------------------------------------------------ *
 * Materials
 * ------------------------------------------------------------------ */

/**
 * Polished chrome: the diamonds, the frets and the turret. Metal has no
 * colour of its own to show, only what it reflects, which is why this scene
 * carries an environment (craps' dice had none, and chrome without one
 * renders black).
 */
function Chrome({ roughness = 0.14, intensity = 1.15 }: { roughness?: number; intensity?: number }) {
  return <meshStandardMaterial color="#e8ecf2" metalness={1} roughness={roughness} envMapIntensity={intensity} />;
}

/**
 * Lacquered wood. A full clearcoat is right here, where craps had to hold its
 * dice at 0.8: with an environment to reflect, the coat polishes rather than
 * dims.
 */
function Lacquer({ map, roughness = 0.4, intensity = 0.9 }: { map: THREE.Texture; roughness?: number; intensity?: number }) {
  return <meshPhysicalMaterial map={map} roughness={roughness} clearcoat={1} clearcoatRoughness={0.07} envMapIntensity={intensity} />;
}

/* ------------------------------------------------------------------ *
 * The bowl (fixed) and the rotor (turning)
 * ------------------------------------------------------------------ */

function Bowl() {
  const wood = React.useMemo(() => woodTexture(), []);
  const stator = React.useMemo(() => statorTexture(STATOR_PROFILE), []);
  const diamonds = React.useMemo(() => diamondGeometry(), []);
  React.useEffect(() => () => diamonds.dispose(), [diamonds]);
  return (
    <group>
      <mesh castShadow receiveShadow>
        <latheGeometry args={[BOWL, SEGMENTS]} />
        <Lacquer map={wood} roughness={0.36} />
      </mesh>
      <mesh receiveShadow>
        <latheGeometry args={[STATOR, SEGMENTS]} />
        {/* The bowl's inside faces the lamp; a little less of the room in its
            lacquer keeps the track reading as wood rather than as glare. */}
        <Lacquer map={stator} roughness={0.32} intensity={0.7} />
      </mesh>
      <mesh geometry={diamonds} castShadow receiveShadow>
        <Chrome roughness={0.18} intensity={1.7} />
      </mesh>
      {/* The dark under the rotor, seen through the hairline between the
          rotor's edge and the bowl's lip. Without it that gap would show the
          cloth through the transparent canvas. */}
      <mesh position={[0, -0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[WHEEL.rStatorIn + 0.002, 96]} />
        <meshBasicMaterial color="#050302" />
      </mesh>
    </group>
  );
}

function Rotor({ kind, winner }: Pick<WheelStageProps, 'kind' | 'winner'>) {
  const n = wheelOf(kind).size;
  const ring = React.useMemo(() => ringTexture(kind), [kind]);
  const pockets = React.useMemo(() => pocketTexture(kind), [kind]);
  // An instance-local UV transform keeps the painted mask reusable across spins.
  const glow = React.useMemo(() => winnerTexture(kind).clone(), [kind]);
  React.useEffect(() => () => glow.dispose(), [glow]);
  const cone = React.useMemo(() => coneTexture(), []);
  const frets = React.useMemo(() => fretGeometry(n), [n]);
  const turret = React.useMemo(() => turretGeometry(), []);
  React.useEffect(() => () => frets.dispose(), [frets]);
  React.useEffect(() => () => turret.dispose(), [turret]);

  // The ring is repainted once the display face has loaded; a canvas that
  // renders on demand has to be told to draw that.
  const invalidate = useThree((s) => s.invalidate);
  React.useLayoutEffect(() => {
    const cell = ringCells(kind).find((c) => c.pocket === winner);
    if (cell) glow.offset.set(0.5 - cell.u, 0);
    invalidate();
  }, [glow, kind, winner, invalidate]);
  const emission = { emissiveMap: glow, emissive: '#ffffff', emissiveIntensity: winner === null ? 0 : 1.8 };

  React.useEffect(() => {
    let live = true;
    void ring.ready.then(() => {
      if (live) invalidate();
    });
    return () => {
      live = false;
    };
  }, [ring, invalidate]);

  return (
    <>
      <mesh receiveShadow>
        <latheGeometry args={[RING, SEGMENTS * 2]} />
        <meshPhysicalMaterial map={ring.texture} {...emission} roughness={0.3} clearcoat={0.8} clearcoatRoughness={0.08} envMapIntensity={0.8} />
      </mesh>
      {[OUTER_WALL, FLOOR, INNER_WALL].map((points, i) => (
        <mesh key={i} receiveShadow>
          <latheGeometry args={[points, SEGMENTS * 2]} />
          <meshStandardMaterial map={pockets} {...emission} roughness={0.55} envMapIntensity={0.6} />
        </mesh>
      ))}
      <mesh geometry={frets} castShadow receiveShadow>
        {/* Frets are thin enough that sharp chrome shows mostly the dark
            between the lights; a softer, brighter finish keeps them reading
            as metal at the close-up's pitch. */}
        <Chrome roughness={0.26} intensity={1.9} />
      </mesh>
      <mesh receiveShadow castShadow>
        <latheGeometry args={[CONE, SEGMENTS]} />
        <meshPhysicalMaterial map={cone} roughness={0.35} clearcoat={0.85} clearcoatRoughness={0.08} envMapIntensity={0.9} />
      </mesh>
      <mesh geometry={turret} castShadow receiveShadow>
        <Chrome roughness={0.1} />
      </mesh>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Playback
 * ------------------------------------------------------------------ */

const UP = new THREE.Vector3(0, 1, 0);
const TANGENT = new THREE.Vector3(0, 0, 1);
/** A circle is drawn in the xy plane; this lays it flat. */
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const lean = new THREE.Quaternion();

interface PlaybackProps {
  kind: WheelKind;
  winner: Pocket | null;
  law: RotorLaw;
  lawStart: number;
  rest: BallRest | null;
  spin: SpinAnimation | null;
  reducedMotion: boolean;
}

/**
 * The wheel in stage units: scaled so the rim is one unit out, and lowered so
 * the cloth is at y = 0. The rotor group turns by the law's angle; the ball
 * and its contact shadow are placed in the bowl's frame, so a ball riding the
 * rotor is simply a ball whose angle is the rotor's plus its pocket's.
 */
function Wheel({ kind, winner, law, lawStart, rest, spin, reducedMotion }: PlaybackProps) {
  const rotor = React.useRef<THREE.Group>(null);
  const ball = React.useRef<THREE.Mesh>(null);
  const blob = React.useRef<THREE.Mesh>(null);
  /** Under reduced motion, the angle the rotor was stopped at. */
  const frozen = React.useRef<number | null>(null);

  useFrame(() => {
    const t = (performance.now() - lawStart) / 1000;
    if (!reducedMotion) frozen.current = null;
    else if (frozen.current === null) frozen.current = rotorAngle(law, t);
    const pose = poseAt({ law, rest, spin }, t, frozen.current);

    if (rotor.current) rotor.current.rotation.y = pose.rotor;
    const b = ball.current;
    const s = blob.current;
    if (!b || !s) return;
    if (!pose.ball) {
      b.visible = false;
      s.visible = false;
      return;
    }
    const { r, theta, y } = pose.ball;
    b.visible = true;
    b.position.set(r * Math.cos(theta), y, -r * Math.sin(theta));

    const contact = contactOf(pose.ball);
    s.visible = contact.opacity > 0.01;
    s.position.set(contact.r * Math.cos(theta), contact.y + 0.0003, -contact.r * Math.sin(theta));
    s.quaternion.setFromAxisAngle(UP, theta).multiply(lean.setFromAxisAngle(TANGENT, contact.tilt)).multiply(FLAT);
    s.scale.setScalar(contact.spread);
    (s.material as THREE.MeshBasicMaterial).opacity = contact.opacity;
  });

  return (
    <group scale={UNIT} position={[0, -TABLE_Y * UNIT, 0]}>
      <Bowl />
      <group ref={rotor}>
        <Rotor kind={kind} winner={winner} />
      </group>
      <mesh ref={blob} visible={false} renderOrder={1}>
        <circleGeometry args={[WHEEL.ballR * 1.1, 28]} />
        <meshBasicMaterial color="#000000" transparent opacity={0} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      <mesh ref={ball} visible={false} castShadow>
        <sphereGeometry args={[WHEEL.ballR, 32, 20]} />
        {/* Ivorine: a warm white, polished. */}
        <meshPhysicalMaterial color="#f6f3ec" roughness={0.18} clearcoat={0.7} clearcoatRoughness={0.1} sheen={0.2} envMapIntensity={0.9} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ *
 * The cloth around the wheel
 * ------------------------------------------------------------------ */

/**
 * How far the wheel's shadow reaches onto the cloth, in rim radii: short of
 * the canvas's edge (the rim is `FILL` of it), so the canvas's square never
 * shows as a line across the felt.
 */
const HALO = 1.09;

/**
 * The wheel seated in its well: a soft dark that the cabinet throws on the
 * cloth round the rim (painted, because the key light is nearly overhead and
 * would cast almost nothing), and an invisible disc that catches what the
 * light does cast.
 */
function TableShadow() {
  const halo = React.useMemo(() => haloTexture(1, HALO), []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} renderOrder={-1}>
        <ringGeometry args={[1, HALO, 160]} />
        <meshBasicMaterial map={halo} transparent depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
        <ringGeometry args={[1, HALO, 160]} />
        <shadowMaterial transparent opacity={0.38} depthWrite={false} />
      </mesh>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Light
 * ------------------------------------------------------------------ */

/**
 * The room. A warm lamp hangs over the wheel, slightly toward the layout, so
 * shadows fall a little toward the table's head as the felt's printed lamp
 * implies. Chrome and lacquer need something to reflect, so a small
 * environment is built from light panels once, on the GPU: no image to fetch,
 * so the static export and the offline app lose nothing. Memoised, because
 * the environment re-renders its cube whenever its children change identity.
 */
const Studio = React.memo(function Studio() {
  return (
    <>
      <Environment resolution={128} frames={1} background={false}>
        {/* The pit at night: dim, warm, never black — chrome that reflects
            black reads as a hole, not as metal. */}
        <color attach="background" args={['#1b1510']} />
        {/* The lamp over the wheel, and the glow it throws on the ceiling. */}
        <Lightformer form="rect" intensity={2.6} color="#fff1d6" scale={[3.6, 3.6]} position={[0.5, 6, 0.3]} rotation={[Math.PI / 2, 0, 0]} />
        <Lightformer form="circle" intensity={0.5} color="#ffe6c4" scale={[20, 20]} position={[0, 7, 0]} rotation={[Math.PI / 2, 0, 0]} />
        {/* The far side of the room — what the chrome's upper faces show the
            camera — and the near side behind the players. */}
        <Lightformer form="rect" intensity={0.5} color="#f0c894" scale={[14, 3.5]} position={[0, 3, -6]} />
        <Lightformer form="rect" intensity={0.55} color="#ffe2b8" scale={[14, 3]} position={[0, 2.6, 6]} />
        {/* The pit's cool fill from either side. */}
        <Lightformer form="rect" intensity={0.5} color="#cfe0ff" scale={[3, 6]} position={[-6, 2.2, 0]} />
        <Lightformer form="rect" intensity={0.5} color="#cfe0ff" scale={[3, 6]} position={[6, 2.2, 0]} />
        {/* Below: the wheel's own wood close in, the cloth beyond it. A
            chrome post seen from above reflects what lies around its foot. */}
        <Lightformer form="circle" intensity={0.45} color="#7a3a1a" scale={[9, 9]} position={[0, -2, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        {/* The lamp's pool on the bowl's rim round the post: the bright band a
            chrome spindle shows, which is what makes it read as chrome. */}
        <Lightformer form="ring" intensity={1.2} color="#ffd9a8" scale={[3.7, 3.7]} position={[0, -1.9, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        <Lightformer form="rect" intensity={0.16} color="#1f7a45" scale={[18, 18]} position={[0, -3, 0]} rotation={[-Math.PI / 2, 0, 0]} />
      </Environment>
      <ambientLight intensity={0.28} />
      <hemisphereLight args={['#fff3dc', '#0b3b20', 0.35]} />
      <directionalLight
        position={[1.8, 7, 0.8]}
        intensity={1.6}
        color="#fff2dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.004}
        shadow-camera-left={-1.4}
        shadow-camera-right={1.4}
        shadow-camera-top={1.4}
        shadow-camera-bottom={-1.4}
        shadow-camera-near={3}
        shadow-camera-far={12}
      />
      {/* Bounce off the cloth, as craps lights its dice: a wheel sitting in
          green picks up green along its lower edges. */}
      <directionalLight position={[0, -3, 1.5]} intensity={0.25} color="#2f9c62" />
    </>
  );
});

/* ------------------------------------------------------------------ *
 * Camera
 * ------------------------------------------------------------------ */

/**
 * The camera: nearly overhead at rest, leaning back for the close-up. The
 * pitch is eased by the same cubic-bezier as the box's CSS transform and
 * starts on the frame the prop changes, which is the frame the browser starts
 * the transition, so the two move as one.
 */
function Rig({ closeUp, reducedMotion }: { closeUp: boolean; reducedMotion: boolean }) {
  const camera = React.useRef<THREE.PerspectiveCamera>(null);
  const target = closeUp ? PITCH_CLOSE : PITCH_REST;
  const tween = React.useRef<Tween>({ from: target, to: target, start: -Infinity, ease: closeUpEase(closeUp) });

  useFrame((state) => {
    const cam = camera.current;
    if (!cam) return;
    const now = performance.now();
    const tw = tween.current;
    if (tw.to !== target) {
      tween.current = { from: tweenAt(tw, now), to: target, start: now, ease: closeUpEase(closeUp) };
    }
    const pitch = reducedMotion ? target : tweenAt(tween.current, now);
    const pose = cameraPose(pitch, state.size.width / Math.max(1, state.size.height));
    cam.position.set(pose.position[0], pose.position[1], pose.position[2]);
    cam.rotation.set(pose.rotationX, 0, 0);
  });

  // Where the camera starts, fixed at mount: after that only the frame loop
  // moves it, so a re-render never re-applies a pose the tween has left.
  const [initial] = React.useState(() => {
    const pose = cameraPose(target, 1);
    return { position: pose.position, rotation: [pose.rotationX, 0, 0] as [number, number, number] };
  });
  return <PerspectiveCamera ref={camera} makeDefault fov={FOV} near={0.1} far={40} position={initial.position} rotation={initial.rotation} />;
}

/**
 * Asks an on-demand canvas for a frame whenever what it shows changes: a
 * prop, and — under reduced motion, when the ball is not flown — the moment
 * a spin's ball comes to rest and appears in its pocket.
 */
function Invalidator({ law, lawStart, rest, spin, kind, closeUp, reducedMotion }: PlaybackProps & { closeUp: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  React.useEffect(() => {
    invalidate();
  }, [invalidate, law, lawStart, rest, spin, kind, closeUp, reducedMotion]);
  React.useEffect(() => {
    if (!reducedMotion || !spin) return;
    const due = lawStart + (spin.restIndex / FPS) * 1000 - performance.now();
    if (due < 0) return;
    const id = setTimeout(() => invalidate(), due + 16);
    return () => clearTimeout(id);
  }, [invalidate, lawStart, spin, reducedMotion]);
  return null;
}

/* ------------------------------------------------------------------ *
 * The stage
 * ------------------------------------------------------------------ */

// Three logs a renderer error before throwing on browsers without WebGL 2.
// Probe once when the client-only chunk loads and release the test context.
function supportsWebGL2(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const hasWebGL = typeof document !== 'undefined' && supportsWebGL2();

/**
 * WebGL can fail to start — an old device, a blocklisted driver, a browser
 * that has run out of contexts. The canvas then throws, and the wheel is
 * drawn flat in SVG in the same box instead.
 */
class StageBoundary extends React.Component<{ fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: !hasWebGL };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The most device pixels a CSS pixel is drawn with: a retina screen is worth it, a 3× phone is not. */
const MAX_DPR = 2;

export function WheelStage({ kind, winner, law, lawStart, rest, spin, closeUp, reducedMotion, restTransform, layerScale = 1 }: WheelStageProps) {
  // The canvas measures its box on mount. If the surrounding layout has not
  // settled by then it can keep its 300×150 default, so nudge it once the
  // frame is laid out (craps' fix). A timer, not requestAnimationFrame, which
  // is suspended in exactly the hidden tab where the first measure is missed.
  React.useEffect(() => {
    const id = setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    return () => clearTimeout(id);
  }, []);

  const playback = { kind, winner, law, lawStart, rest, spin, reducedMotion };
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden
      data-winning-pocket={winner ?? undefined}
      style={
        restTransform === undefined
          ? undefined
          : {
              transform: closeUp ? 'none' : restTransform,
              transition: closeUpTransition(closeUp, reducedMotion),
              transformOrigin: 'center',
              willChange: 'transform',
            }
      }
    >
      <StageBoundary fallback={<WheelFallback {...playback} />}>
        <Canvas
          // 'percentage' is PCFShadowMap; the softer default is deprecated in
          // this three and falls back to it anyway.
          shadows="percentage"
          // The rotor idles for the whole session, so there is always
          // something to draw — unless motion is reduced, when nothing moves
          // and a frame is drawn only when something changes.
          frameloop={reducedMotion ? 'demand' : 'always'}
          // Measure the box's layout size, not its on-screen rectangle. The
          // rectangle includes the rest scale (and the Surface's), so the
          // canvas would be allocated at a quarter of its area and then
          // shrunk again — and re-allocated mid-tween whenever the page
          // scrolled. The layout size never changes with the close-up.
          resize={{ offsetSize: true }}
          // The buffer is the pixels the box covers at the close-up: the
          // layout size times the layer's scale times the screen's density.
          dpr={[layerScale, MAX_DPR * layerScale]}
          gl={{ alpha: true, antialias: true }}
          style={{ pointerEvents: 'none', background: 'transparent' }}
        >
          <Rig closeUp={closeUp} reducedMotion={reducedMotion} />
          <Studio />
          <TableShadow />
          <Wheel {...playback} />
          <Invalidator {...playback} closeUp={closeUp} />
        </Canvas>
      </StageBoundary>
    </div>
  );
}
