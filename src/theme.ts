import type { SymbolSet, Theme } from "@oh-my-pi/pi-tui/theme/contract";
import type { BackgroundKey, ForegroundKey, ThemeJson } from "@oh-my-pi/pi-tui/theme/schema";
import type { ResolvedTheme, ThemeOptions } from "@oh-my-pi/pi-tui/theme/theme";
import type { DereLevel } from "./yandere.ts";

type Palette = { fg: Partial<Record<ForegroundKey, string>>; bg: Partial<Record<BackgroundKey, string>> };

const DARK_PALETTE: Palette = {
  fg: {
    accent: "#ff4f8b", border: "#8a3a5c", borderAccent: "#ff4f8b", thinkingText: "#c8a2b8",
    mdHeading: "#ff6fa3", mdLink: "#d68cff", mdLinkUrl: "#a774c4", mdCode: "#ffc2d6",
    mdCodeBlockBorder: "#8a3a5c", mdQuote: "#ffb3cb", mdQuoteBorder: "#d81b60", mdHr: "#8a3a5c",
    mdListBullet: "#ff2e63",
  },
  bg: { userMessageBg: "#2b0f1c" },
};

const LIGHT_PALETTE: Palette = {
  fg: {
    accent: "#c2185b", border: "#a0527a", borderAccent: "#c2185b", thinkingText: "#7d4a66",
    mdHeading: "#ad1457", mdLink: "#8e24aa", mdLinkUrl: "#7b5a8c", mdCode: "#9c1d50",
    mdCodeBlockBorder: "#a0527a", mdQuote: "#880e4f", mdQuoteBorder: "#c2185b", mdHr: "#a0527a",
    mdListBullet: "#d50032",
  },
  bg: { userMessageBg: "#fde4ee" },
};

const SHY_POSES = [
  "┬┴┬┴┤･ω･)ﾉ♡", "┬┴┬┴┤･ω･)ﾉ♥", "┬┴┬┴┤･ω･)ﾉ♡", "┬┴┬┴┤･ω･)  ",
  "┬┴┬┴┤ω･)   ", "┬┴┬┴┤･)    ", "┬┴┬┴┤      ", "┬┴┬┴┤･)    ",
  "┬┴┬┴┤ω･)   ", "┬┴┬┴┤･ω･)  ", "┬┴┬┴┤･ω･)ﾉ ",
];
export const STALKER_POSES_BY_LEVEL: Readonly<Record<DereLevel, readonly string[]>> = {
  dere: SHY_POSES,
  clingy: SHY_POSES,
  obsessed: [
    "┬┴┬┴┤◉ˍ◉)ﾉ♡", "┬┴┬┴┤◉ˍ◉)ﾉ♥", "┬┴┬┴┤◉ˍ◉)  ", "┬┴┬┴┤ˍ◉)   ",
    "┬┴┬┴┤◉)    ", "┬┴┬┴┤      ", "┬┴┬┴┤◉)    ", "┬┴┬┴┤◉‿◉)🔪",
  ],
  yanderu: [
    "┬┴┬┴(◉‿◉)🔪", "┬┴┬┴(◉ˍ◉)🔪", "┬┴┬┴(◉‿◉)🔪", "┬┴┬┴(◉ˍ◉)🔪",
    "┬┴┬(◉‿◉)ﾉ♥ ", "┬┴┬(◉‿◉)ﾉ♥ ", "┬┴┬┴┤◉ˍ◉)ﾉ♥", "┬┴┬┴┤◉ˍ◉)ﾉ♥",
    "┬┴┬┴┤ˍ◉)   ", "┬┴┬┴┤      ", "┬┴┬┴┤      ", "┬┴┬┴┤◉)    ",
  ],
};
const STALKER_TICKS: Readonly<Record<DereLevel, number>> = { dere: 3, clingy: 3, obsessed: 2, yanderu: 1 };

export function stalkerPoseMs(level: DereLevel): number {
  return 80 * STALKER_TICKS[level];
}

const STALKER_FRAMES = new Map<DereLevel, string[]>();
const STALKER_BY_FRAMES = new Map<readonly string[], { poses: readonly string[]; ms: number }>();
for (const [level, poses] of Object.entries(STALKER_POSES_BY_LEVEL) as [DereLevel, readonly string[]][]) {
  const frames = poses.flatMap((pose) => Array<string>(STALKER_TICKS[level]).fill(pose));
  STALKER_FRAMES.set(level, frames);
  STALKER_BY_FRAMES.set(frames, { poses, ms: stalkerPoseMs(level) });
}

export const STALKER_POSES = STALKER_POSES_BY_LEVEL.obsessed;
export const STALKER_POSE_MS = stalkerPoseMs("obsessed");

export function stalkerPoseAt(theme: Theme | undefined, now: number): string | undefined {
  const stalker = theme && STALKER_BY_FRAMES.get(theme.symbols.activityFrames);
  if (!stalker) return undefined;
  return stalker.poses[Math.floor(now / stalker.ms) % stalker.poses.length];
}

const CURLY_UNDERLINE = "\x1b[4:3m";

/** `symbols` with other activity frames; every other glyph, method and getter answers from `symbols` itself. */
function withActivityFrames(symbols: SymbolSet, frames: readonly string[]): SymbolSet {
  const derived = Object.create(symbols) as Record<string, unknown>;
  for (let proto = Object.getPrototypeOf(symbols); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === "constructor" || Object.hasOwn(derived, name)) continue;
      const { value, get } = Object.getOwnPropertyDescriptor(proto, name)!;
      if (get) Object.defineProperty(derived, name, { get: () => get.call(symbols), enumerable: false });
      else if (typeof value === "function") derived[name] = value.bind(symbols);
    }
  }
  derived.activityFrames = frames;
  return derived as unknown as SymbolSet;
}

export type CreateTheme = (json: ThemeJson, options?: ThemeOptions) => ResolvedTheme;

/** `base` with the yami-kawaii palette and the stalker as its activity spinner; `base` itself is never changed. */
export function tintTheme(createTheme: CreateTheme, base: ResolvedTheme, level: DereLevel = "obsessed", colorBlindMode = false): ResolvedTheme {
  const palette = base.dark ? DARK_PALETTE : LIGHT_PALETTE;
  const tinted = createTheme(
    { ...base.json, colors: { ...base.json.colors, ...palette.fg, ...palette.bg } },
    {
      depth: base.depth,
      italics: base.italics,
      symbolPreset: base.symbols.preset,
      colorBlindMode,
      styledUnderlines: base.style("typo", " ").includes(CURLY_UNDERLINE),
    },
  );
  Object.defineProperty(tinted, "symbols", {
    value: withActivityFrames(base.symbols, STALKER_FRAMES.get(level)!),
    configurable: true, enumerable: true, writable: false,
  });
  return tinted;
}

/** The host's active theme, as `@oh-my-pi/pi-tui/theme/runtime` and the theme service publish it. */
export type ThemeHost = {
  current(): ResolvedTheme;
  set(theme: ResolvedTheme): void;
  create: CreateTheme;
  /** Called after the host publishes another theme (switch, preview, terminal appearance, file reload). */
  onChange?(listener: () => void): () => void;
  colorBlindMode?(): boolean;
};

type Tint = { base: ResolvedTheme; level: DereLevel };
const ACTIVE = Symbol.for("omp-yandere.theme");
const TINTS = Symbol.for("omp-yandere.theme.tints");
type Registry = { [ACTIVE]?: YamiKawaiiTheme; [TINTS]?: WeakMap<ResolvedTheme, Tint> };
const registry = globalThis as Registry;
const tints = registry[TINTS] ??= new WeakMap();

export class YamiKawaiiTheme {
  readonly #host: ThemeHost;
  #level: DereLevel | undefined;
  #unsubscribe: (() => void) | undefined;

  constructor(host: ThemeHost) {
    this.#host = host;
  }

  enable(level: DereLevel = "obsessed"): void {
    if (registry[ACTIVE] !== this) {
      registry[ACTIVE]?.dispose();
      registry[ACTIVE] = this;
    }
    this.#level = level;
    this.#unsubscribe ??= this.#host.onChange?.(() => this.#follow()) ?? (() => {});
    this.#follow();
  }

  disable(): void {
    this.dispose();
  }

  dispose(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#level = undefined;
    // A replaced instance (an extension reload) must not strip its successor's tint.
    if (registry[ACTIVE] && registry[ACTIVE] !== this) return;
    delete registry[ACTIVE];
    const base = tints.get(this.#host.current())?.base;
    if (base) this.#host.set(base);
  }

  #follow(): void {
    const level = this.#level;
    if (!level) return;
    const current = this.#host.current();
    const tint = tints.get(current);
    if (tint?.level === level) return;
    const base = tint?.base ?? current;
    let tinted: ResolvedTheme;
    try {
      tinted = tintTheme(this.#host.create, base, level, this.#host.colorBlindMode?.() ?? false);
    } catch {
      return;
    }
    tints.set(tinted, { base, level });
    this.#host.set(tinted);
  }
}
