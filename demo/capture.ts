import { type ExtensionTheme, getThemeByName } from "@oh-my-pi/pi-coding-agent";
import { renderMarkdown } from "@oh-my-pi/pi-tui/text/markdown/index";
import { padTo, wrap } from "@oh-my-pi/pi-tui/text/width";
import { setCurrentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { bold, createTheme, inverse, strikethrough, underline } from "@oh-my-pi/pi-tui/theme/theme";
import { blushMarkdown, themePaint } from "../src/blush.ts";
import { createStatusCard, type YandereStatus } from "../src/status.ts";
import { tintTheme } from "../src/theme.ts";

type Frame = { key?: string | null; ms: number; lines: readonly string[] };

const transcripts = `${import.meta.dir}/transcripts`;
const captures = `${import.meta.dir}/captures`;
const THEME = "dark-sunset";

const theme = await getThemeByName(THEME);
if (!theme) throw new Error(`omp theme ${THEME} not found`);
if (theme.depth !== "truecolor") throw new Error("run with COLORTERM=truecolor so colors match the theme exactly");
const tinted = tintTheme(createTheme, theme);
setCurrentTheme(tinted);

const CHAT_WIDTH = 76;
const [prompt, plain, rewrite] = await Promise.all(["prompt.txt", "plain.txt", "rewrite.txt"].map(async (name) =>
  (await Bun.file(`${transcripts}/${name}`).text()).replace(/\r\n/g, "\n").trim()));
/** The user's prompt as omp draws it: a `userMessageBg` bubble, one cell of padding on every side. */
const bubble = (text: string): string[] =>
  ["", ...wrap(text, CHAT_WIDTH - 2).map((row) => ` ${tinted.fg("userMessageText", row)}`), ""]
    .map((row) => tinted.bg("userMessageBg", padTo(row, CHAT_WIDTH)));
const paint = themePaint(() => tinted);
const reply = (text: string) => renderMarkdown(blushMarkdown(text, paint), CHAT_WIDTH, { theme: tinted });
const chat: Frame[] = [{ ms: 600, lines: [] }];
for (let n = 8; n < prompt.length; n += 8) chat.push({ ms: 30, lines: bubble(prompt.slice(0, n)) });
const sent = bubble(prompt);
chat.push({ ms: 900, lines: sent });
for (let n = 6; n < plain.length + 6; n += 6) chat.push({ ms: 40, lines: [...sent, "", ...reply(plain.slice(0, n))] });
chat.at(-1)!.ms = 1400;
chat.push({ ms: 6000, lines: [...sent, "", ...reply(rewrite)] });
await Bun.write(`${captures}/chat.json`, `${JSON.stringify({ theme: THEME, width: CHAT_WIDTH, frames: chat }, null, 1)}\n`);

/** The theme as omp hands it to extension UI: methods bound to the theme, plus the attribute helpers. */
const HELPERS = new Map<PropertyKey, (text: string) => string>([
  ["bold", bold], ["underline", underline], ["strikethrough", strikethrough], ["inverse", inverse],
  ["italic", (text) => tinted.style("em", text)],
]);
const extensionTheme = new Proxy(tinted, {
  get(target, prop) {
    const helper = HELPERS.get(prop);
    if (helper) return helper;
    const value = Reflect.get(target, prop, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
}) as unknown as ExtensionTheme;

const DASH_WIDTH = 68;
const KEYS = { down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", tab: "\t" } as const;
const status: YandereStatus = {
  enabled: true, style: "rewrite", level: "obsessed", locale: "auto", colorsEnabled: true,
  rewrite: "available", display: "available", promptFallback: false,
};
const card = createStatusCard(status, extensionTheme, () => {}, () => {});
const script: [keyof typeof KEYS | null, number][] = [
  [null, 1600],
  ["down", 500], ["right", 1100], ["right", 1100], ["left", 700], ["left", 900],
  ["down", 500], ["right", 1600], ["left", 900], ["left", 900], ["left", 1400], ["right", 700], ["right", 700], ["right", 2000],
  ["down", 500], ["right", 700], ["right", 900],
  ["tab", 2600], ["tab", 700],
  ["down", 500], ["down", 2600],
];
const dashboard: Frame[] = script.map(([key, ms]) => {
  if (key) card.handleInput!(KEYS[key]);
  return { key, ms, lines: card.render(DASH_WIDTH) };
});
await Bun.write(`${captures}/dashboard.json`, `${JSON.stringify({ theme: THEME, width: DASH_WIDTH, frames: dashboard }, null, 1)}\n`);

/** omp's status-line brand while a turn runs: the activity frame (80 ms each) and the elapsed seconds, in `accent`. */
const FRAME_MS = 80;
const frames = tinted.symbols.activityFrames;
const stalker: Frame[] = [];
for (let tick = 0; tick < frames.length * 2; tick += 3) {
  const elapsed = tick * FRAME_MS;
  stalker.push({ ms: 3 * FRAME_MS, lines: [tinted.fg("accent", `${frames[tick % frames.length]} ${Math.floor(elapsed / 1000)}s`)] });
}
await Bun.write(`${captures}/stalker.json`, `${JSON.stringify({ theme: THEME, kind: "stalker", width: 40, frames: stalker }, null, 1)}\n`);
console.log(`captured ${chat.length} chat frames, ${dashboard.length} dashboard frames and ${stalker.length} stalker frames`);
