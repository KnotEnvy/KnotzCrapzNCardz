'use client';

/**
 * The membership desk.
 *
 * On a server-backed floor, a player arrives as a guest and can claim their
 * bankroll with a handle and password or sign into another account.
 *
 * In static free-play mode (`NEXT_PUBLIC_STATIC_FLOOR=1`), there is no server
 * and no password: the dialog becomes a clean local profile where the player
 * can rename their handle or reset their free-play bankroll back to $5,000.
 */

import * as React from 'react';
import { Button, Dialog, Tag } from '@/components/ui/primitives';
import { money } from '@/lib/money';
import { useFloor } from '@/lib/floor';
import { FloorError, STATIC_FLOOR } from '@/lib/api';

type Mode = 'overview' | 'claim' | 'signin';

export function AccountDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  // Keyed on `open`, so every opening is a fresh mount with fresh fields.
  return STATIC_FLOOR ? (
    <LocalDesk key={open ? 'open' : 'shut'} open={open} onClose={onClose} />
  ) : (
    <Desk key={open ? 'open' : 'shut'} open={open} onClose={onClose} />
  );
}

function LocalDesk({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const player = useFloor((s) => s.player);
  const wallet = useFloor((s) => s.wallet);
  const total = useFloor((s) => s.total);
  const openTables = useFloor((s) => s.openTables);
  const renameLocal = useFloor((s) => s.renameLocal);
  const resetLocal = useFloor((s) => s.resetLocal);

  const [handle, setHandle] = React.useState(player?.handle ?? '');
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);

  const trimmed = handle.trim();
  const handleValid = /^[A-Za-z0-9_-]{3,20}$/.test(trimmed);
  const unchanged = trimmed === (player?.handle ?? '');

  const saveHandle = async () => {
    setBusy(true);
    setProblem(null);
    setSaved(false);
    try {
      await renameLocal(trimmed);
      setSaved(true);
    } catch (error) {
      setProblem(error instanceof FloorError ? error.message : 'Could not update handle.');
    } finally {
      setBusy(false);
    }
  };

  const doReset = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await resetLocal();
      setConfirmReset(false);
      onClose();
    } catch {
      setProblem('Could not reset the local bankroll.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Local profile">
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <span className="display grid h-12 w-12 place-items-center rounded-xl bg-neon-cyan/15 text-sm text-neon-cyan ring-1 ring-neon-cyan/35">
            {(player?.handle ?? '??').slice(0, 2).toUpperCase()}
          </span>
          <div>
            <p className="display text-sm text-void-100">{player?.handle ?? '—'}</p>
            <Tag className="mt-1" tone="gold">
              free play · local
            </Tag>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Stat label="Worth" value={money(total)} lit />
          <Stat label="Spendable" value={money(wallet?.balance ?? 0)} />
          <Stat label="On tables" value={money(wallet?.chips ?? 0)} />
          <Stat label="Open tables" value={String(openTables.length)} />
          <Stat label="Lifetime action" value={money(wallet?.lifetimeWagered ?? 0)} />
          <Stat label="Lifetime paid out" value={money(wallet?.lifetimeWon ?? 0)} />
        </dl>

        <p className="rounded-lg bg-white/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-void-300 ring-1 ring-white/8">
          Stored locally on this device. Free play only — no account, no password, no real money,
          and clearing site data resets your bankroll.
        </p>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!handleValid || unchanged || busy) return;
            void saveHandle();
          }}
        >
          <Field
            label="Display handle"
            value={handle}
            onChange={(value) => {
              setHandle(value);
              setSaved(false);
              setProblem(null);
            }}
            autoComplete="nickname"
            hint="Letters, digits, underscore and hyphen. Three to twenty."
          />

          {problem && (
            <p className="rounded-lg bg-neon-red/10 px-3 py-2 text-xs text-neon-red ring-1 ring-neon-red/30">
              {problem}
            </p>
          )}

          {saved && (
            <p className="rounded-lg bg-neon-lime/10 px-3 py-2 text-xs text-neon-lime ring-1 ring-neon-lime/30">
              Handle updated.
            </p>
          )}

          <Button
            tone="primary"
            size="md"
            type="submit"
            className="w-full"
            disabled={busy || !handleValid || unchanged}
          >
            Save handle
          </Button>
        </form>

        <div className="border-t border-white/8 pt-4">
          {confirmReset ? (
            <div className="space-y-2.5 rounded-lg bg-neon-red/8 p-3 ring-1 ring-neon-red/25">
              <p className="text-xs leading-snug text-void-200">
                Reset your bankroll, open tables, ticker, and cage log back to a fresh $5,000
                free-play stake?
              </p>
              <div className="flex gap-2">
                <Button
                  tone="danger"
                  size="sm"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => void doReset()}
                >
                  Confirm reset
                </Button>
                <Button
                  tone="ghost"
                  size="sm"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setConfirmReset(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              tone="danger"
              size="md"
              className="w-full"
              disabled={busy}
              onClick={() => setConfirmReset(true)}
            >
              Reset bankroll to $5,000
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Desk({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const player = useFloor((s) => s.player);
  const wallet = useFloor((s) => s.wallet);
  const total = useFloor((s) => s.total);
  const claimAccount = useFloor((s) => s.claimAccount);
  const signIn = useFloor((s) => s.signIn);
  const signOut = useFloor((s) => s.signOut);
  const openTables = useFloor((s) => s.openTables);

  const [mode, setMode] = React.useState<Mode>('overview');
  const [handle, setHandle] = React.useState(() =>
    player?.tier === 'guest' ? '' : (player?.handle ?? ''),
  );
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (mode === 'claim') await claimAccount(handle.trim(), password);
      else await signIn(handle.trim(), password);
      onClose();
    } catch (error) {
      setProblem(
        error instanceof FloorError ? error.message : 'That did not work. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const guest = player?.tier === 'guest';

  return (
    <Dialog open={open} onClose={onClose} title={mode === 'signin' ? 'Sign in' : 'Your account'}>
      {mode === 'overview' && (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <span className="display grid h-12 w-12 place-items-center rounded-xl bg-neon-cyan/15 text-sm text-neon-cyan ring-1 ring-neon-cyan/35">
              {(player?.handle ?? '??').slice(0, 2).toUpperCase()}
            </span>
            <div>
              <p className="display text-sm text-void-100">{player?.handle ?? '—'}</p>
              <Tag className="mt-1" tone={guest ? 'plain' : 'gold'}>
                {player?.tier ?? 'guest'}
              </Tag>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Stat label="Worth" value={money(total)} lit />
            <Stat label="Spendable" value={money(wallet?.balance ?? 0)} />
            <Stat label="On tables" value={money(wallet?.chips ?? 0)} />
            <Stat label="Open tables" value={String(openTables.length)} />
            <Stat label="Lifetime action" value={money(wallet?.lifetimeWagered ?? 0)} />
            <Stat label="Lifetime paid out" value={money(wallet?.lifetimeWon ?? 0)} />
          </dl>

          {guest ? (
            <div className="rounded-lg bg-neon-gold/8 px-4 py-3 ring-1 ring-neon-gold/25">
              <p className="text-sm text-void-100">This bankroll lives in this browser.</p>
              <p className="mt-1 text-xs text-void-300">
                Put a handle and a password on it and it follows you — same wallet, same tables,
                nothing reset.
              </p>
              <Button tone="primary" size="md" className="mt-3 w-full" onClick={() => setMode('claim')}>
                Claim this bankroll
              </Button>
            </div>
          ) : (
            <Button
              tone="danger"
              size="md"
              className="w-full"
              onClick={() => {
                void signOut();
                onClose();
              }}
            >
              Sign out
            </Button>
          )}

          <button
            type="button"
            className="w-full text-center text-xs text-void-400 underline-offset-4 hover:text-void-200 hover:underline"
            onClick={() => setMode('signin')}
          >
            Sign in to a different account
          </button>
        </div>
      )}

      {mode !== 'overview' && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {mode === 'claim' && (
            <p className="text-xs leading-relaxed text-void-300">
              Your wallet, your tables and your history stay exactly as they are. This only adds a
              way back in.
            </p>
          )}

          <Field
            label="Handle"
            value={handle}
            onChange={setHandle}
            autoComplete="username"
            hint="Letters, digits, underscore and hyphen. Three to twenty."
          />
          <Field
            label="Password"
            value={password}
            onChange={setPassword}
            type="password"
            autoComplete={mode === 'claim' ? 'new-password' : 'current-password'}
            hint={mode === 'claim' ? 'Eight characters or more.' : undefined}
          />

          {problem && (
            <p className="rounded-lg bg-neon-red/10 px-3 py-2 text-xs text-neon-red ring-1 ring-neon-red/30">
              {problem}
            </p>
          )}

          <Button
            tone="primary"
            size="lg"
            className="w-full"
            type="submit"
            disabled={busy || handle.trim().length < 3 || password.length < 8}
          >
            {busy ? 'One moment…' : mode === 'claim' ? 'Claim it' : 'Sign in'}
          </Button>

          <button
            type="button"
            className="w-full text-center text-xs text-void-400 hover:text-void-200"
            onClick={() => {
              setMode('overview');
              setProblem(null);
            }}
          >
            Back
          </button>
        </form>
      )}
    </Dialog>
  );
}

function Stat({
  label,
  value,
  lit,
}: {
  label: string;
  value: string;
  lit?: boolean;
}): React.JSX.Element {
  return (
    <div className="rounded-lg bg-black/25 px-3 py-2 ring-1 ring-white/6">
      <dt className="text-[0.62rem] tracking-[0.14em] text-void-400 uppercase">{label}</dt>
      <dd className={`figure mt-0.5 font-bold ${lit ? 'text-neon-gold' : 'text-void-100'}`}>
        {value}
      </dd>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
  hint?: string;
}): React.JSX.Element {
  return (
    <label className="block">
      <span className="block text-[0.62rem] tracking-[0.14em] text-void-400 uppercase">
        {label}
      </span>
      <input
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg bg-void-900/80 px-3 py-2 text-sm text-void-100 ring-1 ring-white/10 focus:ring-2 focus:ring-neon-cyan focus:outline-none"
      />
      {hint && <span className="mt-1 block text-[0.65rem] text-void-500">{hint}</span>}
    </label>
  );
}
