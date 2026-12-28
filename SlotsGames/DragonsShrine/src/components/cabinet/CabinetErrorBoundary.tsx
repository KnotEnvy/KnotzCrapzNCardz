'use client';

/**
 * The boundary around the parts that can fail with money in them.
 *
 * It wraps the reel window and the feature screens separately, so a throw in
 * either leaves the rest of the cabinet standing. What it does about the throw
 * is settle: the store's timelines do not know a screen has gone, and left
 * alone they would carry on respinning -- and autoplay would carry on staking --
 * behind a panel. So the machine is brought to rest and everything in play is
 * banked in the same commit that puts the panel up, before the player is asked
 * anything. A reload from that panel then has nothing left to lose.
 */

import * as React from 'react';
import { RecoveryPanel } from './RecoveryPanel';
import { useSlots } from '@/lib/store/useSlots';

interface Props {
  children: React.ReactNode;
  /** Laid out in place of the children, so the cabinet keeps its shape. */
  className?: string;
}

export class CabinetErrorBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    useSlots.getState().recoverFromError();
    console.error('Cabinet screen failed; the machine was settled.', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={this.props.className}>
        <RecoveryPanel onReturn={() => this.setState({ failed: false })} />
      </div>
    );
  }
}
