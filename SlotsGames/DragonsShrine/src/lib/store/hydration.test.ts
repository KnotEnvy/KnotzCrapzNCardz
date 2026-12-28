/**
 * The first client render has to match the prerendered HTML.
 *
 * React hydrates against the store's *initial* state, and that HTML was built
 * where there is no OS motion setting to read. So the setting must reach the
 * live state and stay out of the initial one.
 */

import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('applies the OS motion setting without putting it in the hydration snapshot', async () => {
  const query = { matches: true, addEventListener: () => {} };
  vi.stubGlobal('window', { matchMedia: () => query, addEventListener: () => {} });
  vi.resetModules();
  const { useSlots } = await import('./useSlots');

  expect(useSlots.getInitialState().prefs.reducedMotion).toBe(false);
  expect(useSlots.getState().prefs.reducedMotion).toBe(true);
});
