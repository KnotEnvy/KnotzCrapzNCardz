'use client';

/**
 * The wheel stage, loaded on demand.
 *
 * three.js, react-three-fiber and drei are most of a megabyte, and none of it
 * can run on the server. Loading the stage through `next/dynamic` with SSR
 * off keeps all of that out of the page's first chunk and out of the static
 * export's prerender: the table paints (the felt's printed well stands in for
 * the wheel) and the wheel arrives when its chunk does. Import this, not
 * `WheelStage`, from the table.
 */

import dynamic from 'next/dynamic';
import * as React from 'react';

export type { WheelStageProps } from './WheelStage';

/*
 * Memoised: the table around it re-renders on every hover and every chip,
 * and none of that concerns the wheel. Its props are the store's own objects
 * and strings, so an unchanged wheel compares equal and three.js is left alone.
 */
export const LazyWheelStage = React.memo(
  dynamic(() => import('./WheelStage').then((m) => m.WheelStage), {
    ssr: false,
    loading: () => null,
  }),
);
