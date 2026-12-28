'use client';

/**
 * The last screen there is.
 *
 * Reached only when the root layout has failed, which takes the stylesheet, the
 * fonts and possibly the store with it. So this imports nothing from the game
 * and carries its own styling inline. It still tries to settle whatever was in
 * play, but through a dynamic import that is allowed to fail: a crash in the
 * store's own module must not be able to take this down too.
 */

import * as React from 'react';

const button: React.CSSProperties = {
  font: 'inherit',
  fontWeight: 700,
  padding: '0.7rem 1.1rem',
  borderRadius: 6,
  cursor: 'pointer',
};

async function settle(): Promise<void> {
  try {
    const { useSlots } = await import('@/lib/store/useSlots');
    useSlots.getState().recoverFromError();
  } catch {
    // Nothing left to settle with. The saved credit is untouched either way.
  }
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  React.useEffect(() => {
    console.error('Cabinet failed at the root.', error);
    void settle();
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          background: 'radial-gradient(120% 80% at 50% 0%, #2a0c0c 0%, #0a0c12 55%, #05060a 100%)',
          color: '#e8ecf4',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <title>Dragon&rsquo;s Shrine</title>
        <main
          role="alert"
          style={{
            boxSizing: 'border-box',
            width: 'min(26rem, calc(100vw - 1.5rem))',
            padding: '1.5rem',
            textAlign: 'center',
            border: '2px solid #96701a',
            borderRadius: 12,
            background: 'rgba(5, 6, 10, 0.85)',
            boxShadow: '0 0 0 1px #000 inset, 0 30px 80px -20px #000',
          }}
        >
          <h1 style={{ margin: 0, fontFamily: 'Georgia, serif', fontSize: '1.3rem', color: '#ffe08a' }}>
            The cabinet has stopped
          </h1>
          <p style={{ fontSize: '0.85rem', lineHeight: 1.6 }}>
            Anything that was in play has been settled to your credit, and your credit is saved.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => void settle().then(reset)}
              style={{
                ...button,
                border: '1px solid #ffe08a',
                background: 'linear-gradient(#ffe08a, #c19426)',
                color: '#05060a',
              }}
            >
              Settle &amp; Return to Reels
            </button>
            <button
              type="button"
              onClick={() => void settle().then(() => window.location.reload())}
              style={{
                ...button,
                border: '1px solid #6d5010',
                background: '#161a25',
                color: '#e8ecf4',
              }}
            >
              Reload Cabinet
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
