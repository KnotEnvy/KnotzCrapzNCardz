# Deploying Knotz Roulette

The game is entirely client-side — the engine, the wheel, the ball's physics,
the exact figures and the saved session all run in the browser, and nothing
needs a server except something to hand over the files. So `pnpm run build`
produces a folder of static files (`out/`), and everything below is a different
way of serving that folder.

There is no database, no API and no secrets. That is what makes all of this
short.

---

## Run it in Docker

```bash
cd TableGames/roulette
docker compose up -d --build
```

Then open <http://localhost:8084>.

Craps takes 8080, Dragon's Shrine 8081, blackjack 8082 and three card poker
8083, so every table can run at once from the repository root's compose file —
which does not redescribe this game but `include`s the file above, so there is
one definition of this container and both ways of starting it are the same
stack. `docker compose ps` from the root lists this table whether it was
started from here or from there.

```bash
docker compose logs -f     # watch it
docker compose ps          # is it healthy
docker compose down        # stop it
```

The image is a two-stage build: Node compiles the game, then everything except
the output is thrown away and the result is copied into `nginx:alpine`. The
shipped image contains no Node and no installed packages — just nginx and the
built game.

The build stage needs network access, because `next/font/google` downloads
Inter and Oswald at build time and self-hosts them in the output. That is what
stops the running game from calling out to Google, but it does mean an offline
machine cannot build the image.

---

## Play on your phone, on your own network

The container listens on every interface, so any device on your network can
reach it at `http://<this machine's LAN address>:8084` (`ipconfig` will tell
you the address; a DHCP reservation in the router stops it moving).

On the phone, open that address in Safari or Chrome, then **Share → Add to Home
Screen**. It installs as *Roulette*, with its own icon, and opens without the
browser's address bar because the manifest asks for `standalone`.

**Turn the phone sideways.** A roulette table is a long table — the wheel at
the head, twelve streets of numbers, the columns at the foot. In landscape the
felt switches to a compact layout: the reader board moves into the header, the
racetrack opens as a sheet from the Track button, and the seats move into the
control bar. Held upright, the game says so rather than showing a squeezed
table.

If the phone cannot reach it, Windows Firewall is the usual reason: allow
Docker, or open TCP 8084 for private networks.

Two things worth knowing about this setup:

- **Your saved session lives in the browser it was played in.** The bankroll on
  your phone and the one on your desktop are separate, because there is no
  server holding them. Clearing the site's data clears the session.
- **It only works while this machine is on**, and only on this network.

---

## Get it on the actual internet

The game is static files with no backend, so there are better options than
exposing a home connection. In rough order of how little work they are:

### 1. A static host — simplest, free, HTTPS included

```bash
pnpm run build       # produces out/

npx vercel deploy --prod out          # Vercel
npx netlify deploy --prod --dir out   # Netlify
npx wrangler pages deploy out         # Cloudflare Pages
```

GitHub Pages works too — push `out/` to a `gh-pages` branch. If you serve the
game from a subpath rather than a domain root, set `basePath` in
`next.config.ts` to match, or the asset URLs will not resolve.

To deploy to Vercel from the repository, so every push to `main` redeploys:
this game is not at the repository root, so set **Root Directory** to
`TableGames/roulette` when importing the project. `vercel.json` carries only the
three security headers, so the hosted deploy matches what nginx sends.

### 2. Cloudflare Tunnel — keep the container, skip the port forwarding

A tunnel dials out to Cloudflare, so nothing is forwarded, your home IP is
never published, and TLS is handled for you. Create a tunnel in the Cloudflare
Zero Trust dashboard and point it at `http://roulette:80`.

### 3. A small VPS — the closest thing to running it yourself

```bash
docker build -t knotz-roulette .
docker save knotz-roulette | ssh you@your-server 'docker load'
```

Put a reverse proxy in front for TLS. Caddy is the least fuss:

```caddy
roulette.example.com {
    reverse_proxy roulette:80
}
```

The nginx config in this folder is the *origin* server and deliberately speaks
plain HTTP on port 80 — TLS belongs at the proxy in front, not here.

---

## What the nginx config is doing

Three things in `nginx.conf` are load-bearing, and all three are easy to undo by
accident. Each is commented in place, but in short:

- **Split caching.** Files under `/_next/static` carry a content hash in their
  filename and are cached for a year as `immutable`; the HTML that names those
  files is `no-cache`. Cache the HTML and a deploy leaves browsers asking for
  chunks that no longer exist.
- **`.webmanifest`'s MIME type**, which nginx does not know natively. Served as
  `text/plain`, iOS quietly declines to install the game to the home screen.
- **The repeated security headers.** nginx's `add_header` does not accumulate:
  the moment a `location` sets one, every `add_header` above it stops applying
  there. The duplication is deliberate — removing it silently strips the
  headers.

The image also pre-gzips its output at build time and serves that with
`gzip_static`, so nginx never recompresses the same bundle on every request.

The largest thing in the bundle is three.js, which draws the wheel. It is
loaded on demand, after the table has painted — the felt's printed well stands
in for the wheel until its chunk arrives — so it never delays the first frame.
Measured from `pnpm run build`: the whole served folder is **2.6 MB**, and its
JavaScript is **1.77 MB, 511 KB gzipped**.

---

## Verifying a deployment

```bash
curl -I http://localhost:8084/                      # 200, Cache-Control: no-cache
curl -I http://localhost:8084/manifest.webmanifest  # application/manifest+json
curl -I http://localhost:8084/nope                  # 404, not 200
curl    http://localhost:8084/healthz               # ok
```

The container's own healthcheck hits `/healthz`; `docker compose ps` reports
`(healthy)` once it passes.

---

## Not built yet

- **Offline play.** There is no service worker, so the installed app still needs
  the network to load. A service worker only registers over HTTPS or on
  localhost, so it would work on a hosted deployment and not on a plain-HTTP LAN
  address.
- **Portrait layout.** Landscape is the supported orientation on a phone.
