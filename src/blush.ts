import type { Theme } from "@oh-my-pi/pi-tui/theme/contract";
import type { ForegroundKey } from "@oh-my-pi/pi-tui/theme/schema";
import { FACE_TOKENS, markdownLiteralRanges, tokenPattern } from "./yandere.ts";

const TONES: readonly ForegroundKey[] = ["accent", "mdLink", "mdCode", "mdListBullet", "mdHeading", "thinkingText"];
const CRIMSON: ForegroundKey = "mdListBullet";
const ROLEPLAY: ForegroundKey = "mdQuote";
const ACTION = /^＊/u;
const HOLLOW = /[◉⊙ˍ🔪]/u;
const KNIFE = "🔪";

const SYMBOLS = "♡♥❥❣✧☆★✿❀⋆";

const KNOWN = tokenPattern(
  [...FACE_TOKENS].filter((token) => !/^\p{Extended_Pictographic}+$/u.test(token) && ![...token].every((char) => SYMBOLS.includes(char))),
);
const FEATURES = "◕ᴗω▽◡•ᵔ˘≧≦˃˂・･︶﹏‿꒳ᗜﻌ∀ヮ´︿◉⊙ಠ︵□ᴥ＾｡⌒⩊ᵕ≖ˆ˶˵ᐛ⁀﹃ↀ✧♡♥ˍ✖‸";
const ARMS = String.raw`٩۶ヽﾉノづっ✧♡♥☆⌒ヾᕕᕗ\\/`;
const PAREN = String.raw`\((?=[^()\n]*[${FEATURES}])(?![^()\n]*(?:\p{L}\p{M}*){2})[^()\n\p{N}]{1,16}\)`;
const LENS = String.raw`【(?=[^【】\n]*[${FEATURES}])(?![^【】\n]*(?:\p{L}\p{M}*){2})[^【】\n\p{N}]{1,16}】`;
const FACE = String.raw`(?<![\p{L}\p{N}])[${ARMS}]{0,2}(?:${PAREN}|${LENS})[${ARMS}]{0,2}(?![\p{L}\p{N}])`;
const BLUSH = new RegExp(
  String.raw`＊[^＊\n]{1,160}＊|(?<![\p{L}\p{N}_])(?:${KNOWN})(?![\p{L}\p{N}_])|${FACE}|[${SYMBOLS}](?!\p{M}*\uFE0F)\p{M}*`,
  "gu",
);
export type Paint = (tone: ForegroundKey, text: string) => string;

function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function tone(text: string, match: string, end: number, ordinal: number): ForegroundKey {
  if (text.startsWith(KNIFE, end) || (!ACTION.test(match) && HOLLOW.test(match))) return CRIMSON;
  return ACTION.test(match) ? ROLEPLAY : TONES[(hash(match) + ordinal) % TONES.length]!;
}

export function blush(text: string, paint: Paint): string {
  let ordinal = 0;
  return text.replace(BLUSH, (match, offset: number) => paint(tone(text, match, offset + match.length, ordinal++), match));
}

/** {@link blush} for Markdown source: code, link destinations, HTML tags and URLs stay unpainted. */
export function blushMarkdown(text: string, paint: Paint): string {
  const literal = markdownLiteralRanges(text);
  let ordinal = 0;
  let at = 0;
  return text.replace(BLUSH, (match, offset: number) => {
    const end = offset + match.length;
    while (at < literal.length && literal[at]!.end <= offset) at++;
    if (at < literal.length && literal[at]!.start < end) return match;
    return paint(tone(text, match, end, ordinal++), match);
  });
}

export function themePaint(getTheme: () => Theme | undefined): Paint {
  return (tone, text) => {
    try {
      return getTheme()?.fg(tone, text) ?? text;
    } catch {
      return text;
    }
  };
}
