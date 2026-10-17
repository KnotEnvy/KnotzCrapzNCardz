# Knotz Crapz N Cardz

A casino and the games in it. See `README.md` for the layout and `HANDOFF.md`
for where the work stands and what is next. Read that first in a new session.

- **Self-contained apps.** Each game, and the casino shell, has its own
  `package.json`, lockfile and checks (pnpm 10.13.1, pinned).
- **Run checks from the app's folder:** `pnpm test`, `pnpm run typecheck`,
  `pnpm run lint`, and `pnpm run test:stats` for the long simulations.
- **Read the app's `handoff.json` before changing its engine.** Read
  `casino/handoff.json` before touching anything that moves money.
- **No shared code between games.** The protocol is the one shared contract,
  vendored by `pnpm run casino:sync` and checked by `pnpm run casino:check`.
- **At most 3 agents at once.** The CPU cannot take more.
- **Critic rounds:** at most 3, then a final integration round.
- **Graphics:** craps is the reference.
- **Merging:** the owner play-tests before anything merges to `main`.
- **Cleanup:** leave no dev servers or background processes running.
