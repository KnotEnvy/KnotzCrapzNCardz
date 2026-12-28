import { expect, it, vi } from 'vitest';
import { toGame, type GameMessage, type HostMessage } from '@/lib/casino/protocol';

it('preserves the floor credit, cents and cash-out when bets are undone', async () => {
  // Exercise the real handshake against an in-memory parent frame.
  const sent: GameMessage[] = [];
  const localStorage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
  const frame = Object.assign(new EventTarget(), {
    parent: { postMessage: ({ body }: { body: GameMessage }) => sent.push(body) },
    location: { search: '?casino=1' },
    localStorage,
    innerWidth: 1280,
    performance,
  });
  vi.stubGlobal('window', frame);
  const send = (body: HostMessage) => frame.dispatchEvent(new MessageEvent('message', { data: toGame(body) }));
  const { linkToFloor } = await import('@/lib/casino/link');
  const { useGame } = await import('./useGame');
  const dispose = linkToFloor();
  try {
    expect(sent[0]).toMatchObject({ type: 'ready', game: 'craps' });
    send({
      type: 'hello', player: { id: 'test', tier: 'guest', handle: 'Player' },
      session: { id: 'game', game: 'craps', token: 'fixture' }, chips: 10037,
      limits: { minBet: 500, maxBet: 50000, denominations: [500] }, openedAt: 0, resumed: false,
    });
    const game = useGame.getState;
    expect(game().table.solo).toBe(true);
    expect(game().table.seats.A.bankroll).toBe(100);
    game().wager({ kind: 'PASS' });
    send({ type: 'credit', chips: 5050, total: 15087, reason: 'test' });
    game().undo();
    expect(game().table.seats.A.bankroll).toBe(125);
    game().wager({ kind: 'FIELD' });
    game().undo();
    expect(game().table.bets).toHaveLength(1);
    expect(localStorage.setItem).toHaveBeenCalledWith('knotz-craps-session:floor', expect.any(String));
    send({ type: 'cash-out', reason: 'leaving' });
    expect(sent.at(-1)).toMatchObject({ type: 'cashed-out', chips: 15087 });
    expect(game().table.seats.A.bankroll).toBe(0);
    expect(game().undoStack).toHaveLength(0);
  } finally {
    dispose();
    vi.unstubAllGlobals();
  }
});
