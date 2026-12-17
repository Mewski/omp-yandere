import { afterEach, describe, expect, test } from "bun:test";
import { getThemeByName } from "@oh-my-pi/pi-coding-agent";
import { DEFAULT_SPINNER_INTERVAL_MS } from "@oh-my-pi/pi-tui/term/paint";
import { stripEscapes } from "@oh-my-pi/pi-tui/text/ansi";
import { renderMarkdown } from "@oh-my-pi/pi-tui/text/markdown/index";
import { visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { currentTheme, setCurrentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { createTheme, type ResolvedTheme } from "@oh-my-pi/pi-tui/theme/theme";
import {
  STALKER_POSE_MS, STALKER_POSES, STALKER_POSES_BY_LEVEL, stalkerPoseAt, stalkerPoseMs, type ThemeHost, tintTheme, YamiKawaiiTheme,
} from "../src/theme.ts";
import { blush, blushMarkdown, type Paint, themePaint } from "../src/blush.ts";
import { DERE_LEVELS, yanderify } from "../src/yandere.ts";

const YANDERU = { level: "yanderu" } as const;

const bracket: Paint = (tone, text) => `[${tone}:${text}]`;
const spans = (out: string) => [...out.matchAll(/\[(\w+):([^\]]*)\]/g)].map((m) => [m[2]!, m[1]!] as const);
const painted = (text: string) => spans(blush(text, bracket)).map(([text]) => text);

const MARK = "\x1b[38;2;1;2;3m";
const ansiPaint: Paint = (_tone, text) => `${MARK}${text}\x1b[39m`;

const dark = (await getThemeByName("dark"))!;
const light = (await getThemeByName("light"))!;

const controllers: YamiKawaiiTheme[] = [];
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose();
  setCurrentTheme(dark);
});

/** The host's active theme over pi-tui's runtime signal, with listeners a test fires to simulate a host switch. */
function themeHost() {
  const listeners = new Set<() => void>();
  const host: ThemeHost = {
    current: currentTheme,
    set: setCurrentTheme,
    create: createTheme,
    onChange: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  const controller = new YamiKawaiiTheme(host);
  controllers.push(controller);
  const publish = (theme: ResolvedTheme) => {
    setCurrentTheme(theme);
    for (const listener of [...listeners]) listener();
  };
  return { controller, listeners, publish };
}

describe("blush", () => {
  test("paints phrases, faces and symbols as one tone each", () => {
    const source = "Senpai~ ehehe~ ♡ (◕ᴗ◕✿) ☆ I'm always watching~ ♡";
    const out = blush(source, bracket);
    expect(painted(source)).toEqual(["Senpai~", "ehehe~ ♡", "(◕ᴗ◕✿)", "☆", "I'm always watching~ ♡"]);
    expect(out.replace(/\[\w+:([^\]]*)\]/g, "$1")).toBe(source);
  });

  test("paints unlisted kaomoji and known ASCII emoticons at word edges", () => {
    expect(painted("done ʕ•ᴥ•ʔ nope, but (｡◕‿◕｡) yes ^^ <3 :)")).toEqual(["(｡◕‿◕｡)", "^^", "<3", ":)"]);
    expect(painted("fixed it (ﾉ◕ヮ◕)ﾉ")).toEqual(["(ﾉ◕ヮ◕)ﾉ"]);
    expect(painted("yay ヽ(・∀・)ﾉ done")).toEqual(["ヽ(・∀・)ﾉ"]);
  });

  test("leaves prose, math, numbers and look-alikes plain", () => {
    for (const text of [
      "a:) ratio", "ehehe~xyz", "(şimdi)", "(≥ 3)", "(see “docs”)", "x^^y", "こんにちは (テスト)",
      "(x−y)", "(a—b)", "ş(a…)ı", "ş(◕‿◕)ı", "❤️ ♥️ ♡️", "♡\u0301\uFE0F", "☆\u0301\uFE0F",
    ]) {
      expect(painted(text)).toEqual([]);
    }
  });

  test("keeps combining marks with the symbol they decorate", () => {
    expect(painted("wish ☆\u0301 granted")).toEqual(["☆\u0301"]);
  });

  test("hollow-eyed and knife faces stay crimson while hearts keep rotating", () => {
    const source = "(◉‿◉) ♡ (⊙ˍ⊙) ♡ (•‿•)🔪 ♡ 【◉ˍ◉】 ♡";
    const tones = spans(blush(source, bracket));
    expect(tones.filter(([text]) => text !== "♡")).toEqual([
      ["(◉‿◉)", "mdListBullet"], ["(⊙ˍ⊙)", "mdListBullet"], ["(•‿•)", "mdListBullet"], ["【◉ˍ◉】", "mdListBullet"],
    ]);
    expect(new Set(tones.filter(([text]) => text === "♡").map(([, tone]) => tone)).size).toBeGreaterThan(1);
    expect(spans(blush("(•‿•) hi", bracket))).not.toEqual([["(•‿•)", "mdListBullet"]]);
    expect(painted("【注意】 and 【docs】")).toEqual([]);
  });

  test("roleplay actions take one soft tone of their own, apart from the faces and hearts around them", () => {
    const source = "＊twirls the knife＊ hi ♡ (◉‿◉) ＊kisses your cheek softly＊ ♡ *real italics*";
    const tones = spans(blush(source, bracket));
    expect(tones.filter(([text]) => text.startsWith("＊"))).toEqual([["＊twirls the knife＊", "mdQuote"], ["＊kisses your cheek softly＊", "mdQuote"]]);
    expect(tones.find(([text]) => text === "(◉‿◉)")).toEqual(["(◉‿◉)", "mdListBullet"]);
    expect(painted(source)).not.toContain("*real italics*");
  });

  test("is deterministic and never changes visible text", () => {
    const text = yanderify("This is really nice. That was a lovely fix. The tests all pass now!", YANDERU);
    expect(blush(text, bracket)).toBe(blush(text, bracket));
    expect(blush(text, ansiPaint).replaceAll(MARK, "").replaceAll("\x1b[39m", "")).toBe(text);
  });
});

describe("blushMarkdown", () => {
  const literals = [
    "`ehehe~ ♡ (◕ᴗ◕✿)`",
    "](https://example.com/ehehe~♡)",
    "https://example.com/♡/ehehe~",
    "```\nehehe~ ♡ (◕ᴗ◕✿)\n```",
    "    ehehe~ ♡ indented (◕ᴗ◕✿)",
  ];
  const source = [
    `Senpai~ ♡ said ${literals[0]} softly`,
    "> quoted ＊hugs you＊ (◕ᴗ◕✿)",
    `- listed ehehe~ and [a link ♡${literals[1]} then ${literals[2]} ok`,
    "",
    literals[3],
    "",
    literals[4],
    "",
  ].join("\n");

  test("paints prose in paragraphs, quotes, lists and link labels but leaves code, link destinations and URLs byte-identical", () => {
    const out = blushMarkdown(source, bracket);
    expect(spans(out)).toEqual([
      ["Senpai~", expect.any(String)], ["♡", expect.any(String)],
      ["＊hugs you＊", "mdQuote"], ["(◕ᴗ◕✿)", expect.any(String)],
      ["ehehe~", expect.any(String)], ["♡", expect.any(String)],
    ]);
    for (const literal of literals) expect(out).toContain(literal);
    expect(out.replace(/\[\w+:([^\]]*)\]/g, "$1")).toBe(source);
  });

  test("blushes exactly what blush would for plain prose", () => {
    const prose = "Senpai~ ehehe~ ♡ (◕ᴗ◕✿) ＊twirls the knife＊ (◉‿◉) ☆";
    expect(blushMarkdown(prose, bracket)).toBe(blush(prose, bracket));
  });

  test("rendered Markdown keeps the plain text and re-opens the enclosing heading and quote colors after a painted span", () => {
    const theme = tintTheme(createTheme, dark);
    const paint = themePaint(() => theme);
    const markdown = `# Senpai~ ehehe~ ♡ hi there\n\n> quote ♡ after\n\n${source}`;
    const blushed = blushMarkdown(markdown, paint);
    for (const width of [24, 40, 80]) {
      const plain = renderMarkdown(markdown, width, { theme });
      const rows = renderMarkdown(blushed, width, { theme });
      expect(rows.map(stripEscapes)).toEqual(plain.map(stripEscapes));
      expect(rows.every((row) => visibleWidth(row) <= width)).toBe(true);
      expect(rows).not.toEqual(plain);
    }
    const rows = renderMarkdown(blushed, 80, { theme });
    const heading = rows.find((row) => stripEscapes(row).includes("Senpai~"))!;
    const quote = rows.find((row) => stripEscapes(row).includes("quote ♡ after"))!;
    const headingColor = /^\x1b\[38;[\d;]+m/.exec(heading)![0];
    expect(heading).toContain(`♡\x1b[39m${headingColor} hi there`);
    expect(quote).toContain(`♡\x1b[39m${theme.fgSgr("mdQuote")} after`);
  });
});

describe("tintTheme", () => {
  test("paints the yami-kawaii palette but keeps the base's symbols, unpainted colors, depth and options, never touching the base", () => {
    const base = createTheme(
      { ...dark.json, symbols: { preset: "ascii", overrides: { "nav.cursor": "»" }, spinnerFrames: { status: ["s1", "s2"], activity: ["a", "b"] } } },
      { depth: "256", italics: false },
    );
    const json = JSON.stringify(base.json);
    const before = { accent: base.hex("accent"), heading: base.hex("mdHeading"), error: base.fg("error", "x"), bubble: base.hex("userMessageBg") };
    const tinted = tintTheme(createTheme, base, "clingy");

    expect(tinted).not.toBe(base);
    expect(tinted.hex("accent")).toBe("#ff4f8b");
    expect(tinted.hex("mdHeading")).toBe("#ff6fa3");
    expect(tinted.hex("userMessageBg")).toBe("#2b0f1c");
    expect(tinted.fg("error", "x")).toBe(before.error);
    expect(tinted.hex("success")).toBe(base.hex("success"));
    expect(tinted.depth).toBe("256");
    expect(tinted.italics).toBe(false);
    expect(tinted.dark).toBe(true);

    expect(tinted.symbols.preset).toBe("ascii");
    expect(tinted.symbols.symbol("nav.cursor")).toBe("»");
    expect(tinted.symbols.icon("warning")).toBe(base.symbols.icon("warning"));
    expect(tinted.symbols.langIcon("ts")).toBe(base.symbols.langIcon("ts"));
    expect(tinted.symbols.box).toEqual(base.symbols.box);
    expect(tinted.symbols.spinnerFrames).toEqual(["s1", "s2"]);
    expect(stalkerPoseAt(tinted, 0)).toBe(STALKER_POSES_BY_LEVEL.clingy[0]);

    expect(base.hex("accent")).toBe(before.accent);
    expect(base.hex("mdHeading")).toBe(before.heading);
    expect(base.hex("userMessageBg")).toBe(before.bubble);
    expect(base.symbols.activityFrames).toEqual(["a", "b"]);
    expect(stalkerPoseAt(base, 0)).toBeUndefined();
    expect(JSON.stringify(base.json)).toBe(json);
  });

  test("light themes get the light palette", () => {
    const tinted = tintTheme(createTheme, light);
    expect(tinted.dark).toBe(false);
    expect(tinted.hex("mdHeading")).toBe("#ad1457");
    expect(light.hex("mdHeading")).not.toBe("#ad1457");
  });
});

describe("stalker", () => {
  test("every pose of every level has the same width and no control characters", () => {
    expect(Object.keys(STALKER_POSES_BY_LEVEL)).toEqual([...DERE_LEVELS]);
    for (const level of DERE_LEVELS) {
      const poses = STALKER_POSES_BY_LEVEL[level];
      expect({ level, widths: [...new Set(poses.map(visibleWidth))] }).toEqual({ level, widths: [11] });
      expect(new Set(poses).size).toBeGreaterThan(1);
      expect(poses.every((pose) => !/\p{Cc}/u.test(pose))).toBe(true);
    }
  });

  test("the tinted spinner shows each level's poses in order, one pose per stalkerPoseMs at the host's frame rate", () => {
    for (const level of DERE_LEVELS) {
      const theme = tintTheme(createTheme, dark, level);
      const frames = theme.symbols.activityFrames;
      const poses = STALKER_POSES_BY_LEVEL[level];
      const ms = stalkerPoseMs(level);
      expect(frames.length * DEFAULT_SPINNER_INTERVAL_MS).toBe(poses.length * ms);
      for (let at = 0; at < 2 * poses.length * ms; at += DEFAULT_SPINNER_INTERVAL_MS) {
        const pose = poses[Math.floor(at / ms) % poses.length];
        expect(frames[(at / DEFAULT_SPINNER_INTERVAL_MS) % frames.length]).toBe(pose);
        expect(stalkerPoseAt(theme, at)).toBe(pose);
      }
      expect(theme.symbols.spinnerFrames).toEqual(dark.symbols.spinnerFrames);
    }
    expect(stalkerPoseAt(dark, 0)).toBeUndefined();
    expect(stalkerPoseAt(undefined, 0)).toBeUndefined();
  });

  test("the stalker creeps faster as the level rises, and obsessed is the default", () => {
    const periods = DERE_LEVELS.map(stalkerPoseMs);
    expect(periods).toEqual([...periods].sort((a, b) => b - a));
    expect(stalkerPoseMs("obsessed")).toBeLessThan(stalkerPoseMs("clingy"));
    expect(stalkerPoseMs("yanderu")).toBeLessThan(stalkerPoseMs("obsessed"));
    expect(STALKER_POSE_MS).toBe(stalkerPoseMs("obsessed"));
    expect(STALKER_POSES).toBe(STALKER_POSES_BY_LEVEL.obsessed);
    expect(stalkerPoseAt(tintTheme(createTheme, dark), 0)).toBe(STALKER_POSES_BY_LEVEL.obsessed[0]);
  });
});

describe("YamiKawaiiTheme", () => {
  test("follows host theme switches and level changes, then restores the exact base", () => {
    const { controller, listeners, publish } = themeHost();
    const darkHeading = dark.hex("mdHeading");
    controller.enable("dere");
    const tinted = currentTheme();
    expect(tinted).not.toBe(dark);
    expect(tinted.hex("mdHeading")).toBe("#ff6fa3");
    expect(stalkerPoseAt(tinted, 0)).toBe(STALKER_POSES_BY_LEVEL.dere[0]);
    controller.enable("dere");
    expect(currentTheme()).toBe(tinted);
    expect(listeners.size).toBe(1);

    publish(light);
    expect(currentTheme()).not.toBe(light);
    expect(currentTheme().dark).toBe(false);
    expect(currentTheme().hex("mdHeading")).toBe("#ad1457");
    expect(stalkerPoseAt(currentTheme(), 0)).toBe(STALKER_POSES_BY_LEVEL.dere[0]);

    controller.enable("yanderu");
    const yanderu = currentTheme();
    expect(yanderu.hex("mdHeading")).toBe("#ad1457");
    expect(stalkerPoseAt(yanderu, 0)).toBe(STALKER_POSES_BY_LEVEL.yanderu[0]);
    for (const listener of [...listeners]) listener();
    expect(currentTheme()).toBe(yanderu);

    controller.disable();
    expect(currentTheme()).toBe(light);
    expect(listeners.size).toBe(0);
    publish(dark);
    expect(currentTheme()).toBe(dark);
    expect(dark.hex("mdHeading")).toBe(darkHeading);
    expect(stalkerPoseAt(dark, 0)).toBeUndefined();
    expect(stalkerPoseAt(light, 0)).toBeUndefined();
  });

  test("re-enabling after the host replaced the tint with an unrelated theme tints that theme", () => {
    const { controller, publish } = themeHost();
    controller.enable("clingy");
    controller.disable();
    publish(light);
    controller.enable("clingy");
    expect(currentTheme().hex("mdHeading")).toBe("#ad1457");
    controller.dispose();
    expect(currentTheme()).toBe(light);
  });

  test("enabling a second instance disposes its predecessor and tints the original base, never a tint", () => {
    const first = themeHost();
    const second = themeHost();
    first.controller.enable("dere");
    second.controller.enable("yanderu");
    expect(first.listeners.size).toBe(0);
    expect(second.listeners.size).toBe(1);
    const tinted = currentTheme();
    expect(tinted).not.toBe(dark);
    expect(stalkerPoseAt(tinted, 0)).toBe(STALKER_POSES_BY_LEVEL.yanderu[0]);
    expect(tinted.hex("mdHeading")).toBe("#ff6fa3");

    second.publish(light);
    expect(currentTheme().hex("mdHeading")).toBe("#ad1457");
    expect(stalkerPoseAt(currentTheme(), 0)).toBe(STALKER_POSES_BY_LEVEL.yanderu[0]);

    second.controller.dispose();
    expect(currentTheme()).toBe(light);
  });

  test("a replaced instance disposed late (an extension reload) keeps its successor's tint", () => {
    const first = themeHost();
    const second = themeHost();
    first.controller.enable("obsessed");
    second.controller.enable("yanderu");
    const tinted = currentTheme();
    first.controller.dispose();
    expect(currentTheme()).toBe(tinted);
    second.controller.dispose();
    expect(currentTheme()).toBe(dark);
  });
});
