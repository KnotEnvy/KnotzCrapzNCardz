# Knotz Roulette

Roulette as the Strip deals it. Not a demo of it — the double-zero wheel at its
head, the whole layout in front of it, the dealer's order when the ball comes
to rest — and the two things a casino will never put on the felt: exactly what
every bet on it costs, and a ball that genuinely rolls to the number the RNG
drew.

Up to five players at one screen, each betting with a wheel-chip colour of
their own, as they would at a real table.

```bash
pnpm install
pnpm run dev          # http://localhost:3000
```

## What is on the table

**Three wheels, six real tables.** The Vegas classic double zero; the triple
zero the Venetian introduced as "Sands Roulette" in 2016 and most of the Strip
now deals; and the single zero, played three ways: plain, with *la partage* (a
high-limit salon's European game) and with *en prison*. Plus Atlantic City's
double zero with surrender. Each preset is a real table with real limits — a
$10 minimum and $1 wheel chips on the Strip's double zero, $100 in the salon —
and every limit can be changed in the house rules.

**Every bet, placed where a dealer places it.** Straight up, split, street,
corner, six line, the zero trios, the first four on the single-zero layout, the
five-number bet on the double-zero one (the only 6-to-1 bet in the game, and
the worst on the table), the Sands six-number top line and the green box on
the triple-zero one, the columns, the dozens and the even-money boxes. Streets
and six lines go on the outside line beside the dozens; the 0-00 split can also
be bet on the courtesy line between the 2nd and 3rd dozens. The chip positions
come from New Jersey's regulation, word for word — see [Sources](#sources).

**The racetrack.** Voisins du zéro, Tiers du cylindre, Orphelins and Jeu zéro on
the single-zero table, each placing its classic chip pattern in one click, and
a number and its neighbours on the wheel (one to four either side) on every
table.

**The rules a purist checks.** 0 sits against the 1 and the "1st 12" box, 00
against the 3, and the line between them meets the middle of the 2 — so the
zero splits and trios are exactly the ones the regulation lists. 00 is exactly
opposite 0 on the wheel, and both of 0's neighbours are black. The table
minimum applies to the *sum* of a player's inside bets but to *each* outside bet
on its own. Winning bets stay on the layout; only the winnings move.

**The dealer's order.** Bets stay open while the ball circles, until the dealer
waves off and calls *no more bets*. When it rests, the dolly goes down on the
number, the outside losers are cleared, then the inside ones, then the outside
winners are paid, then the inside, straight-ups last — each on its own beat,
the way N.J.A.C. 13:69F-5.3 has it.

## What the numbers say

Roulette is small enough that nothing about it needs estimating: a bet covering
n pockets at p to 1 on a wheel of N pockets loses (N − n(p + 1)) / N per unit.
Every figure the game prints is that fraction, computed from the bet catalogue
rather than typed in, and the tests hold each one against the published figure
for the same bet.

| | Single zero | Double zero | Triple zero |
| --- | --- | --- | --- |
| Every standard bet | **2.70%** (1/37) | **5.26%** (2/38) | **7.69%** (3/39) |
| Five-number line, 6 to 1 | — | 7.89% (3/38) | 10.26% (4/39), MGM's layout |
| Sands six-number top line, 5 to 1 | — | — | 7.69% |
| Even money, la partage | **1.35%** (1/74) | — | — |
| Even money, surrender | — | **2.63%** (1/38) | — |
| Even money, en prison | 1.39% per bet · 1.35% per unit wagered | — | — |

Three things came out of the arithmetic that are worth knowing.

**The five-number bet is worse on a triple-zero wheel than anyone quotes.** The
"7.69% on every bet" line holds only where the top line is the Sands
six-number bet. The MGM and Cosmopolitan layouts keep the double-zero
five-number line at 6 to 1, and on 39 pockets that is a 10.26% bet — the worst
on the Strip. The game offers both layouts and prices both.

**En prison is two figures, and both are true.** A single imprisonment costs
19/1369 = 1.388% of each even-money bet you make. But an imprisoned stake rides
a second spin, so per dollar actually put at risk it is exactly 1/74 = 1.351%,
the same as la partage. That is why published figures range from 1.35% to 1.39%.
Each seat chooses, on a zero, between half back and prison; the rules dialog
prices both, and half back is the (slightly) better answer.

**No betting system changes any of this.** A system rearranges when you win
and lose, never what each dollar costs. The stats rail keeps the edge's share
beside your net — what the house was owed on everything you wagered — so the
difference between the two is your luck, and the number the edge always wins.

### Measured

The exact figures say what the game is worth. `pnpm run test:stats` spins it a
million times on the Strip's double zero, and a few hundred thousand on every
other table, through the same functions the Spin button calls, and checks that
the game on the felt is that game. Every band is computed from the run rather
than chosen:

| | measured | exact | band |
| --- | --- | --- | --- |
| Every pocket, double zero | χ² 36.6 on 37 df | — | below 82.0 (4σ) |
| Each pocket, e.g. 00 | 2.646% | 2.632% | ±0.064 (4σ) |
| Red | 5.004% | 5.263% | ±0.300 (3σ) |
| 2nd 12 | 5.306% | 5.263% | ±0.418 (3σ) |
| Five number 0-00-1-2-3 | 7.804% | 7.895% | ±0.710 (3σ) |
| MGM triple zero, five number | 10.376% | 10.256% | ±1.569 (3σ) |
| Sands triple zero, top line | 7.348% | 7.692% | ±1.188 (3σ) |
| La partage, red | 1.363% | 1.351% | ±0.542 (3σ) |
| Surrender, red | 3.016% | 2.632% | ±0.536 (3σ) |
| En prison, red, per unit wagered | 1.253% | 1.351% | ±0.537 (3σ) |
| Luck (net + the edge's share), per unit | 0.082% | 0 | ±0.474 (3σ) |

The frequencies are the tight part and the edges are the loose part, and have
to be: a straight-up pays 35 to 1, and a million spins place its edge only to
within about a point and three quarters. A measured figure is a check that the
engine deals the game the exact figure describes. It is not a better figure
than the exact one, and the game never prints it as one.

The ball, measured over thousands of seeded spins on each wheel: 8.3 laps on
the track on average (never fewer than 7.25 — the regulation asks for four),
"no more bets" 1.93 laps before it leaves the track, 9.9 s from the release to
rest and 11.3 s from pressing Spin, five fret hits and a scatter of about seven
pockets once it reaches the rotor, and about 2 ms to compute a whole spin.

## How the ball works

The pocket is decided by the RNG before the ball leaves the dealer's hand, and
the ball you watch is a genuine simulation that finishes in exactly that
pocket. Those two facts are usually in tension — you cannot ask physics to
please land on 17 — and the trick is the one the craps table uses for its dice,
carried over to a wheel.

A wheel's pockets are identical. Until the ball touches the rotor it is only
ever on the fixed bowl, so the rotor cannot affect it; once it is on the rotor,
the rotor is a ring of identical frets, and turning it by a whole number of
pockets changes nothing about a single bounce — only the number painted on the
pocket the ball ends in. So the simulator throws the ball once, sees which
pocket it lands in, and chooses how far the rotor must have turned by then for
that pocket to carry the RNG's number.

The part the dice did not need: the rotor is on screen and turning the whole
time, so it cannot simply jump. The offset is folded into the dealer's push
instead — the rotor's launch speed is solved so that a smoothly slowing rotor
arrives at exactly the angle, and exactly the speed, the physics assumed, at
the moment the ball reaches it. There is always such a push, and it lands in a
real casino's range.

The ball itself is three phases of plain TypeScript, no physics engine: riding
the back wall of the track while friction and drag bleed it below the speed
the track's tilt can hold (Small & Tse, 2012); spiralling down the apron,
glancing off eight diamonds that alternate vertical and horizontal; and
bouncing among the frets in the rotor's own frame until it is still. It
completes the regulation four laps and more before it drops, "no more bets"
comes about two laps before it leaves the track, and it lands in the drawn
pocket on every wheel in both directions for every pocket, which the test suite
checks exhaustively.

## Playing it

Pick a chip, then click the layout: the middle of a number bets it straight up,
its edges are splits, its corners are corners, and the line beside the dozens
takes streets and six lines. The tooltip names the bet, what it pays and exactly
what it costs before you click. Right-click a bet — or long-press it on a phone
— to take it down.

| Key | Does |
| --- | --- |
| `Space` | Spin |
| `1` … `6` | Pick a chip, $1 to $1,000 |
| `U` · `X` · `R` · `D` | Undo · clear · same bets · double |
| `[` · `]` | Switch seat |
| `B` · `,` · `?` | Bets and payouts · house rules · help |

The layout itself is reachable from the keyboard: Tab to it, move with the
arrows, Enter bets the number straight up, Shift and an arrow bets the split
that way, Delete takes it down. Every outside box is its own Tab stop.

Sessions save to the browser. A page reloaded while the ball is in the wheel
finishes that spin on the number it had drawn rather than voiding it, and says
what happened.

## How it is built

```
src/lib/engine/     pure game logic — no React, no clock, no randomness in use
  types.ts          pockets (37 is 00, 38 is 000), bets, seats, stakes, spins
  wheel.ts          the three wheel orders, from regulator text; colours
  bets.ts           the catalogue: every bet each layout books, and call bets
  rules.ts          six presets, limits, a table's figures
  table.ts          the state machine: every legal move on the table
  resolve.ts        settlement — the only thing that pays anybody
  analysis.ts       the exact figures, as fractions
src/lib/wheel/      the ball: geometry, the three-phase simulation, the rotor
src/lib/choreography.ts   the dealer's beats after the ball rests
src/lib/store/      zustand; owns pacing, never owns rules
src/components/wheel/     the 3D wheel (three.js via react-three-fiber)
src/components/table/
  layout.ts         every coordinate on the table, and hit-testing
  Bed.tsx           the furniture: rail, cloth, lamps, the wheel's well, the tray
  Felt.tsx          the print: the grid, the zeros, the boxes, the racetrack
  Fx.tsx            what the table does as a settlement is dealt out
  Surface.tsx       the React layout, and the rule that the result never shows early
  Chip.tsx  Marquee.tsx  Racetrack.tsx  KeyboardLayout.tsx
src/components/     the control bar, the dialogs and the stats rail
tools/icons.mjs     the app icon and favicon, from analytic shapes
```

One SVG holds the furniture, the print and the light; the chips, the dolly and
the money in flight are HTML positioned in the same coordinate space above it;
the wheel is WebGL in its own canvas, loaded on demand and sitting in a well
printed on the cloth. SVG for what is printed, DOM for what moves, WebGL for
the wheel. At "no more bets" the wheel rises into a close-up over the layout and
settles back when the number is marked.

The engine is pure and the store is a metronome. Every money-moving call goes
through an engine function that returns either a new table or a refusal with a
sentence in it. The store's timers, the felt's effects and the mixer's sounds
all read their moments from `choreography.ts` and from the ball's own flight,
so the chip that leaves the felt, the sound of it leaving and the engine
settling it cannot drift into three separate events. The pocket is in the store
from the release onward and in the DOM only once the ball has come to rest.

Everything that moves on the felt is a CSS keyframe; there is no animation
library. Motion that decorates something already on screen stops under
`prefers-reduced-motion`; motion that is the effect — the ball's orbit, a chip
crossing the table — goes away (the ball simply appears in its pocket); light
that carries information stays.

## Working on it

```bash
pnpm test            # the fast suite
pnpm run typecheck   # run `pnpm run build` once first on a fresh clone
pnpm run lint        # zero errors, zero warnings; keep it that way
pnpm run test:stats  # a million spins, and thousands of simulated balls
```

`handoff.json` carries the architecture, the decisions worth knowing before
changing anything, and what is still open. Read it before touching the engine
or the ball.

## Sources

- Wheel orders: N.J.A.C. 13:69E-1.7(b), "the numbers shall be arranged
  clockwise around the wheel in the following order", and the same lists in
  58 Pa. Code §617a.1. The triple-zero order (000 between 0 and 00) from the
  Wizard of Odds and corroborated by the neighbour examples in a Singapore GRA
  triple-zero rule sheet.
- Bets, chip positions, payouts, the dealing procedure (four revolutions, "no
  more bets" while the ball still turns, the dolly, losers before winners):
  N.J.A.C. 13:69F-5.1 to 5.4; 58 Pa. Code Chapter 617a; the Nevada Gaming
  Control Board's rules of play for roulette, including MGM's, the
  Cosmopolitan's and Huxley's triple-zero games.
- The triple-zero layout, its six-number top line and its green box: the Sands
  Roulette rule sheet approved by Singapore's GRA (Marina Bay Sands, a Las
  Vegas Sands property).
- La partage and en prison, including that a freed stake is paid nothing:
  Arrêté du 14 mai 2007, articles 51-53 (France). Surrender: N.J.A.C.
  13:69F-5.2(b).
- The French call bets' chip patterns: GRA Singapore, "Roulette With Racetrack",
  cross-checked against the Bavarian state casinos' rule card.
- The ball: M. Small and C. K. Tse, "Predicting the outcome of roulette",
  *Chaos* 22 (2012) — the critical speed at which the ball leaves the track.
- Published house edges, as the cross-check the arithmetic is held against:
  the Wizard of Odds.

## Running it as a container

```bash
docker compose up -d --build      # http://localhost:8084
```

Static build, nginx, no Node in production. [DEPLOY.md](DEPLOY.md) covers the
image, LAN play on a phone, and the options for public hosting.
