'use client';

/**
 * Table sound, synthesised on the fly.
 *
 * Copied from the three-card-poker table, whose mixer is the blackjack
 * table's, and given the voices a wheel needs that a card table does not: the
 * ball rolling round the bowl, the clack off a diamond, the rattle through the
 * frets, the drop into a pocket, the dealer's "no more bets", and the dolly
 * going down on the number.
 *
 * Nothing here is loaded from a file. A chip is a bright tick over a short
 * resonant body; the ball on the track is noise through a filter that follows
 * the ball's speed; a diamond is a hard tick with a little chrome ring in it.
 * It keeps the bundle free of audio assets, and it lets every impact carry its
 * own force — the first diamond the ball meets is louder than the last fret it
 * skims, because the physics says so and the call passes it on.
 *
 * Four things are worth knowing before changing any of it.
 *
 * 1. Every `gain` below means roughly the peak amplitude that voice puts on
 *    the output. Noise through a narrow filter arrives far quieter than an
 *    oscillator on the same envelope, so {@link noiseTrim} divides that
 *    difference out and the numbers can be read as a mix.
 *
 * 2. Everything meets at one bus and the bus ends in a soft clip. Below
 *    {@link KNEE} the curve is exactly y = x, so the mix is untouched; above
 *    it the curve bends and provably cannot reach 1. It is insurance against
 *    a pile-up nobody enumerated — the ball dropping onto the frets while a
 *    straight-up is being paid and a chip goes down — and it is free on
 *    everything else.
 *
 * 3. Every sound takes a `delay` in seconds, because a spin is a short score
 *    rather than a single cue: the physics hands the store a list of impacts
 *    with their times, and the settlement's beats come from
 *    `lib/choreography.ts`. The store lays those out in time; nothing here
 *    fires on its own. The one voice that is not a moment is the roll, which
 *    takes the whole of the ball's speed curve up front and schedules it on
 *    the audio clock, so the sound cannot drift from the picture the way a
 *    voice nudged from a timer would. What is scheduled can be taken back:
 *    {@link cancelSounds} withdraws the whole queued score, and muting does
 *    the same.
 *
 * 4. Nothing is tonal except the stings that decide money and the dealer's
 *    call, and those are an interval rather than a tune. A roulette table is
 *    a ball on wood, chrome, clay and cloth. An arpeggio reads as a slot
 *    machine, which is the one thing this room is not.
 *
 * The levels were chosen by analogy, not measured. The chip, the sweep, the
 * win and big-win stings, the click and the deny are the card tables' own
 * numbers, unchanged; the ball's voices and the dealer's new ones were placed
 * against them by reasoning about what is louder than what at a real wheel,
 * and the physics' impact forces decide where each hit lands inside its range.
 * Nobody has listened to this mix on a range of speakers.
 *
 * Once it was written, every voice was rendered offline, once, and read back
 * (a temporary bench page, since removed; 48 kHz): loudest 50 ms RMS, then peak, in dBFS.
 * That render is a check that the plan came out as planned, not a mix:
 *
 *   the stings      sndBigWin  -26 / -13    sndWin  -28 / -12
 *   the dealer      sndSweep   -24 / -10    sndPay  -29 / -12
 *                   sndChip    -33 / -14    (4 chips: -28 / -9)
 *                   sndDolly   -34 / -22    (lifting: -40 / -28)
 *   the call        sndNoMoreBets           -32 / -26
 *   the ball        sndBallClack  force 1: -30 / -8    force 0.2: -39 / -21
 *                   sndBallDrop   force 1: -32 / -16
 *                   sndFretRattle force 1: -35 / -14   force 0.2: -47 / -26
 *                   sndFloorTap   force 1: -40 / -23
 *                   sndBallLaunch           -34 / -16
 *   the interface   sndDeny    -33 / -24    sndClick  -43 / -18
 *
 * The roll was rendered from a real spin: it enters at -34, about level with a
 * single chip, and is down to -53 by the time the ball leaves the track, so
 * everything that happens during it is heard over it — the call by about
 * twelve decibels, the diamond and the frets by more. (The first draft was
 * three decibels louder and entered over a chip, which is not what a sound
 * that lasts ten seconds should do.) The physics' forces in a typical spin
 * are about 0.45 for the diamond, 0.8 for the drop, 0.1 – 0.7 for the frets.
 * The loudest sample anywhere was a full-force diamond at 0.40, and eight of
 * the loudest voices fired on one frame peaked at 0.35: the knee at 0.62 was
 * never reached. If the balance ever needs work, measure it again the same
 * way rather than nudging numbers — none of it can be checked by eye.
 *
 * API, for the store:
 *
 *   initAudio()                        from inside a user gesture, once or often
 *   setAudioEnabled(on) / audioEnabled()   off also cancels what is scheduled
 *   cancelSounds()                     withdraw everything already scheduled
 *   sndBallRoll(envelope) → RollHandle the ball's run, from the release to rest
 *   sndBallLaunch(delay)               the dealer's flick
 *   sndBallClack(delay, force)         a diamond        (physics `diamond`)
 *   sndBallDrop(delay, force)          onto the rotor   (physics `drop`)
 *   sndFretRattle(delay, force)        one fret strike  (physics `fret`)
 *   sndFloorTap(delay, force)          a pocket floor   (physics `floor`)
 *   sndNoMoreBets(delay)               the call
 *   sndDolly(delay, lifting)           the marker down on the number, or off it
 *   sndChip(delay, stack, pan)              chips down on the layout
 *   sndPay(delay, chips, pan)               winnings cut and pushed to a player
 *   sndSweep(delay, pan)                    losers raked off
 *   sndWin(delay) / sndBigWin(delay)   the stings
 *   sndClick(delay) / sndDeny(delay)   the interface
 *
 * `force` is 0..1 everywhere: pass a physics event's `level`, which is its
 * impact speed already normalised for the mixer (over 1.5 m/s for a diamond
 * or the drop, 1.0 for a fret, 0.8 for a floor tap). The voices clamp
 * whatever arrives.
 */

/* ------------------------------------------------------------------ *
 * The bus
 * ------------------------------------------------------------------ */

let ctx: AudioContext | null = null;
let bus: GainNode | null = null;
/**
 * Where every voice connects, in front of the bus. It is replaced, not
 * reused, by {@link cancelSounds}: the old one fades to nothing with
 * everything already scheduled on it, and sounds asked for afterwards go to
 * the new one.
 */
let lane: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let enabled = true;

/** The whole table's level, in one place. Held at unity so `gain` means what it says. */
const MASTER = 1;

/** Where the soft clip starts bending. Its hard limit is KNEE + (1-KNEE)·tanh(1). */
const KNEE = 0.62;

/**
 * Noise through a bandpass loses most of its energy to the filter. Measured
 * across the filters used here, what comes out is about a fifth of what an
 * oscillator on the same envelope would give, so noise voices are scaled up by
 * the reciprocal and their `gain` numbers become comparable to the tonal ones.
 */
const noiseTrim = 5.0;

function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 1024;
  // Explicitly over an ArrayBuffer: `curve` is typed as Float32Array<ArrayBuffer>
  // in lib.dom, and a plain Float32Array is now Float32Array<ArrayBufferLike>,
  // which a SharedArrayBuffer would also satisfy and a WaveShaper would not.
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= KNEE ? a : KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/**
 * Bring the audio graph up.
 *
 * Must be called from inside a user gesture: every browser starts an
 * AudioContext suspended and will not resume it otherwise. The store calls
 * this on the first click anywhere in the app.
 */
export function initAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  type WithWebkit = typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? (globalThis as WithWebkit).webkitAudioContext;
  if (!Ctor) return;

  ctx = new Ctor();
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.oversample = '2x';
  bus = ctx.createGain();
  bus.gain.value = MASTER;
  bus.connect(clip);
  clip.connect(ctx.destination);
  lane = ctx.createGain();
  lane.connect(bus);

  // Two seconds of white noise, reused by every noise voice. Generating it
  // once costs nothing and generating it per sound costs a frame.
  const len = Math.floor(ctx.sampleRate * 2);
  noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
}

/**
 * Take back everything already scheduled: every roll and every voice waiting
 * on the audio clock, faded out over a few milliseconds rather than cut.
 * Sounds asked for after the call play normally.
 *
 * A card table never needed this, because nothing it schedules is more than a
 * second away. A spin is laid out up to ten seconds ahead — the roll, the
 * diamond, a dozen frets and floor taps — so anything that makes that score
 * wrong has to be able to withdraw it: a new session, a spin abandoned by a
 * reload, the mute button. Otherwise the ball goes on clacking over a table
 * that has already been reset.
 */
export function cancelSounds(): void {
  for (const roll of [...rolling]) roll.stop();
  if (!ctx || !bus || !lane) return;
  const old = lane;
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
  lane = ctx.createGain();
  lane.connect(bus);
  // The old lane is not disconnected: nothing will play into it again, and it
  // is collected once the last source scheduled on it has ended.
}

/**
 * Muting takes back whatever is already scheduled as well as refusing new
 * sounds. The roll lasts the whole spin and its impacts are queued seconds
 * ahead, and a mute button that leaves them playing is not a mute.
 */
export function setAudioEnabled(on: boolean): void {
  enabled = on;
  if (on) initAudio();
  else cancelSounds();
}

export function audioEnabled(): boolean {
  return enabled;
}

/** Keep the original bus (and its mute behaviour) on browsers without stereo panning. */
export function spatialOutput(out: AudioNode, pan: number): AudioNode {
  if (!pan || !Number.isFinite(pan) || typeof out.context.createStereoPanner !== 'function') return out;
  const stereo = out.context.createStereoPanner();
  stereo.pan.value = Math.min(1, Math.max(-1, pan));
  stereo.connect(out);
  return stereo;
}

function ready(pan = 0): { ctx: AudioContext; out: AudioNode } | null {
  if (!enabled || !ctx || !lane) return null;
  if (ctx.state === 'suspended') void ctx.resume();
  return { ctx, out: spatialOutput(lane, pan) };
}

/* ------------------------------------------------------------------ *
 * Voices
 * ------------------------------------------------------------------ */

interface NoiseOpts {
  delay?: number;
  pan?: number;
  gain?: number;
  /** Filter frequency, in Hz: the centre of a bandpass, the corner otherwise. */
  freq?: number;
  /** Sweep the filter to this frequency over the life of the sound, if given. */
  to?: number;
  q?: number;
  attack?: number;
  decay?: number;
  type?: BiquadFilterType;
}

function noise({
  delay = 0,
  pan = 0,
  gain = 0.2,
  freq = 2000,
  to,
  q = 1,
  attack = 0.002,
  decay = 0.08,
  type = 'bandpass',
}: NoiseOpts): void {
  const a = ready(pan);
  if (!a || !noiseBuffer) return;
  const t = a.ctx.currentTime + Math.max(0, delay);

  const src = a.ctx.createBufferSource();
  src.buffer = noiseBuffer;
  // A random offset into the buffer, so ten impacts in a row are ten different
  // sounds rather than the same one ten times.
  src.loop = true;
  const filter = a.ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t);
  if (to !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + attack + decay);
  filter.Q.value = q;
  const g = a.ctx.createGain();

  const peak = gain * noiseTrim;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);

  src.connect(filter);
  filter.connect(g);
  g.connect(a.out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + attack + decay + 0.02);
}

interface ToneOpts {
  delay?: number;
  pan?: number;
  gain?: number;
  freq: number;
  /** Slide to this frequency over the life of the note, if given. */
  to?: number;
  attack?: number;
  decay?: number;
  type?: OscillatorType;
}

function tone({
  delay = 0,
  pan = 0,
  gain = 0.15,
  freq,
  to,
  attack = 0.004,
  decay = 0.18,
  type = 'sine',
}: ToneOpts): void {
  const a = ready(pan);
  if (!a) return;
  const t = a.ctx.currentTime + Math.max(0, delay);

  const osc = a.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + decay);

  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);

  osc.connect(g);
  g.connect(a.out);
  osc.start(t);
  osc.stop(t + attack + decay + 0.02);
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * Per-impact detune. Without it a run of fret strikes reads as a machine gun,
 * which the craps table found out on its dice.
 */
const jitter = (spread = 0.1) => 1 - spread + Math.random() * spread * 2;

/* ------------------------------------------------------------------ *
 * The ball
 * ------------------------------------------------------------------ */

/** One moment of the ball's run: `t` seconds from now, at `speed` 0..1. */
export interface RollSample {
  t: number;
  /** 1 is the ball at the release, the fastest it goes; 0 is a ball at rest. */
  speed: number;
}

/** A rolling ball that can be stopped early: a reset, a mute, a skipped spin. */
export interface RollHandle {
  /**
   * Fade the roll out, `delay` seconds from now (default now). A stop only
   * ever moves earlier: a second call for a later moment, or any call after
   * the roll has ended, does nothing.
   */
  stop(delay?: number): void;
}

const SILENT: RollHandle = { stop: () => {} };

/** Every roll not yet ended, so {@link cancelSounds} — and so muting — can reach them. */
const rolling = new Set<RollHandle>();

/**
 * The roll's loudness at full speed (a 5 m/s ball, faster than any release).
 * Rendered, a real spin enters at about -34 dBFS RMS and fades from there: see
 * the level table in the header.
 */
const ROLL_LEVEL = 0.035;
const WHEEL_PAN = -0.45;
/** How long the roll takes to come up at the release and to go at the end. */
const ROLL_FADE_IN = 0.06;
const ROLL_FADE_OUT = 0.12;
/** Automation points closer together than this are skipped: the ear cannot tell, and the audio thread need not work. */
const ROLL_STEP = 1 / 40;

/**
 * The speed curve as the roll schedules it: sorted, finite, clamped, and
 * starting no earlier than now. A curve that began in the past (a spin picked
 * up part-way) is cut at zero, with the speed there interpolated, so the ball
 * comes in at the speed it is actually going.
 */
function rollCurve(envelope: readonly RollSample[]): RollSample[] {
  const clean = envelope
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.speed))
    .map((s) => ({ t: s.t, speed: clamp01(s.speed) }))
    .sort((a, b) => a.t - b.t);
  const firstAhead = clean.findIndex((s) => s.t >= 0);
  if (firstAhead === -1) return [];
  const out: RollSample[] = [];
  if (firstAhead > 0 && clean[firstAhead].t > 0) {
    const [p, n] = [clean[firstAhead - 1], clean[firstAhead]];
    const k = -p.t / (n.t - p.t);
    out.push({ t: 0, speed: p.speed + (n.speed - p.speed) * k });
  }
  for (let i = firstAhead; i < clean.length; i++) {
    const s = clean[i];
    const last = out[out.length - 1];
    const isEnd = i === clean.length - 1;
    if (!last || s.t - last.t >= ROLL_STEP) out.push(s);
    else if (isEnd) out[out.length - 1] = { t: Math.max(last.t, s.t), speed: s.speed };
  }
  return out;
}

/**
 * The ball running round the bowl, from the release until it stops.
 *
 * One continuous voice rather than a string of short ones, scheduled whole on
 * the audio clock. The ball's speed moves three things together, because that
 * is what a ball on wood does as it slows: the level falls (steeper than the
 * speed, so the last slow laps are nearly silent under the clacks), the body
 * of the sound darkens from a hiss toward a rumble, and a slow swell at about
 * the lap rate — the ball coming round toward the listener and away again —
 * stretches out as the laps lengthen. Two layers of the same noise: a band
 * that carries the pitch, and a low rumble under it for the weight of the
 * wood.
 *
 * `envelope` is the ball's speed sampled over the spin — `t` in seconds from
 * now, `speed` 0..1 — as dense as the caller likes; the roll thins it to 40
 * points a second. It fades in over the first 60 ms and out over 120 ms
 * after the last sample, so the curve does not need to start or end at zero.
 * The store builds it from the physics' frames and hands it over when the
 * ball is released; under reduced motion or at FAST the ball does not fly,
 * so there is no roll to start.
 */
export function sndBallRoll(envelope: readonly RollSample[]): RollHandle {
  const a = ready(WHEEL_PAN);
  if (!a || !noiseBuffer) return SILENT;
  const curve = rollCurve(envelope);
  if (curve.length === 0) return SILENT;

  const c = a.ctx;
  const now = c.currentTime;
  const t0 = now + curve[0].t;
  const tEnd = now + curve[curve.length - 1].t + ROLL_FADE_OUT;

  const level = (s: number) => ROLL_LEVEL * noiseTrim * Math.pow(s, 1.6);
  const bandFreq = (s: number) => 240 + 1250 * s;
  const rumbleFreq = (s: number) => 110 + 190 * s;
  const lapRate = (s: number) => 0.45 + 1.45 * s;

  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;

  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.9;
  const rumble = c.createBiquadFilter();
  rumble.type = 'lowpass';
  rumble.Q.value = 0.7;
  const rumbleLevel = c.createGain();
  rumbleLevel.gain.value = 0.55;

  // The envelope, then the swell: two gains in series, so the swell scales
  // with the level and can never push a quiet ball loud or flip its sign.
  const env = c.createGain();
  const swell = c.createGain();
  swell.gain.value = 1;
  const lfo = c.createOscillator();
  lfo.type = 'sine';
  const depth = c.createGain();
  depth.gain.value = 0.22;

  src.connect(band).connect(env);
  src.connect(rumble).connect(rumbleLevel).connect(env);
  env.connect(swell).connect(a.out);
  lfo.connect(depth).connect(swell.gain);

  // Anchor every automated value at the release, then ramp through the curve.
  const s0 = curve[0].speed;
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(level(s0), t0 + ROLL_FADE_IN);
  band.frequency.setValueAtTime(bandFreq(s0), t0);
  rumble.frequency.setValueAtTime(rumbleFreq(s0), t0);
  lfo.frequency.setValueAtTime(lapRate(s0), t0);
  for (const s of curve) {
    const at = now + s.t;
    if (at <= t0 + ROLL_FADE_IN) continue;
    env.gain.linearRampToValueAtTime(level(s.speed), at);
    band.frequency.linearRampToValueAtTime(bandFreq(s.speed), at);
    rumble.frequency.linearRampToValueAtTime(rumbleFreq(s.speed), at);
    lfo.frequency.linearRampToValueAtTime(lapRate(s.speed), at);
  }
  env.gain.linearRampToValueAtTime(0, tEnd);

  src.start(t0, Math.random() * 1.5);
  lfo.start(t0);
  src.stop(tEnd + 0.03);
  lfo.stop(tEnd + 0.03);

  /*
   * The earliest stop asked for so far. A stop only ever moves earlier: the
   * store may schedule one for the moment the ball rests, and a mute that
   * lands before then still has to cut the roll now. So the handle stays in
   * `rolling` until the sound has actually ended, not until somebody has
   * asked it to.
   */
  let stopAt = tEnd;
  const handle: RollHandle = {
    stop(delay = 0) {
      const at = c.currentTime + Math.max(0, Number.isFinite(delay) ? delay : 0);
      if (at >= stopAt) return;
      stopAt = at;
      if (at <= t0) {
        // Not sounding yet, so it never will: every automation point goes, the
        // level is pinned at zero from here, and the source is told to stop
        // before it starts. Holding the gain, as below, was tried here first:
        // with nothing scheduled before the hold, Chrome held a gain node's
        // default of 1, and the render showed a blip of noise at the release.
        env.gain.cancelScheduledValues(0);
        env.gain.setValueAtTime(0, at);
        try {
          src.stop(at);
          lfo.stop(at);
        } catch {
          // An engine that refuses a second stop(). The level is already zero.
        }
        return;
      }
      // Hold the level wherever the ramp has got to, then let it go. Where the
      // browser cannot hold mid-ramp, cancelling drops back to the last point
      // passed — a step of at most one 25 ms sample, under the fade.
      const g = env.gain;
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(at);
      else g.cancelScheduledValues(at);
      g.setTargetAtTime(0, at, 0.025);
      try {
        // A second stop() replaces the first's time; that is the spec, and
        // what lets a mute pull a scheduled stop forward.
        src.stop(at + 0.2);
        lfo.stop(at + 0.2);
      } catch {
        // An older engine that refuses a second stop(). The gain is already
        // on its way to silence, so the sound stops either way.
      }
    },
  };
  rolling.add(handle);
  src.onended = () => {
    rolling.delete(handle);
    src.disconnect();
    lfo.disconnect();
    swell.disconnect();
  };
  return handle;
}

/**
 * The dealer's flick: the ball leaving the fingers and catching the back wall
 * of the track. The roll takes over from here.
 */
export function sndBallLaunch(delay = 0): void {
  noise({ pan: WHEEL_PAN, delay, gain: 0.05, freq: 1600, to: 3400, q: 0.8, attack: 0.012, decay: 0.1 });
  sndBallClack(delay + 0.06, 0.25);
}

/**
 * The ball striking a diamond.
 *
 * The hardest thing the ball meets and the loudest sound it makes: a sharp
 * tick where resin hits chrome, two inharmonic partials for the metal ringing
 * briefly, and a knock of the bowl's wood under it. `force` moves brightness,
 * length and level together, so a glancing touch is a tick and a square hit
 * is a clack.
 */
export function sndBallClack(delay = 0, force = 0.6): void {
  const f = clamp01(force);
  const j = jitter();
  noise({ pan: WHEEL_PAN, delay, gain: 0.05 + f * 0.1, freq: (4200 + f * 1800) * j, q: 1.3, attack: 0.0006, decay: 0.01 + f * 0.01 });
  noise({ pan: WHEEL_PAN, delay, gain: 0.03 + f * 0.05, freq: 850 * j, q: 2, attack: 0.001, decay: 0.035 + f * 0.015 });
  tone({ pan: WHEEL_PAN, delay, gain: 0.012 + f * 0.022, freq: 2870 * j, attack: 0.0008, decay: 0.05 + f * 0.04 });
  tone({ pan: WHEEL_PAN, delay, gain: 0.008 + f * 0.014, freq: 4310 * j, attack: 0.0008, decay: 0.035 + f * 0.03 });
}

/**
 * The ball coming off the apron onto the rotor: a knock on the number ring
 * and a short skid as it meets wood moving the other way.
 */
export function sndBallDrop(delay = 0, force = 0.6): void {
  const f = clamp01(force);
  const j = jitter(0.06);
  noise({ pan: WHEEL_PAN, delay, gain: 0.04 + f * 0.06, freq: 1500 * j, q: 1.6, attack: 0.001, decay: 0.03 });
  noise({ pan: WHEEL_PAN, delay, gain: 0.03 + f * 0.04, freq: 520 * j, q: 0.8, attack: 0.002, decay: 0.06, type: 'lowpass' });
  noise({ pan: WHEEL_PAN, delay: delay + 0.012, gain: 0.02 + f * 0.02, freq: 2800, to: 900, q: 0.9, attack: 0.01, decay: 0.1 });
}

/**
 * One fret strike. The rattle is the run of these the physics reports as the
 * ball skips from pocket to pocket, each quieter than the last because each
 * hit is softer — the voice does not decay the run itself.
 *
 * Lighter and higher than a diamond: a thin brass separator rather than a
 * chrome block, with the rotor's wood under it.
 */
export function sndFretRattle(delay = 0, force = 0.5): void {
  const f = clamp01(force);
  const j = jitter();
  noise({ pan: WHEEL_PAN, delay, gain: 0.03 + f * 0.07, freq: 3800 * j, q: 2.2, attack: 0.0006, decay: 0.008 + f * 0.008 });
  noise({ pan: WHEEL_PAN, delay, gain: 0.015 + f * 0.035, freq: 1350 * j, q: 2.6, attack: 0.001, decay: 0.025 });
  tone({ pan: WHEEL_PAN, delay, gain: 0.006 + f * 0.012, freq: 5150 * j, attack: 0.0006, decay: 0.025 });
}

/**
 * The ball landing in a pocket, or bouncing on its floor. The dullest of the
 * ball's sounds: no metal in it, only a small knock in a wooden cup.
 */
export function sndFloorTap(delay = 0, force = 0.5): void {
  const f = clamp01(force);
  const j = jitter(0.08);
  noise({ pan: WHEEL_PAN, delay, gain: 0.02 + f * 0.05, freq: 1100 * j, q: 1.6, attack: 0.001, decay: 0.02 + f * 0.02 });
  noise({ pan: WHEEL_PAN, delay, gain: 0.015 + f * 0.035, freq: 380 * j, q: 0.8, attack: 0.002, decay: 0.04, type: 'lowpass' });
}

/* ------------------------------------------------------------------ *
 * The dealer
 * ------------------------------------------------------------------ */

/**
 * "No more bets." A soft two-note chime, falling a major third — the shape
 * of a call rather than of a result, so it cannot be mistaken for a win. The
 * one tonal sound here that decides nothing about money: it is the dealer's
 * voice, and on a real table it is the one thing everybody hears.
 */
export function sndNoMoreBets(delay = 0): void {
  tone({ delay, gain: 0.05, freq: 659.25, attack: 0.008, decay: 0.42, type: 'sine' });
  tone({ delay, gain: 0.008, freq: 1318.5, attack: 0.006, decay: 0.16, type: 'sine' });
  tone({ delay: delay + 0.2, gain: 0.045, freq: 523.25, attack: 0.008, decay: 0.6, type: 'sine' });
  tone({ delay: delay + 0.2, gain: 0.007, freq: 1046.5, attack: 0.006, decay: 0.2, type: 'sine' });
}

/**
 * The dolly: a crystal marker set down on the winning number.
 *
 * A glassy clink — three inharmonic partials with short, uneven tails — over
 * the soft knock of its base meeting cloth or chips. Lifting it at the clear
 * is the glass alone, quieter and a touch higher, because nothing lands.
 */
export function sndDolly(delay = 0, lifting = false): void {
  const k = lifting ? 0.55 : 1;
  const up = lifting ? 1.06 : 1;
  tone({ delay, gain: 0.034 * k, freq: 2489 * up, attack: 0.0015, decay: 0.28 });
  tone({ delay, gain: 0.02 * k, freq: 3951 * up, attack: 0.0015, decay: 0.18 });
  tone({ delay, gain: 0.012 * k, freq: 6177 * up, attack: 0.0015, decay: 0.11 });
  noise({ delay, gain: 0.03 * k, freq: 5200 * up, q: 3, attack: 0.0006, decay: 0.012 });
  if (!lifting) noise({ delay, gain: 0.05, freq: 320, q: 0.7, attack: 0.002, decay: 0.05, type: 'lowpass' });
}

/** A clay chip landing on felt. `stack` is how many land, 1..4. */
export function sndChip(delay = 0, stack = 1, pan = 0): void {
  const n = Math.min(4, Math.max(1, Math.round(stack)));
  for (let i = 0; i < n; i++) {
    const d = delay + i * 0.022 + Math.random() * 0.008;
    // A chip's click and resonant body shift together, independently of its neighbours.
    const pitch = jitter(0.018);
    noise({ delay: d, pan, gain: 0.11, freq: (5200 + Math.random() * 1400) * pitch, q: 2.2, attack: 0.0008, decay: 0.03 });
    tone({ delay: d, pan, gain: 0.05, freq: (620 + Math.random() * 90) * pitch, to: 380 * pitch, attack: 0.001, decay: 0.05, type: 'triangle' });
  }
}

/**
 * Winnings cut from the dealer's stack and pushed across to a player: the
 * slide, then the chips arriving. The card tables' push, with the stack's
 * height left to the caller.
 */
export function sndPay(delay = 0, chips = 3, pan = 0): void {
  noise({ delay, pan, gain: 0.07, freq: 900, q: 0.6, attack: 0.02, decay: 0.22, type: 'lowpass' });
  sndChip(delay + 0.12, chips, pan);
}

/** The dealer's hand sweeping lost chips off the layout. */
export function sndSweep(delay = 0, pan = 0): void {
  const a = ready(pan);
  if (!a || !noiseBuffer) return;
  const t = a.ctx.currentTime + Math.max(0, delay);
  const src = a.ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = a.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3200, t);
  filter.frequency.exponentialRampToValueAtTime(320, t + 0.32);
  filter.Q.value = 0.8;
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.09 * noiseTrim, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
  src.connect(filter);
  filter.connect(g);
  g.connect(a.out);
  src.start(t, Math.random());
  src.stop(t + 0.38);
}

/* --- the two stings that decide money --- */

/**
 * A win. A rising major third, which is the smallest interval that reads as
 * good news without sounding like a jingle.
 */
export function sndWin(delay = 0): void {
  tone({ delay, gain: 0.1, freq: 523.25, attack: 0.006, decay: 0.16, type: 'triangle' });
  tone({ delay: delay + 0.075, gain: 0.09, freq: 659.25, attack: 0.006, decay: 0.24, type: 'triangle' });
  sndPay(delay + 0.05);
}

/**
 * A big win — a straight-up hit, or a spin worth the table's loud burst. The
 * win's shape, a third higher and with a third note, because 35 to 1 is the
 * part of this game that pays more than anything else on the layout. The card
 * tables' bonus sting, with a taller stack pushed across under it.
 */
export function sndBigWin(delay = 0): void {
  tone({ delay, gain: 0.11, freq: 659.25, attack: 0.005, decay: 0.14, type: 'triangle' });
  tone({ delay: delay + 0.07, gain: 0.1, freq: 830.61, attack: 0.005, decay: 0.16, type: 'triangle' });
  tone({ delay: delay + 0.15, gain: 0.11, freq: 987.77, attack: 0.005, decay: 0.42, type: 'triangle' });
  sndPay(delay + 0.16, 4);
}

/* --- interface --- */

export function sndClick(delay = 0): void {
  noise({ delay, gain: 0.05, freq: 4200, q: 3, attack: 0.0006, decay: 0.018 });
}

/** A refused action. Short, low, and unmistakably a no. */
export function sndDeny(delay = 0): void {
  tone({ delay, gain: 0.07, freq: 180, attack: 0.003, decay: 0.09, type: 'square' });
}
