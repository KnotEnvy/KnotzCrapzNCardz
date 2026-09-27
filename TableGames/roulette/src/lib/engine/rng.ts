/**
 * Randomness.
 *
 * The pocket is decided here and nowhere else. This is the same xoshiro128**
 * that runs the craps dice, the blackjack shoe and the three-card-poker deck
 * across the hall, copied rather than shared: the games have no build in
 * common, and eighty honest lines beat a package boundary drawn between apps
 * that will never be deployed together.
 *
 * A spin takes exactly two draws from the session's generator, in this order:
 * the pocket, as `int(size)`, and then a 32-bit seed for the ball's physics,
 * as `int(2 ** 32)`. The ball bounces as many times as its own seeded
 * simulation says, and none of those bounces touch this stream — so the
 * session's sequence of pockets is the same however the ball got there, and
 * a browser whose `Math.sin` differs in the last bit cannot shift every
 * later result of a seeded replay.
 *
 * (The pocket's draw is rejection-sampled, so strictly it reads one raw word
 * and, less than once in a hundred million spins, a second. The count that is
 * fixed is two draws; `draws` counts raw words, and says so.)
 *
 * A session can run on a named seed, which makes every spin the machine
 * decides reproducible. That is how the test suite asserts a settlement
 * against a known sequence, and how a session worth studying can be spun
 * again.
 */

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform integer in [0, n). */
  int(n: number): number;
  /** How many raw words have been drawn. */
  readonly draws: number;
}

/** xoshiro128** — small, fast, and statistically solid for this purpose. */
export function createRng(seed: string): Rng {
  let draws = 0;

  // splitmix32 the string into four words of state.
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const mix = () => {
    h = (h + 0x9e3779b9) >>> 0;
    let z = h;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
    return (z ^ (z >>> 15)) >>> 0;
  };
  let s0 = mix();
  let s1 = mix();
  let s2 = mix();
  let s3 = mix();
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1;

  const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

  function word(): number {
    draws++;
    const result = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7) >>> 0, 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl(s3, 11);
    return result;
  }

  return {
    next: () => word() / 4294967296,
    int(n: number) {
      // Rejection sampling: discard the ragged tail so every value is equally
      // likely. Thirty-eight does not divide 2^32, and a wheel spun a few
      // million times by the measurement suite will find a modulo bias that a
      // hundred spins would not.
      const limit = Math.floor(4294967296 / n) * n;
      let w = word();
      while (w >= limit) w = word();
      return w % n;
    },
    get draws() {
      return draws;
    },
  };
}

/** A seed drawn from the platform CSPRNG, or the clock if one is unavailable. */
export function randomSeed(): string {
  const g = globalThis as { crypto?: Crypto };
  if (g.crypto?.getRandomValues) {
    const buf = new Uint32Array(4);
    g.crypto.getRandomValues(buf);
    return Array.from(buf, (n) => n.toString(36)).join('-');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
