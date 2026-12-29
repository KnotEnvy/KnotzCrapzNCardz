'use client';

/**
 * This game's connection to the casino floor, as a component that draws
 * nothing.
 *
 * Mounted in the root layout so the link is active before the page renders
 * anything. Outside the casino `linkToFloor` returns a no-op.
 */

import * as React from 'react';
import { linkToFloor } from '@/lib/casino/link';
import { onCasinoFloor } from '@/lib/casino/mode';

export function FloorLink(): null {
  React.useEffect(() => {
    const onFloor = onCasinoFloor();
    if (onFloor) document.documentElement.classList.add('in-casino-frame');
    const dispose = linkToFloor();
    return () => {
      dispose();
      if (onFloor) document.documentElement.classList.remove('in-casino-frame');
    };
  }, []);
  return null;
}
