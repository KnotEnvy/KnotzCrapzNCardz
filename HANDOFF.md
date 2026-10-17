# Start here — moving to the new PC

Written 2026-10-17, when the project was copied off the old machine. It covers
where things stand, how to get running again, and what is left, in the order
it is worth doing. Each app's own `handoff.json` has the detail; this page is
the map.

## Where things stand

- **`main` holds everything.** Five standalone games, plus the casino that
  hosts four of them on one wallet.
- **Roulette** (`TableGames/roulette`) is finished. It was play-tested and
  taken through three critic rounds and a final integration round:
  - 325 unit tests and 13 statistical tests pass;
  - typecheck, lint and the static build are clean.
- **The casino** (`casino/`) came in from GitHub (PR #1) while roulette was
  being built here. The two were merged in commit `0ab6fea`.
- **Roulette is not on the casino floor yet.** It runs standalone on :8084;
  the root README and `docker-compose.yml` say so.
- **Cleaned before the copy:** every `node_modules`, `.next` and `out` folder
  was deleted, about 3.7 GB that `pnpm install` and a build recreate. Nothing
  in git was touched.

## Getting running on the new PC

1. **Copy the whole `KnotzCrapzNCardz` folder.** The `.git` folder inside it is
   hidden, and it is the history, so make sure it comes too. If `main` has been
   pushed, `git clone https://github.com/KnotEnvy/KnotzCrapzNCardz.git` is the
   cleaner way to get the same thing.
2. **Install the tools:**
   - Git.
   - Node 24. The old PC ran v24.14.0 through nvm-windows.
   - `corepack enable`, once. pnpm 10.13.1 is pinned in every `package.json`
     and fetches itself.
   - Docker Desktop, optional, to run the containers.
   - Rust 1.82 or newer, only to run or test the casino's server outside Docker
     (`casino/server`). The old PC never had it; Docker builds the server
     without it.
3. **Install each app you are going to touch, from its own folder:**
   ```bash
   cd TableGames/roulette
   pnpm install
   pnpm test
   pnpm run dev -- --port 3004
   ```
   Ports:

   | App | Dev | Container |
   | --- | --- | --- |
   | craps | 3000 | 8080 |
   | Dragon's Shrine | 3001 | 8081 |
   | blackjack | 3002 | 8082 |
   | three card poker | 3003 | 8083 |
   | roulette | 3004 | 8084 |
   | casino shell | 3010 | — |
   | casino, whole thing | — | 8090 |

   `.claude/launch.json` already lists the dev servers.
4. **For the whole casino:** `docker compose up -d --build casino`, then open
   http://localhost:8090.
5. **`KnotzCaptureFlags/`** sits inside this folder but is a separate 2023
   project with its own GitHub repository. It is excluded locally through
   `.git/info/exclude`, so `git status` stays clean. It is also clean and fully
   pushed, so it can be left behind, or cloned on its own if it is still
   wanted.

## What is left, in order

1. **Push `main` to GitHub,** if it was not pushed before the copy. The roulette
   commit and the merge only existed on the old PC.
2. **Verify the Docker images.** Docker Desktop was off on the old PC, so the
   roulette image was never built.
   - Run `docker compose up -d --build roulette`.
   - Check the endpoints that `TableGames/roulette/DEPLOY.md` lists.
   - Then run the full stack with `docker compose up -d --build`.
3. **Put roulette on the casino floor.** This is the next real feature.
   `casino/handoff.json` (`pickUpHere.toAddAGame`) lists the pieces:
   - a link module; copy three-card-poker's, since roulette's store descends
     from it;
   - a `Game` entry in `casino/server/src/catalog.rs`;
   - a line in `casino/tools/build-casino.mjs`;
   - `persistKey()` on roulette's store;
   - roulette added to `casino/tools/sync-protocol.mjs`, then
     `pnpm run casino:sync`.

   Commit `4178f81` ("Put the four games on the floor's wallet") is the worked
   example. When it is done, take the "except roulette" wording back out of the
   root README and `docker-compose.yml`.
4. **Decide on the branch `origin/claude/beautiful-dijkstra-241zw4`.** It is
   two unmerged commits from another session: a Render deploy (`render.yaml`
   plus a Dockerfile change for the casino) and publishing craps to GitHub
   Pages. Review and merge it, or delete it.
5. **Roulette's open items** (`TableGames/roulette/handoff.json` → `openItems`):
   - an autoplay or betting-system bot;
   - finales en plein on the racetrack;
   - the drawn pocket readable in localStorage during late betting;
   - a glow on the winning pocket on the 3D wheel;
   - sizing at 1920 wide.
6. **The casino's open items** (`casino/handoff.json` → `openItems`):
   - a rate limit on guest sign-up;
   - Postgres;
   - an admin surface;
   - sending pause and resume to a game when a dialog covers it.

## How we work (keep doing this)

- **At most 3 agents at a time.** More than that maxed out the old PC's CPU.
- **Critics, then one final round.** Run at most 3 critic rounds, then a final
  put-it-all-together round.
- **Play-test before merging.** The owner play-tests in the browser before
  anything merges.
- **Build on a branch,** then merge to `main` and clean up: no stale dev
  servers, no stray background processes.
- **Match the house standard.** New work matches the quality and conventions
  of the existing games, and craps is the reference for graphics and effects.
- **Read before changing.** Read the app's `handoff.json` before touching its
  engine, and `casino/handoff.json` before touching anything that moves money.
