/**
 * The boundary between the game and everything that draws it.
 *
 * The store is the only thing that knows what is happening; the reels, the
 * cabinet, the feature screens and the effects layer are all pure functions of
 * what is declared here. That is the whole architecture in one sentence, and
 * it is why five people can build those pieces at the same time.
 *
 * Like `engine/types.ts`, this is a published contract: add, never rename.
 */

import type {
  Cell,
  FeatureId,
  FreeSpinsState,
  GambleChoice,
  GambleResult,
  Grid,
  HistoryEntry,
  HoldState,
  JackpotId,
  Orb,
  SessionStats,
  SpinResult,
  StripSet,
  WinTier,
} from '@/lib/engine/types';
import type { BuyOption } from '@/lib/engine/paytable';

/* ------------------------------------------------------------------ *
 * Where the machine is
 * ------------------------------------------------------------------ */

/**
 * The presentation state machine.
 *
 * Only one of these is true at a time and every screen keys off it. The
 * ordering below is the order a spin passes through them; a spin that wins
 * nothing skips straight from PRESENTING back to IDLE.
 *
 *   IDLE           accepting input
 *   SPINNING       reels in motion, some may already have landed
 *   PRESENTING     wins cycling, meter counting up
 *   TAKEOVER       a big win has the screen
 *   FEATURE_INTRO  the card announcing a feature
 *   FREE_SPINS     inside the shrine; spins run themselves
 *   HOLD           inside the link; respins run themselves
 *   FEATURE_OUTRO  the total card at the end of a feature
 *   GAMBLE         the win is on the cards
 */
export type Phase =
  | 'IDLE'
  | 'SPINNING'
  | 'PRESENTING'
  | 'TAKEOVER'
  | 'FEATURE_INTRO'
  | 'FREE_SPINS'
  | 'HOLD'
  | 'FEATURE_OUTRO'
  | 'GAMBLE';

/** What one reel is doing. The renderer animates the transitions between these. */
export type ReelStatus = 'IDLE' | 'SPINNING' | 'TEASE' | 'LANDED';

/** What the cabinet is currently celebrating, if anything. */
export interface Presentation {
  /** Bumped every time a new thing is presented, so effects can key off it. */
  key: number;
  amount: number;
  tier: WinTier;
  /** How long the meter should take to count there, milliseconds. */
  durationMs: number;
  /** True while this is a free spins total rather than a single spin. */
  cumulative: boolean;
}

/** The line or cluster currently lit on the grid. */
export interface Highlight {
  cells: Cell[];
  /** Index into PAYLINES, or null when the highlight is a scatter or feature. */
  line: number | null;
  /** Cents this particular highlight is worth. */
  amount: number;
}

/**
 * The card that stands between the base game and a feature.
 *
 * ADDED after the first draft. The phase alone says a card is up, and `free`
 * or `hold` says which feature it belongs to, but neither carries what the
 * card should actually read -- and an outro has to keep saying "you won
 * $412.50" for three seconds after the feature state it came from has already
 * been torn down and settled. Rather than keeping a dead feature alive purely
 * so a card can quote it, the card carries its own text.
 */
export interface FeatureCard {
  kind: 'INTRO' | 'OUTRO';
  feature: FeatureId;
  /** Intro: free spins awarded. */
  spins?: number;
  /** Intro: orbs locked by the trigger. */
  orbs?: number;
  /** Outro: cents the whole feature paid. */
  total?: number;
  /** Bumped per card, so an entrance animation can key off it. */
  key: number;
}

/* ------------------------------------------------------------------ *
 * Responsible play
 *
 * ADDED. All of it is accounting over figures the engine already produced:
 * nothing here can change what a spin pays, only whether another one starts.
 * ------------------------------------------------------------------ */

/** What the player asks for when a run starts. Multiples of the stake; null is off. */
export interface AutoplayLimits {
  /** Stop once the run is this many stakes down. */
  lossMultiple: number | null;
  /** Stop on any one paid spin returning at least this many stakes. */
  singleWinMultiple: number | null;
  /** Stop, rather than carry on afterwards, when a feature lights. */
  stopOnFeature: boolean;
}

/** An autoplay run in flight, with its limits resolved to whole cents. */
export interface AutoplayRun {
  left: number;
  total: number;
  /** Cents. The run ends when its net reaches minus this. */
  lossLimit: number | null;
  /** Cents. */
  singleWinLimit: number | null;
  stopOnFeature: boolean;
  /** `won - wagered` when the run began; the run's own net is measured from it. */
  startNet: number;
  /** `won` before the spin in flight was paid for, so a feature it lights counts as its win. */
  wonBefore: number;
}

/** Minutes between reality checks. Zero is off. */
export type RealityCheckMinutes = 0 | 15 | 30 | 60;

/** The accounting a reality check puts in front of the player. Money is cents. */
export interface RealityCheck {
  elapsedMs: number;
  spins: number;
  wagered: number;
  won: number;
  /** `won - wagered`. */
  net: number;
}

/** What was rescued when a screen failed mid-play. */
export interface RecoveryReport {
  source: 'SPIN' | FeatureId | 'GAMBLE';
  /** Cents that spin, feature or gamble came to. All of it is in the bankroll. */
  amount: number;
  /** Free spins that had been awarded and will not now be played. */
  unplayedSpins: number;
}

/* ------------------------------------------------------------------ *
 * Sound
 * ------------------------------------------------------------------ */

/**
 * Every sound the machine can make.
 *
 * Named here rather than in the audio module so that the sequencer can ask for
 * a sound without importing the synthesiser, and so the two can be built in
 * parallel against the same list.
 */
export type SoundName =
  | 'spinStart'
  | 'reelLoop'
  | 'reelStop'
  | 'reelStopTease'
  | 'anticipation'
  | 'symbolLand'
  | 'winTick'
  | 'winSmall'
  | 'winMedium'
  | 'winBig'
  | 'winMega'
  | 'winEpic'
  | 'winLegendary'
  | 'meterCount'
  | 'meterEnd'
  | 'scatterLand'
  | 'orbLand'
  | 'orbLock'
  | 'featureTrigger'
  | 'freeSpinsIntro'
  | 'freeSpinsLoop'
  | 'freeSpinsOutro'
  | 'dragonRoar'
  | 'dragonReel'
  | 'multiplierUp'
  | 'holdIntro'
  | 'holdRespin'
  | 'holdFull'
  | 'jackpotMini'
  | 'jackpotMinor'
  | 'jackpotMajor'
  | 'jackpotGrand'
  | 'gambleFlip'
  | 'gambleWin'
  | 'gambleLose'
  | 'buttonPress'
  | 'buttonToggle'
  | 'betChange'
  | 'error'
  | 'coinDrop'
  | 'gong'
  | 'bellHit';

/* ------------------------------------------------------------------ *
 * Preferences
 * ------------------------------------------------------------------ */

export interface Preferences {
  sound: boolean;
  music: boolean;
  /** Master level, 0..1. The mix is designed at 1 and there is no louder. */
  masterLevel: number;
  /** Effects level under the master, 0..1. */
  sfxLevel: number;
  /** Music level under the master, 0..1. */
  musicLevel: number;
  turbo: boolean;
  /** Skip the takeover screens; the meter still counts. */
  quickWins: boolean;
  /** Honour the OS setting; when true the machine drops most motion. */
  reducedMotion: boolean;
  /** Show the payline overlay while wins cycle. */
  showLines: boolean;
  /** Left-handed layout puts the spin button on the other side. */
  leftHanded: boolean;
  /**
   * ADDED. Minutes of play between reality checks. Optional because it was
   * added after the contract was published; treat an absent value as the
   * default in `engine/config.ts`.
   */
  realityCheckMinutes?: RealityCheckMinutes;
}

/* ------------------------------------------------------------------ *
 * The store
 * ------------------------------------------------------------------ */

export interface SlotsState {
  /* --- machine --- */
  phase: Phase;
  /** Bumped once per spin. Anything that must reset per spin keys off it. */
  spinToken: number;
  /** The window as currently drawn. Holds the previous board until a new one lands. */
  grid: Grid;
  /** Per-reel animation state, {@link REELS} long. */
  reels: ReelStatus[];
  /** Where each reel is landing this spin. */
  stops: number[];
  /** Which band the reels are showing. */
  strips: StripSet;
  /** The spin the machine is currently resolving, or the last one it resolved. */
  result: SpinResult | null;

  /* --- money --- */
  /** Cents. */
  bankroll: number;
  betIndex: number;
  betPerLine: number;
  totalBet: number;
  /** Cents won by the spin being presented. */
  win: number;
  /** The meter as the player sees it -- counts up, so it lags {@link win}. */
  meter: number;

  /* --- presentation --- */
  presentation: Presentation | null;
  highlight: Highlight | null;
  /** Cells to sit behind a dimming veil while a line is lit. */
  dimmed: Cell[];
  /** Transient banner text, e.g. "DRAGON RAGE". */
  banner: string | null;
  /** ADDED. The feature intro/outro card currently on screen. */
  featureCard: FeatureCard | null;

  /* --- features --- */
  free: FreeSpinsState | null;
  hold: HoldState | null;
  gamble: { stake: number; step: number; history: GambleResult[] } | null;
  /**
   * ADDED. True while the last win is eligible to be gambled and the machine
   * is sitting at IDLE waiting to be told. Whether a win qualifies is an engine
   * question (`canGamble`), so the answer is published rather than left for
   * each screen to re-derive and get subtly wrong.
   */
  canGamble: boolean;
  /** Orbs locked on the grid during the link. */
  orbs: Orb[];
  /** Jackpot won this session, latched for the celebration. */
  jackpotWon: JackpotId | null;

  /* --- session --- */
  seed: string;
  /**
   * ADDED. `Date.now()` when this session began, for the session clock. Moved
   * forward by the length of every pause, so `now - startedAt` is time played.
   */
  startedAt: number;
  /** ADDED. Set while the clock is stopped because the attract screen is up. */
  sessionPausedAt: number | null;
  /**
   * ADDED. The lifetime figures when this session began. `stats` is saved
   * between visits and the clock is not, so a reality check has to subtract
   * these or it would quote last week's losses against ten minutes of play.
   */
  sessionBase: { spins: number; wagered: number; won: number };
  /** ADDED. Milliseconds of play at which the last reality check was answered. */
  realityCheckFrom: number;
  /** ADDED. The check waiting for an answer. No spin starts while this is set. */
  realityCheck: RealityCheck | null;
  stats: SessionStats;
  history: HistoryEntry[];
  autoplay: AutoplayRun | null;
  /** ADDED. A quiet line for the marquee: why autoplay stopped. Lasts until the next spin. */
  notice: string | null;
  /** ADDED. What the last {@link SlotsState.recoverFromError} saved. Lasts until the next spin. */
  recovery: RecoveryReport | null;
  prefs: Preferences;
  /** Set when a spin cannot be paid for. */
  message: string | null;

  /* --- commands --- */
  spin: () => void;
  stopReels: () => void;
  setBetIndex: (index: number) => void;
  betUp: () => void;
  betDown: () => void;
  maxBet: () => void;
  /** Limits left out fall back to stopping on a BIG win and on any feature. */
  startAutoplay: (count: number, limits?: Partial<AutoplayLimits>) => void;
  stopAutoplay: () => void;
  buyFeature: (option: BuyOption) => void;
  /**
   * ADDED. Move an eligible win onto the cards. The original list had the two
   * calls that happen *inside* a gamble but no way to enter one.
   */
  startGamble: () => void;
  chooseGamble: (choice: GambleChoice) => void;
  collectGamble: () => void;
  /** Skip whatever celebration is on screen and settle it immediately. */
  skip: () => void;
  rebuy: () => void;
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  newSession: (seed?: string) => void;
  dismissMessage: () => void;
  /** ADDED. Open the reality check if one is due and the machine is at rest. */
  pollRealityCheck: () => void;
  /** ADDED. "Continue playing": close the check and start the next interval. */
  acknowledgeRealityCheck: () => void;
  /** ADDED. "Take a break": close the check, stop the clock and quiet the machine. */
  takeBreak: () => void;
  /** ADDED. Stop and restart the session clock around the attract screen. */
  pauseSession: () => void;
  resumeSession: () => void;
  /**
   * ADDED. Stop everything, bank whatever was honestly in play, and come to
   * rest. Safe at any moment, and calling it again returns the same report
   * without paying anything twice. Null when nothing was in play to save.
   */
  recoverFromError: () => RecoveryReport | null;
}
