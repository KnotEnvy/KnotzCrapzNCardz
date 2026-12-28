'use client';

/**
 * The page itself has failed.
 *
 * Anything the cabinet's own boundaries do not wrap -- the deck, the meters, a
 * dialog -- lands here. The store is a module and outlives the page, so the
 * same settlement applies: bank what was in play first, then explain.
 */

import * as React from 'react';
import { RecoveryPanel } from '@/components/cabinet/RecoveryPanel';
import { useSlots } from '@/lib/store/useSlots';

export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  /* `reset` rather than `retry`: this is a static export, so there is nothing to
     fetch again, and a player whose network has gone can still get back in. */
  reset: () => void;
}): React.JSX.Element {
  React.useEffect(() => {
    useSlots.getState().recoverFromError();
    console.error('Cabinet page failed; the machine was settled.', error);
  }, [error]);

  return <RecoveryPanel onReturn={reset} />;
}
