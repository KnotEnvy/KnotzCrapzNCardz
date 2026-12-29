#!/usr/bin/env node
/**
 * Builds the whole casino into `casino/dist`.
 *
 *   node casino/tools/build-casino.mjs                            everything (server layout)
 *   node casino/tools/build-casino.mjs craps                      one game, plus the shell
 *   node casino/tools/build-casino.mjs --games-only               skip the shell
 *   node casino/tools/build-casino.mjs --static-floor \
 *     --base-path=/KnotzCrapzNCardz --out=casino/dist-pages       merged static site for Pages
 *
 * ------------------------------------------------------------------------
 * What this exists to get right
 * ------------------------------------------------------------------------
 *
 * A static export bakes its own base path into every script tag, stylesheet
 * link and asset URL in the HTML it emits. So a game that will be served from
 * `/games/craps/` has to be *built* knowing that — a bundle built for `/` and
 * served from a subpath asks the server for `/_next/...`, gets the shell's own
 * index.html back, and renders a blank page with no error anybody can see.
 *
 * That is the one thing a person assembling this by hand gets wrong, and it is
 * the reason this is a script rather than four lines in a README. Each game is
 * built with `CASINO_BASE_PATH` set to where the floor will serve it, and the
 * output lands in a layout the floor's `KNOTZ_GAMES_DIR` reads directly.
 *
 * Everything else here is bookkeeping: the protocol check first, so a drifted
 * copy fails before twenty minutes of Next builds rather than after.
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

/**
 * Every app, where it lives, and where the floor serves it.
 *
 * The slug is the contract: it is the catalog's `slug` in
 * `casino/server/src/catalog.rs`, the directory under `KNOTZ_GAMES_DIR`, and
 * the path in the manifest. All three have to agree, and this table is where
 * they are made to.
 */
const GAMES = [
  { slug: 'craps', dir: 'TableGames/craps' },
  { slug: 'blackjack', dir: 'TableGames/blackjack' },
  { slug: 'three-card-poker', dir: 'TableGames/three-card-poker' },
  { slug: 'dragons-shrine', dir: 'SlotsGames/DragonsShrine' },
  { slug: 'roulette', dir: 'TableGames/roulette' },
];

const SHELL = { dir: 'casino/shell' };

function normalizeBasePath(value) {
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

const rawArgs = process.argv.slice(2);
let gamesOnly = false;
let shellOnly = false;
let staticFloor = false;
let rawBasePath = process.env.CASINO_ROOT_BASE_PATH ?? '';
let rawOut = '';
const named = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === '--games-only') {
    gamesOnly = true;
  } else if (arg === '--shell-only') {
    shellOnly = true;
  } else if (arg === '--static-floor') {
    staticFloor = true;
  } else if (arg.startsWith('--base-path=')) {
    rawBasePath = arg.slice('--base-path='.length);
  } else if (arg === '--base-path' && i + 1 < rawArgs.length) {
    rawBasePath = rawArgs[++i];
  } else if (arg.startsWith('--out=')) {
    rawOut = arg.slice('--out='.length);
  } else if (arg === '--out' && i + 1 < rawArgs.length) {
    rawOut = rawArgs[++i];
  } else if (arg.startsWith('--')) {
    console.error(`\nUnknown flag: ${arg}`);
    process.exit(1);
  } else {
    named.push(arg);
  }
}

const rootBase = normalizeBasePath(rawBasePath);
const dist = rawOut ? resolve(rawOut) : join(root, 'casino', staticFloor ? 'dist-pages' : 'dist');

function run(command, commandArgs, cwd, env = {}) {
  process.stdout.write(`\n\x1b[2m$ ${command} ${commandArgs.join(' ')}\x1b[0m  (${relative(root, cwd) || '.'})\n`);
  execFileSync(command, commandArgs, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

/** The package manager, taken from `KNOTZ_PM` (supports multi-word values like `corepack pnpm`). */
const pmParts = (process.env.KNOTZ_PM ?? 'pnpm').trim().split(/\s+/).filter(Boolean);
const [pmCmd, ...pmPrefix] = pmParts.length > 0 ? pmParts : ['pnpm'];

function runPm(pmArgs, cwd, env = {}) {
  run(pmCmd, [...pmPrefix, ...pmArgs], cwd, env);
}

function install(cwd) {
  // `--frozen-lockfile` is the point: a build that quietly resolves a different
  // dependency tree than the lockfile describes is not a reproducible build.
  runPm(['install', '--frozen-lockfile'], cwd);
}

function exported(appDir) {
  const out = join(appDir, 'out');
  try {
    if (!statSync(out).isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Error(`${relative(root, out)} is missing — did the export run?`);
  }
  if (readdirSync(out).length === 0) throw new Error(`${relative(root, out)} is empty`);
  return out;
}

/* ------------------------------------------------------------------ *
 * Go
 * ------------------------------------------------------------------ */

// A protocol copy that has drifted is a bug that would show up as one game
// disagreeing with the floor about money. Twenty seconds here, before twenty
// minutes of builds.
run('node', ['casino/tools/sync-protocol.mjs', '--check'], root);

const chosen = named.length > 0 ? GAMES.filter((g) => named.includes(g.slug)) : GAMES;
if (named.length > 0 && chosen.length !== named.length) {
  const known = GAMES.map((g) => g.slug).join(', ');
  console.error(`\nUnknown game. The floor knows: ${known}`);
  process.exit(1);
}

mkdirSync(dist, { recursive: true });

if (!shellOnly) {
  for (const game of chosen) {
    const appDir = join(root, game.dir);
    const basePath = `${rootBase}/games/${game.slug}`;

    install(appDir);
    runPm(['run', 'build'], appDir, { CASINO_BASE_PATH: basePath });

    const target = join(dist, 'games', game.slug);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(dirname(target), { recursive: true });
    cpSync(exported(appDir), target, { recursive: true });
    console.log(`\n\x1b[32m✓\x1b[0m ${game.slug} → ${relative(root, target)}  (served at ${basePath}/)`);
  }
}

if (!gamesOnly) {
  const appDir = join(root, SHELL.dir);
  install(appDir);
  runPm(['run', 'build'], appDir, {
    CASINO_BASE_PATH: rootBase,
    NEXT_PUBLIC_STATIC_FLOOR: staticFloor ? '1' : '',
  });

  if (staticFloor) {
    if (existsSync(dist)) {
      for (const entry of readdirSync(dist)) {
        if (entry === 'games' || entry === '.nojekyll') continue;
        rmSync(join(dist, entry), { recursive: true, force: true });
      }
    }
    cpSync(exported(appDir), dist, { recursive: true });
    console.log(`\n\x1b[32m✓\x1b[0m shell → ${relative(root, dist)}  (served at ${rootBase || '/'})`);
  } else {
    const target = join(dist, 'shell');
    rmSync(target, { recursive: true, force: true });
    cpSync(exported(appDir), target, { recursive: true });
    console.log(`\n\x1b[32m✓\x1b[0m shell → ${relative(root, target)}  (served at ${rootBase || '/'})`);
  }
}

if (staticFloor) {
  writeFileSync(join(dist, '.nojekyll'), '');
  console.log(`
\x1b[1mThe static casino is built.\x1b[0m Output: ${relative(root, dist) || dist} (basePath: ${rootBase || '/'})
`);
} else {
  console.log(`
\x1b[1mThe casino is built.\x1b[0m Point the floor at it:

  KNOTZ_SHELL_DIR=${relative(root, join(dist, 'shell'))} \\
  KNOTZ_GAMES_DIR=${relative(root, join(dist, 'games'))} \\
  cargo run --release --manifest-path casino/server/Cargo.toml

...then open http://localhost:8090
`);
}
