# Knotz Crapz N Cardz

Casino games, built properly. Each game is a self-contained app under its own
folder; this repository is the collection they live in.

## Games

| Game | Where | State |
| --- | --- | --- |
| [Craps](TableGames/craps) | `TableGames/craps` | Playable — full layout, real dice physics, true odds |
| [Dragon's Shrine](SlotsGames/DragonsShrine) | `SlotsGames/DragonsShrine` | Playable — 5×4 video slot, free spins, hold-and-win, four jackpots |
| [Blackjack 21](TableGames/blackjack) | `TableGames/blackjack` | Playable — three seats, every rule set, six side bets, strategy trainer and card counter |
| [Three Card Poker](TableGames/three-card-poker) | `TableGames/three-card-poker` | Playable — Ante and Play, Pair Plus, Ante Bonus, 6 Card Bonus; every paytable priced exactly, and a trainer that knows what each fold costs |
| [Roulette](TableGames/roulette) | `TableGames/roulette` | Playable — double, single and triple zero, la partage, en prison and surrender, the racetrack, a 3D wheel whose ball really rolls to the RNG's number, every bet priced exactly |

Blackjack and Three Card Poker both deal from the shared
[`cardArt/`](cardArt) deck at the root.

## Running a game

Each game carries its own `package.json` and runs on its own.

All of them use pnpm, pinned by a `packageManager` field. Run `corepack enable` once
and the right version fetches itself, which is the point of pinning it there
rather than in a README nobody re-reads: the version that built the lockfile is
the version that installs it, on a laptop and inside the Docker build alike.

```bash
cd TableGames/craps
pnpm install
pnpm run dev        # http://localhost:3000

cd SlotsGames/DragonsShrine
pnpm install
pnpm run dev -- --port 3001

cd TableGames/blackjack
pnpm install
pnpm run dev -- --port 3002

cd TableGames/three-card-poker
pnpm install
pnpm run dev -- --port 3003

cd TableGames/roulette
pnpm install
pnpm run dev -- --port 3004
```

See [the craps README](TableGames/craps/README.md) for how it plays, what is on
the layout, and how the dice manage to be both genuine rigid-body physics and
exactly what the RNG called. See [the Dragon's Shrine
README](SlotsGames/DragonsShrine/README.md) for the paytable, the two features,
and what the return actually measures at. See [the blackjack
README](TableGames/blackjack/README.md) for the rule sets, the six side bets and
the edges they were each computed to carry. See [the Three Card Poker
README](TableGames/three-card-poker/README.md) for the paytables, the exact
figures behind every one of them, and why the Q-6-4 line is not a rule of thumb.
See [the Roulette README](TableGames/roulette/README.md) for the three wheels,
the dealer's order, and how the ball manages to be a real simulation and still
land in the pocket the RNG drew.

## Running the arcade

Each game is client-side, so each one builds to static files and ships as an
nginx container rather than as a running Node app. The `docker-compose.yml` at
the root builds and runs all of them together:

```bash
docker compose up -d --build            # craps :8080, Dragon's Shrine :8081, blackjack :8082, three card poker :8083, roulette :8084
docker compose ps                       # what is up, and is it healthy
docker compose logs -f
docker compose down
```

They deliberately take different host ports, so all five can run at once — the
arcade is five independent containers that happen to be started by one file,
not a shared server.

To run only one game, use its own compose file:

```bash
cd TableGames/three-card-poker
docker compose up -d --build            # http://localhost:8083
docker compose down
```

**Both of those are the same stack.** The root file does not describe the games;
it `include`s each game's own compose file, so every service is defined exactly
once, next to the Dockerfile it builds. And every one of those files pins the
same project name, so starting a game from its folder joins the arcade rather
than standing up a rival project beside it: `docker compose ps` from the root
lists it either way, and bringing it up from one place after the other simply
updates that one service.

That was not true before. The root file used to repeat all four service
definitions, which meant every port and hardening flag existed in two places
and could disagree — and because a compose project is named for the directory
it was started from, the two ways of starting a game fought over the container
name and Docker refused with an error that said nothing about why.

That is also what makes them playable on a phone: the same address on your
network installs to a home screen as an app. Each game's `DEPLOY.md` —
[craps](TableGames/craps/DEPLOY.md),
[Dragon's Shrine](SlotsGames/DragonsShrine/DEPLOY.md),
[blackjack](TableGames/blackjack/DEPLOY.md),
[three card poker](TableGames/three-card-poker/DEPLOY.md),
[roulette](TableGames/roulette/DEPLOY.md) — covers the container,
getting it onto the public internet, and the trade-offs between the ways of
doing that.

## Layout

```
TableGames/craps/          Knotz Craps — Next.js, TypeScript, three.js, Rapier
  Dockerfile              builds it to static files, serves them from nginx
  DEPLOY.md               running it, and putting it on the web
SlotsGames/DragonsShrine/ Dragon's Shrine — Next.js, TypeScript, SVG, canvas
  Dockerfile              same shape: static build, nginx, no Node in production
  DEPLOY.md               running it, and putting it on the web
TableGames/blackjack/     Knotz Blackjack 21 — Next.js, TypeScript, SVG, CSS 3D cards
  Dockerfile              same shape again
  DEPLOY.md               running it, and putting it on the web
TableGames/three-card-poker/  Knotz Three Card Poker — the blackjack stack, a different felt
  Dockerfile              same shape again
  DEPLOY.md               running it, and putting it on the web
TableGames/roulette/      Knotz Roulette — Next.js, TypeScript, SVG felt, three.js wheel
  Dockerfile              same shape again
  DEPLOY.md               running it, and putting it on the web
cardArt/                  a full 52-card PNG deck, shared by the card games
docker-compose.yml        the arcade: a list of the games' own compose files
crapsPlan.md              the original specification for craps
```

The games share a stack but not a build, and they share no code. That is
deliberate: a slot, a dice table and a card table have almost nothing in common
beyond "seeded RNG and a bankroll", and the cost of a shared abstraction over
them is higher than the cost of honest copies of eighty lines of RNG. The two
card tables are the closest pair, and even there the copy is the point:
Three Card Poker started from blackjack's store, felt and dialogs, kept what
eight rounds of review had already fixed, and changed what a different game
needs changed. They do share one thing, and it is an asset rather than a
module: the card deck in `cardArt/`, which each card table copies into its own
`public/` because a static export cannot reach outside it. Roulette took the
same route from both sides: its chrome, store pacing and effects recipes are
three-card-poker's, and its ball carries over the craps table's trick of
running real physics and relabelling the result, rather than any of its code.

When these tables are merged into one casino, those copies are the seams: the
chrome (pit greys, brass, the button and panel primitives, the audio mixer) is
already identical, and each table's felt, engine and store are self-contained.

## Working in here

Games do not share a build. Run the checks from inside the game you are
touching:

```bash
cd TableGames/craps        # or SlotsGames/DragonsShrine, TableGames/blackjack, TableGames/three-card-poker, TableGames/roulette
pnpm test                   # the fast suite
pnpm run typecheck
pnpm run lint
pnpm run test:stats         # the long simulations: house edge, or RTP
```

Each game keeps its own handoff notes —
[`TableGames/craps/handoff.json`](TableGames/craps/handoff.json),
[`SlotsGames/DragonsShrine/handoff.json`](SlotsGames/DragonsShrine/handoff.json),
[`TableGames/blackjack/handoff.json`](TableGames/blackjack/handoff.json),
[`TableGames/three-card-poker/handoff.json`](TableGames/three-card-poker/handoff.json) and
[`TableGames/roulette/handoff.json`](TableGames/roulette/handoff.json) —
covering architecture, the decisions worth knowing before changing anything,
and what is still open. Read the relevant one before touching an engine.
