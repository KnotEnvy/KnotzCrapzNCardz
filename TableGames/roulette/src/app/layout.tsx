import type { Metadata, Viewport } from 'next';
import { Inter, Oswald } from 'next/font/google';
import './globals.css';
import '@/styles/felt.css';
import '@/styles/fx.css';
import { FloorLink } from '@/components/FloorLink';

/** Oswald is the closest widely available face to screen-printed layout type. */
const oswald = Oswald({
  variable: '--font-oswald',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

const base = process.env.CASINO_BASE_PATH?.replace(/\/$/, '') ?? '';

export const metadata: Metadata = {
  title: 'Knotz Roulette',
  description:
    'Roulette as the Strip deals it: double zero, single zero and triple zero wheels, la partage, en prison and surrender, every bet priced exactly, and a ball that really rolls.',
  applicationName: 'Knotz Roulette',
  manifest: `${base}/manifest.webmanifest`,
  icons: {
    icon: `${base}/icons/icon-192.png`,
    apple: `${base}/icons/apple-touch-icon.png`,
  },
  // Added to the home screen on an iPhone, this is what makes it open without
  // Safari's chrome around it. iOS ignores the manifest for all of this and
  // reads these tags instead, so both have to say the same thing.
  appleWebApp: {
    capable: true,
    title: 'Roulette',
    statusBarStyle: 'black-translucent',
  },
  other: {
    // Next emits only the standardised `mobile-web-app-capable`. iPhones a
    // couple of versions back read solely the Apple-prefixed spelling.
    'apple-mobile-web-app-capable': 'yes',
  },
};

export const viewport: Viewport = {
  themeColor: '#0a0c0e',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  // The felt is a tap surface and the wheel is animated. Pinch-zoom on either
  // is always an accident, never a request — the table scales itself instead.
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

/*
 * The rotate hint's wheel, the app icon in outline: sixteen pockets between
 * two brass rings, red and black with the green zero at the top, the cross
 * turret, and the ball resting in a red pocket at about two o'clock. Worked
 * out once here rather than written as sixteen literal paths, and rounded so
 * the markup stays short.
 */
const HINT = 14;
const HINT_IN = 8.2;
const HINT_OUT = 11.6;
const HINT_SEG = (Math.PI * 2) / 16;
const round = (v: number) => Math.round(v * 100) / 100;
/** A point `r` from the centre at angle `a`, clockwise from twelve o'clock. */
const at = (r: number, a: number) => ({ x: round(HINT + r * Math.sin(a)), y: round(HINT - r * Math.cos(a)) });
const HINT_POCKETS = Array.from({ length: 16 }, (_, i) => {
  const [a0, a1] = [(i - 0.5) * HINT_SEG, (i + 0.5) * HINT_SEG];
  const [p, q, r, s] = [at(HINT_IN, a0), at(HINT_OUT, a0), at(HINT_OUT, a1), at(HINT_IN, a1)];
  return {
    d: `M ${p.x} ${p.y} L ${q.x} ${q.y} A ${HINT_OUT} ${HINT_OUT} 0 0 1 ${r.x} ${r.y} L ${s.x} ${s.y} A ${HINT_IN} ${HINT_IN} 0 0 0 ${p.x} ${p.y} Z`,
    fill: i === 0 ? 'var(--cell-green)' : i % 2 === 1 ? 'var(--cell-red)' : 'var(--cell-black-hi)',
  };
});
const HINT_BALL = at((HINT_IN + HINT_OUT) / 2, 3 * HINT_SEG);

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${oswald.variable} ${inter.variable} h-full antialiased`}>
      <body className="h-full overflow-hidden">
        {/* Shown only on a phone held upright — see .rotate-hint in
            globals.css. It sits before {children} so that the sibling rule
            there can quiet the table behind it. */}
        <div className="rotate-hint" role="status" aria-live="polite">
          <svg className="rotate-hint__wheel" width="84" height="84" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx={HINT} cy={HINT} r="12.7" stroke="var(--color-brass-400)" strokeWidth="1.2" fill="rgba(226,188,78,0.06)" />
            {HINT_POCKETS.map(({ d, fill }, i) => (
              <path key={i} d={d} fill={fill} stroke="var(--color-brass-400)" strokeWidth="0.35" strokeOpacity="0.7" />
            ))}
            <circle cx={HINT} cy={HINT} r={HINT_IN} stroke="var(--color-brass-400)" strokeWidth="0.8" opacity="0.85" />
            <path d="M 9.6 14 H 18.4 M 14 9.6 V 18.4" stroke="var(--color-brass-400)" strokeWidth="1.1" strokeLinecap="round" />
            <circle cx={HINT} cy={HINT} r="1.7" fill="var(--color-brass-400)" />
            <circle cx={HINT_BALL.x} cy={HINT_BALL.y} r="1.3" fill="var(--print-cream)" />
          </svg>
          <p className="text-lg font-bold tracking-[0.18em] text-brass-400 uppercase" style={{ fontFamily: 'var(--font-display)' }}>
            Turn your phone sideways
          </p>
          <p className="max-w-xs text-sm leading-relaxed text-pit-300">
            A roulette table is a long table. Landscape gives it the room it needs.
          </p>
        </div>
        {children}
        {/* Draws nothing. On the casino floor this is what puts the house
            wallet behind the table; opened on its own, it is inert. */}
        <FloorLink />
      </body>
    </html>
  );
}
