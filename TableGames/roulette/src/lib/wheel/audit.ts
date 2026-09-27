/**
 * What every spin is held to.
 *
 * One function that reads a finished animation back the way a sceptical
 * viewer would — frame by frame, against the wheel's own surfaces and the
 * rules of a legal spin — and lists everything wrong with it. The everyday
 * tests run it over a few hundred spins and the stats suite over thousands;
 * keeping the checks here means the two suites cannot drift into holding the
 * physics to different standards.
 *
 * It never throws and never changes anything: an empty `problems` list is the
 * verdict.
 */

import { wheelIndex, wheelOf } from '@/lib/engine/wheel';
import { WHEEL, indexAt, surfaceBallY } from './geometry';
import { rotorAngle, rotorOmega, spinDecel } from './rotor';
import { FPS, frameAt, pocketUnderBall, restingFrame, type SpinAnimation } from './simulate';

const TAU = 2 * Math.PI;

/** The largest a frame may move from the one before it. */
export const MAX_STEP = { r: 0.025, theta: 0.25, y: 0.025, rotor: 0.1 } as const;

/** How far below a surface the ball's centre may be drawn (the integration's slack), metres. */
const SURFACE_SLACK = 0.0015;

/**
 * The highest the ball's centre may go, metres. A diamond can pop the ball
 * four or five centimetres off the apron — briefly higher than the rim, as a
 * real ball sometimes is — but the back wall holds it radially, so it can
 * never leave the wheel.
 */
export const MAX_Y = 0.15;

export interface SpinAudit {
  /** Everything wrong with the animation, in words. Empty when it keeps every rule. */
  problems: string[];
  /** The largest per-frame movement of each quantity. */
  maxStep: { r: number; theta: number; y: number; rotor: number };
  /** The highest the ball's centre went, metres. */
  maxY: number;
  /** Laps the ball ran on the track after "no more bets". */
  lapsAfterNoMoreBets: number;
  /** The world angle, in [0, 2π), at which the ball left the track. */
  leaveAngle: number;
}

export function auditSpin(anim: SpinAnimation): SpinAudit {
  const problems: string[] = [];
  const say = (text: string) => {
    if (problems.length < 20) problems.push(text);
  };
  const { frames, rotor: law, times, index, rest } = anim;
  const wheel = wheelOf(anim.kind);
  const maxStep = { r: 0, theta: 0, y: 0, rotor: 0 };
  let maxY = 0;

  // The landing.
  const last = frames[anim.restIndex];
  if (anim.restIndex !== frames.length - 1) say('restIndex is not the last frame');
  if (pocketUnderBall(last, anim.kind) !== anim.pocket) say(`rests under ${pocketUnderBall(last, anim.kind)}, not ${anim.pocket}`);
  if (rest.pocket !== anim.pocket || rest.index !== wheelIndex(wheel, anim.pocket)) say('rest names the wrong pocket');
  if (indexAt(rest.psi, wheel.size) !== rest.index || rest.psi < -Math.PI || rest.psi >= Math.PI) say(`rest's angle ${rest.psi} is not in its pocket`);
  if (!(last.r > WHEEL.rPocketIn && last.r < WHEEL.rPocketOut)) say(`rests outside the pocket ring (r ${last.r})`);
  if (Math.abs(last.y - WHEEL.ballR) > 0.001) say(`rests off the pocket floor (y ${last.y})`);
  const riding = restingFrame(law, rest, anim.restIndex / FPS);
  const drift = Math.abs(((((riding.theta - last.theta) % TAU) + TAU + Math.PI) % TAU) - Math.PI);
  if (drift > 1e-9 || riding.r !== last.r || riding.y !== last.y) say('the resting ball does not continue the last frame');

  // Every frame: finite, on the rotor's law, inside the bowl, above its surfaces, and moving smoothly.
  for (let k = 0; k < frames.length; k++) {
    const f = frames[k];
    if (![f.r, f.theta, f.y, f.rotor].every(Number.isFinite)) {
      say(`frame ${k} is not finite`);
      continue;
    }
    if (f.rotor !== rotorAngle(law, k / FPS)) say(`frame ${k} is off the rotor's law`);
    if (f.r > WHEEL.rTrack + 1e-9 || f.r < WHEEL.rPocketIn + WHEEL.ballR - 1e-9) say(`frame ${k} leaves the bowl (r ${f.r})`);
    if (f.y < surfaceBallY(f.r) - SURFACE_SLACK) say(`frame ${k} sinks into the surface (y ${f.y} at r ${f.r})`);
    if (f.y > MAX_Y) say(`frame ${k} flies out of the bowl (y ${f.y})`);
    maxY = Math.max(maxY, f.y);
    if (k > 0) {
      const p = frames[k - 1];
      maxStep.r = Math.max(maxStep.r, Math.abs(f.r - p.r));
      maxStep.theta = Math.max(maxStep.theta, Math.abs(f.theta - p.theta));
      maxStep.y = Math.max(maxStep.y, Math.abs(f.y - p.y));
      maxStep.rotor = Math.max(maxStep.rotor, Math.abs(f.rotor - p.rotor));
    }
    if (k >= index.release && k < anim.hitIndex && f.r <= WHEEL.rRotor) say(`frame ${k} is over the rotor before the drop`);
    if (k >= anim.hitIndex && f.r > WHEEL.rRotor) say(`frame ${k} is off the rotor after the drop`);
  }
  if (maxStep.r >= MAX_STEP.r) say(`a frame jumps ${maxStep.r} m in r`);
  if (maxStep.theta >= MAX_STEP.theta) say(`a frame jumps ${maxStep.theta} rad in θ`);
  if (maxStep.y >= MAX_STEP.y) say(`a frame jumps ${maxStep.y} m in y`);
  if (maxStep.rotor >= MAX_STEP.rotor) say(`the rotor jumps ${maxStep.rotor} rad in a frame`);

  // The rotor: it meets the physics' speed at the drop, slows through the spin, and never speeds up after the release.
  if (Math.abs(Math.abs(rotorOmega(law, times.hit)) - anim.stats.rotorAtContact) > 1e-6) say('the rotor is at the wrong speed at the drop');
  if (!(spinDecel(law) > 0)) say(`the rotor does not slow through the spin (${spinDecel(law)})`);
  // From the frame after the release: an instant push changes the speed on the release frame itself.
  let prev = Infinity;
  for (let k = index.release + 1; k <= anim.restIndex + 30 * FPS; k++) {
    const w = law.sign * rotorOmega(law, k / FPS);
    if (w > prev + 1e-12) {
      say(`the rotor speeds up at frame ${k}`);
      break;
    }
    if (w <= 0) {
      say(`the rotor stops or reverses at frame ${k}`);
      break;
    }
    prev = w;
  }

  // The timeline.
  const order: Array<keyof typeof times> = ['push', 'release', 'noMoreBets', 'leaveTrack', 'hit', 'rest'];
  for (let i = 1; i < order.length; i++) {
    if (!(times[order[i]] > times[order[i - 1]] || (order[i] === 'release' && times.release >= times.push))) {
      say(`${order[i]} does not follow ${order[i - 1]}`);
    }
  }
  if (times.noMoreBets < times.release + 2 - 1e-9 || times.noMoreBets > times.leaveTrack - 1 + 1e-9) say('"no more bets" is outside its window');
  if (anim.stats.laps < 4) say(`only ${anim.stats.laps.toFixed(2)} laps on the track`);
  if (index.hit !== anim.hitIndex || index.rest !== anim.restIndex) say('index disagrees with hitIndex/restIndex');
  if (index.hit !== frameAt(times.hit) || index.rest !== frameAt(times.rest)) say('the hit or rest frame is not the first frame at or after it');
  if (index.release !== Math.round(times.release * FPS)) say('the release is not on a frame');
  if (anim.stats.forcedSettle) say('a backstop stopped the ball');

  // The events.
  let lastT = -Infinity;
  for (const e of anim.events) {
    if (e.t < lastT) say('events are out of order');
    lastT = e.t;
    if (e.frame < 0 || e.frame > anim.restIndex) say(`${e.kind} is off the frames`);
    if (e.frame !== Math.min(anim.restIndex, frameAt(e.t))) say(`${e.kind} at ${e.t} is on frame ${e.frame}`);
    if (!(e.level >= 0 && e.level <= 1) || !(e.force >= 0)) say(`${e.kind} has a bad force or level`);
  }
  const count = (kind: string) => anim.events.filter((e) => e.kind === kind).length;
  for (const kind of ['push', 'release', 'noMoreBets', 'leaveTrack', 'drop', 'rest']) {
    if (count(kind) !== 1) say(`${count(kind)} ${kind} events`);
  }
  if (count('pickup') !== (anim.pickedUp ? 1 : 0)) say('the pickup event disagrees with pickedUp');
  const drop = anim.events.find((e) => e.kind === 'drop');
  if (drop && drop.frame !== anim.hitIndex) say('the drop is not on the hit frame');

  let angle = 0;
  for (let k = Math.max(1, index.noMoreBets + 1); k <= index.leaveTrack; k++) angle += Math.abs(frames[k].theta - frames[k - 1].theta);
  const leave = frames[index.leaveTrack].theta;

  return {
    problems,
    maxStep,
    maxY,
    lapsAfterNoMoreBets: angle / TAU,
    leaveAngle: ((leave % TAU) + TAU) % TAU,
  };
}
