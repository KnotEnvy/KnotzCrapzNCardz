import type { NextConfig } from 'next';

/*
 * The casino shell is a client-side app talking to the floor's API (or to the
 * browser's local free-play floor when NEXT_PUBLIC_STATIC_FLOOR=1), so it
 * builds to static files exactly as the games do.
 *
 * `CASINO_BASE_PATH` lets the same export live at a subpath such as a GitHub
 * Pages project URL while defaulting to `/` when served from the floor binary.
 */
const basePath = process.env.CASINO_BASE_PATH?.replace(/\/$/, '') || undefined;

const nextConfig: NextConfig = {
  basePath,
  output: 'export',

  // `/play/` resolves to `play/index.html` without a rewrite rule, which is
  // what lets a plain file server handle a reload on a deep link.
  trailingSlash: true,

  images: { unoptimized: true },

  env: {
    NEXT_PUBLIC_BASE_PATH: basePath ?? '',
  },
};

export default nextConfig;
