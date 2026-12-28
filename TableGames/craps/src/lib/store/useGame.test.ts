import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGame } from './useGame';

const storage = vi.hoisted(() => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  vi.stubGlobal('window', { localStorage: storage, innerWidth: 1440, performance });
  return storage;
});

const game = useGame.getState;
const session = { seatAName: 'Ana', seatBName: 'Bill', buyIn: 1000 };
const place = { kind: 'PLACE', number: 4 } as const;
const key = 'knotz-craps-session';

beforeEach(() => {
  game().newSession(session);
  useGame.setState({ autoBuyFourTen: false, fastRoll: true, chip: 25, ambienceOn: false });
});

describe('pre-roll undo', () => {
  it('restores the whole table atomically and ignores refused bets', () => {
    const before = game().table;
    game().betGroup('INSIDE');
    const inside = game().table;
    game().regress();
    game().wager({ kind: 'COME' });
    expect(game().undoStack).toHaveLength(2);
    game().undo();
    expect(game().table).toBe(inside);
    game().undo();
    expect(game().table).toBe(before);
  });

  it('keeps the newest 30 actions and never crosses a roll, credit or session boundary', () => {
    game().setChip(5);
    for (let i = 0; i < 33; i++) game().wager(place);
    expect(game().undoStack).toHaveLength(30);
    for (let i = 0; i < 30; i++) game().undo();
    expect(game().table.bets[0].amount).toBe(15);
    game().wager(place);
    game().addChips('A', 50);
    game().undo();
    expect(game().table.seats.A.bankroll).toBe(1030);
    game().wager(place);
    game().throwDice();
    expect(game().undoStack).toHaveLength(0);
    game().wager(place);
    game().newSession(session);
    expect(game().undoStack).toHaveLength(0);
  });

  it('locks bets and clears the stack when animated dice leave the hand', async () => {
    await game().initPhysics();
    game().reseed('animated');
    game().toggleFastRoll();
    game().wager(place);
    const before = game().table;
    game().throwDice();
    expect(game().undoStack).toHaveLength(0);
    expect(game().rolling).toBe(true);
    game().undo();
    game().clearAll();
    game().wager(place);
    expect(game().table).toBe(before);
    const roll = game().pendingRoll;
    game().settleDice();
    game().settleDice();
    expect(game().table.rollCount).toBe(1);
    expect(game().lastRoll).toEqual(roll);
  });

  it('half presses a paid hit after the display timer or another edit, never an off bet', () => {
    // Seed 'press' opens with 1 + 4. First the off bet sits out, then it pays $35.
    game().reseed('press');
    game().wager({ kind: 'PLACE', number: 5 });
    game().throwDice();
    const off = game().table;
    game().halfPress();
    expect(game().table).toBe(off);
    game().reseed('press');
    game().throwDice();
    expect(game().lastHits[0].net).toBe(35);
    game().powerPress();
    useGame.setState({ settlements: [] });
    game().halfPress();
    expect(game().table.bets[0].amount).toBe(70);
  });
});

describe('preferences and saved sessions', () => {
  it('only converts a payable $20+ Place 4 or 10 when opted in and vig is on wins', () => {
    game().wager(place);
    expect(game().table.bets[0].kind).toBe('PLACE');
    game().undo();
    game().toggleAutoBuy();
    game().setChip(5);
    for (let i = 0; i < 3; i++) game().wager(place);
    expect(game().table.bets[0].kind).toBe('PLACE');
    game().wager(place);
    expect(game().table.bets[0]).toMatchObject({ kind: 'BUY', amount: 20 });
    expect(game().toast?.text).toContain('Auto-Buy 4');
    game().wager(place);
    expect(game().table.bets).toHaveLength(1);
    expect(game().table.bets[0].amount).toBe(25);
    game().setChip(25);
    game().wager({ ...place, number: 10 });
    game().wager({ ...place, number: 6 });
    expect(game().table.bets.map((b) => b.kind)).toEqual(['BUY', 'BUY', 'PLACE']);
    game().newSession({ ...session, rules: { vigOnWin: false } });
    game().wager(place);
    expect(game().table.bets[0].kind).toBe('PLACE');
  });

  it('keeps settings, omits undo, and accepts a version 3 save with missing preferences', async () => {
    game().toggleAutoBuy();
    game().toggleAmbience();
    game().wager(place);
    const saved = JSON.parse(storage.getItem(key)!);
    expect(saved.version).toBe(3);
    expect(saved.state).toMatchObject({ autoBuyFourTen: true, ambienceOn: true });
    expect(saved.state).not.toHaveProperty('undoStack');
    delete saved.state.autoBuyFourTen;
    delete saved.state.ambienceOn;
    saved.state.undoStack = [saved.state.table];
    storage.setItem(key, JSON.stringify(saved));
    await useGame.persist.rehydrate();
    expect(game()).toMatchObject({ autoBuyFourTen: false, ambienceOn: false, undoStack: [] });
    expect(game().table.bets[0]).toMatchObject({ kind: 'BUY', amount: 25 });
  });
});
