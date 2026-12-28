import type { Impact, RollAnimation } from './simulate';

const SETTLE_HOLD_MS = 260;

/**
 * Owned by the stage for the whole throw. Switching from WebGL to SVG keeps
 * the same clock, consumed contacts and settlement even in the final hold.
 * Both renderers supply performance.now() when they are ready to draw.
 */
export function createPlayback(
  animation: RollAnimation,
  onImpact: (impact: Impact) => void,
  onSettled: () => void,
) {
  const { frames, restIndex, impacts } = animation;
  let start: number | undefined;
  let restAt: number | undefined;
  let nextImpact = 0;

  function sample(now: number) {
    start ??= now;
    const index = Math.min(Math.floor((now - start) * 60 / 1000), restIndex);
    while (nextImpact < impacts.length && impacts[nextImpact].frame <= index) {
      const impact = impacts[nextImpact++];
      // Don't play a backlog of impacts when returning from a suspended tab.
      if (index - impact.frame <= 6) onImpact(impact);
    }
    if (index === restIndex) {
      restAt ??= now;
      if (now - restAt >= SETTLE_HOLD_MS) {
        restAt = Infinity;
        onSettled();
      }
    }
    return frames[index];
  }

  return { sample, rest: frames[restIndex] };
}

export type Playback = ReturnType<typeof createPlayback>;
