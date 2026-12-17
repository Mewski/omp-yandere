import * as fs from "node:fs/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { getThemeByName, type AssistantTextRenderContext, type ExtensionCustomFactory, type ExtensionCustomOptions, type ExtensionRows, type ExtensionTheme } from "@oh-my-pi/pi-coding-agent";
import { stripEscapes } from "@oh-my-pi/pi-tui/text/ansi";
import { visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { bold, createTheme, type ResolvedTheme } from "@oh-my-pi/pi-tui/theme/theme";
import { currentTheme, setCurrentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import yandereExtension from "../src/index.ts";
import { createStatusCard, RENDERER_SETTING } from "../src/status.ts";
import { tintTheme } from "../src/theme.ts";
import { DERE_LEVELS, type DereLevel, yanderify, yanderifyMarkdownProse, yanderifyProse } from "../src/yandere.ts";

type Handler = (...args: unknown[]) => unknown;
type Command = (args: string, ctx: unknown) => Promise<void>;
type Renderer = (ctx: AssistantTextRenderContext) => string | undefined;
let dir: string;
let dark: ResolvedTheme;
let theme: ExtensionTheme;
let shutdown: (() => unknown) | undefined;
let restoreWriteSpy: (() => void) | undefined;

/** omp's facade: the resolved theme's methods bound to it plus the attribute helpers. */
function facade(resolved: ResolvedTheme): ExtensionTheme {
  return new Proxy(resolved, {
    get: (target, key) => {
      if (key === "bold") return bold;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as ExtensionTheme;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "omp-yandere-status-"));
  dark = (await getThemeByName("dark"))!;
  setCurrentTheme(dark);
  theme = facade(dark);
});
afterEach(async () => {
  restoreWriteSpy?.();
  restoreWriteSpy = undefined;
  await shutdown?.();
  shutdown = undefined;
  setCurrentTheme(dark);
  await rm(dir, { recursive: true, force: true });
});

function fixture(withRenderer = true) {
  const handlers: Record<string, Handler> = {};
  let command!: Command;
  let renderer: Renderer | undefined;
  const mutations: string[] = [];
  const history = [{ role: "assistant", content: [{ type: "text", text: "really lovely `raw_history`" }] }];
  const notices: string[] = [];
  let component!: ExtensionRows;
  let options: ExtensionCustomOptions | undefined;
  let closeCount = 0;
  let onOpen = () => {};
  let renderCount = 0;
  const custom = <T>(factory: ExtensionCustomFactory<T>, customOptions?: ExtensionCustomOptions) => {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    options = customOptions;
    const host = { requestRender() { renderCount++; }, size: () => ({ columns: 80, rows: 24 }), suspend() {} };
    Promise.resolve(factory(host as never, theme, {} as never, (value) => {
      closeCount++;
      resolve(value);
    })).then((result) => {
      component = result as ExtensionRows;
      onOpen();
    }, reject);
    return promise;
  };
  const ui = {
    notify(message: string) { notices.push(message); },
    custom,
    get theme() { return theme; },
    setStatus() { mutations.push("setStatus"); },
  };
  yandereExtension({
    pi: {
      getAgentDir: () => dir,
      onThemeChange: () => () => {},
      getThemePreferences: () => ({ colorBlindMode: false }),
    },
    registerCommand(_name: string, registration: { handler: Command }) { command = registration.handler; },
    on(name: string, handler: Handler) { handlers[name] = handler; },
    sendMessage() { mutations.push("sendMessage"); },
    sendUserMessage() { mutations.push("sendUserMessage"); },
    appendEntry() { mutations.push("appendEntry"); },
    ...(withRenderer ? { registerAssistantTextRenderer(next: Renderer) { renderer = next; } } : {}),
  } as never);
  shutdown = () => handlers.session_shutdown?.({}, {});
  return {
    command, handlers, notices, ui, history, mutations,
    render(text: string) {
      return renderer!({ message: { role: "assistant", content: [{ type: "text", text }] }, contentIndex: 0, text, streaming: false } as never);
    },
    get closes() { return closeCount; },
    get renders() { return renderCount; },
    get options() { return options; },
    async status(mode = "tui", args = "status") {
      const { promise: opened, resolve: open } = Promise.withResolvers<void>();
      onOpen = open;
      const finished = command(args, { mode, ui, sessionManager: { getBranch: () => history } });
      await opened;
      return { component, finished };
    },
  };
}

function content(component: ExtensionRows, width = 80): string {
  return component.render(width).map(stripEscapes).join("\n");
}

function press(component: ExtensionRows, ...keys: string[]) {
  for (const key of keys) component.handleInput?.(key);
}

function flattened(component: ExtensionRows, width: number): string {
  return content(component, width).replace(/[│\s]/g, "");
}

const sample = "You did really good work together with me. Merhaba, bugün beraber çalışalım. Keep `raw_code` unchanged.";

describe("/yandere status dashboard", () => {
  test("bare /yandere opens controls; dere saves, reloads and cancels without toggling", async () => {
    const app = fixture();
    const first = await app.status("tui", "");
    press(first.component, "\u001b[B", "\u001b[B", "\u001b[D", "\u001b[D");
    press(first.component, "\u001b[B", "\u001b[B", "\u001b[B", "\r");
    await first.finished;
    const path = join(dir, "omp-yandere.json");
    expect(await Bun.file(path).json()).toEqual({
      enabled: true, colors: false, style: "rewrite", level: "dere", locale: "auto",
    });
    const reopened = await app.status("tui", " ");
    press(reopened.component, " ", "\u001b");
    await reopened.finished;
    expect((await Bun.file(path).json()).enabled).toBe(true);
    const reloaded = await fixture().status("tui", "");
    expect(content(reloaded.component)).toContain("[ dere ]");
    press(reloaded.component, "\u001b");
    await reloaded.finished;
    expect(app.notices).toEqual([]);
  });
  test("reset is draft-only until Save and Escape preserves the saved settings", async () => {
    const path = join(dir, "omp-yandere.json");
    const saved = { enabled: false, colors: true, style: "display", level: "yanderu", locale: "tr" };
    await writeFile(path, JSON.stringify(saved));
    const app = fixture();
    const first = await app.status();
    press(first.component, "\u001b[A", "\r", "\u001b");
    await first.finished;
    expect(await Bun.file(path).json()).toEqual(saved);
    const second = await app.status();
    press(second.component, "\u001b[A", " ", "\u001b[A", "\r");
    await second.finished;
    expect(await Bun.file(path).json()).toEqual({ enabled: true, colors: false, style: "rewrite", level: "obsessed", locale: "auto" });
  });
  test("actual custom factory returns grouped, themed, width-safe controls and compatibility tabs", async () => {
    const app = fixture();
    const { component, finished } = await app.status();
    expect(app.options).toEqual({ overlay: true });
    expect(component.render(0)).toEqual([]);
    expect(component.render(-1)).toEqual([]);
    for (const width of [1, 2, 3, 4, 12, 24, 48, 80]) {
      const lines = component.render(width);
      expect(lines.length).toBeGreaterThan(10);
      expect(lines.every((line) => visibleWidth(line) === Math.min(width, 68))).toBe(true);
      if (width >= 4) {
        expect(stripEscapes(lines[0]!)).toMatch(/^╭─+╮$/);
        expect(stripEscapes(lines.at(-1)!)).toMatch(/^╰─+╯$/);
      }
    }
    const controls = component.render(80).join("\n");
    expect(controls).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ Controls ]"))));
    expect(controls).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ obsessed ]"))));
    expect(content(component)).toContain("Yandere settings");
    expect(content(component)).toContain("Obsession");
    expect(content(component)).toContain("Yami colors");
    expect(content(component)).toContain("♥♥♡");
    expect(content(component)).not.toContain("Observed capabilities");

    press(component, "\t");
    expect(content(component)).toContain("Observed capabilities");
    for (const width of [12, 24, 48, 80]) {
      expect(component.render(width).every((line) => visibleWidth(line) === Math.min(width, 68))).toBe(true);
    }
    expect(app.notices).toEqual([]);
    press(component, "\u001b");
    await finished;
  });

  test("focus wraps; navigation and tabs never edit or save; compatibility ignores editing keys", async () => {
    const app = fixture();
    const { component, finished } = await app.status();
    press(component, "\u001b[A");
    press(component, " ", "\u001b[C", "\u001b[D");
    expect(content(component)).toContain("Draft unchanged");
    expect(app.closes).toBe(0);
    press(component, "\u001b[B", "\u001b[B");
    expect(content(component)).toContain("› Style");
    press(component, "\t");
    const compatibility = component.render(80);
    press(component, "\u001b[A", "\u001b[B", "\u001b[C", "\u001b[D", "\r", " ");
    expect(component.render(80)).toEqual(compatibility);
    press(component, "\u001b[9u");
    expect(content(component)).toContain("› Style");
    expect(content(component)).toContain("Draft unchanged");
    expect(app.mutations).toEqual([]);
    expect(await Bun.file(join(dir, "omp-yandere.json")).exists()).toBe(false);
    press(component, "\u001b");
    await finished;
  });

  test("switches, preset chips and meter edit only the focused draft using arrows, Enter and Space", async () => {
    const app = fixture();
    const { component, finished } = await app.status();
    press(component, "\r");
    expect(content(component)).toContain("[OFF]");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ OFF ● ]"))));
    expect(content(component)).toContain("1 unsaved change");
    press(component, " ");
    expect(content(component)).toContain("Draft unchanged");
    press(component, "\u001b[B", "\u001b[D");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ display ]"))));
    expect(content(component)).toContain("prose only · experimental");
    press(component, "\u001b[C", "\r");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ prompt ]"))));
    expect(content(component)).toContain("approximation");
    press(component, "\u001b[B", "\u001b[D");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ clingy ]"))));
    expect(content(component)).toContain("♥♡♡");
    press(component, "\u001b[D");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ dere ]"))));
    expect(content(component)).toContain("♡♡♡");
    press(component, "\u001b[D");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ yanderu ]"))));
    expect(content(component)).toContain("♥♥♥");
    press(component, "\u001b[B", " ");
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ en ]"))));
    press(component, "\u001b[B", "\u001b[32u");
    expect(content(component)).toContain("4 unsaved changes");
    expect(app.closes).toBe(0);
    expect(app.mutations).toEqual([]);
    expect(await Bun.file(join(dir, "omp-yandere.json")).exists()).toBe(false);
    press(component, "\u001b");
    await finished;
  });

  for (const key of ["\u001b", "\u001b[27u"]) {
    test(`Escape cancels an edited draft without any mutation (${JSON.stringify(key)})`, async () => {
      const path = join(dir, "omp-yandere.json");
      const saved = '{ "enabled": true, "colors": false, "style": "rewrite", "level": "obsessed", "locale": "auto", "future": 7 }\n';
      await writeFile(path, saved);
      const app = fixture();
      const originalHistory = structuredClone(app.history);
      const { component, finished } = await app.status();
      press(component, " ", "\u001b[B", "\u001b[C", "\u001b[B", "\u001b[C", "\u001b[B", "\u001b[C", "\u001b[B", " ", "\u001b[B");
      expect(content(component)).toContain("5 unsaved changes");
      component.render(24);
      press(component, key, "\r", "\u001b[13u");
      await finished;
      expect(app.closes).toBe(1);
      expect(await readFile(path, "utf8")).toBe(saved);
      expect(app.history).toEqual(originalHistory);
      expect(app.mutations).toEqual([]);
      const input = { systemPrompt: ["base policy"] };
      const result = await app.handlers.before_agent_start(input, { agent: { kind: "main" } }) as { systemPrompt: string[] };
      expect(result.systemPrompt).toHaveLength(2);
      expect(input.systemPrompt).toEqual(["base policy"]);
    });
  }

  test("unknown and modified keys do not change focus, tabs or draft or close the overlay", async () => {
    const app = fixture();
    const { component, finished } = await app.status();
    const initial = component.render(80);
    press(component, "x", "q", "\u001b[13;5u", "\u001b[27;5u", "\u001b[32;5u", "\u001b[9;5u", "\u001b[Z", "\u001b[1;5A", "\u001b[1;2B", "\u001b[1;3C", "\u001b[1;5D");
    expect(component.render(80)).toEqual(initial);
    expect(app.closes).toBe(0);
    expect(app.renders).toBe(0);
    expect(app.mutations).toEqual([]);
    press(component, "\u001b");
    await finished;
  });

  for (const key of ["\r", "\u001b[13u"]) {
    test(`Enter on Save persists exactly once and syncs colors, rendering and badge once (${JSON.stringify(key)})`, async () => {
      const app = fixture();
      const originalHistory = structuredClone(app.history);
      const { component, finished } = await app.status();
      const writeSpy = spyOn(fs, "writeFile");
      restoreWriteSpy = () => writeSpy.mockRestore();
      press(component, "\u001b[B", "\u001b[D", "\u001b[B", "\u001b[C", "\u001b[B", "\u001b[D", "\u001b[B", " ", "\u001b[B");
      expect(content(component)).toContain("4 unsaved changes");
      expect(writeSpy).toHaveBeenCalledTimes(0);
      expect(app.mutations).toEqual([]);
      press(component, key, key, "\u001b");
      await finished;
      expect(app.closes).toBe(1);
      expect(writeSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(await readFile(join(dir, "omp-yandere.json"), "utf8"))).toEqual({
        enabled: true, colors: true, style: "display", level: "yanderu", locale: "tr",
      });
      expect(app.mutations).toEqual(["setStatus"]);
      expect(currentTheme()).not.toBe(dark);
      expect(currentTheme().hex("mdHeading")).toBe("#ff6fa3");
      expect(app.history).toEqual(originalHistory);
      expect(await app.handlers.before_agent_start({ systemPrompt: ["base"] }, { agent: { kind: "main" } })).toBeUndefined();
      const rendered = app.render(sample)!;
      expect(rendered).not.toBe(stripEscapes(rendered));
      expect(stripEscapes(rendered)).toBe(yanderifyMarkdownProse(sample, { level: "yanderu", locale: "tr" }));
      expect(app.notices).toEqual([]);
      const reopened = await app.status();
      expect(content(reopened.component)).toContain("Draft unchanged");
      expect(reopened.component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ display ]"))));
      press(reopened.component, "\u001b");
      await reopened.finished;
      expect(writeSpy).toHaveBeenCalledTimes(1);
    });
  }

  test("Save refreshes existing display messages with colors off, and colors off restores the host theme", async () => {
    await writeFile(join(dir, "omp-yandere.json"), JSON.stringify({ enabled: true, colors: true, style: "display", level: "obsessed", locale: "auto" }));
    const app = fixture();
    await app.handlers.session_start({}, { mode: "tui", ui: app.ui });
    expect(currentTheme().hex("mdHeading")).toBe("#ff6fa3");
    app.mutations.length = 0;
    const { component, finished } = await app.status();
    press(component, "\u001b[B", "\u001b[B", "\u001b[C", "\u001b[B", "\u001b[B", " ", "\u001b[B", "\r");
    await finished;
    expect(currentTheme()).toBe(dark);
    expect(app.mutations).toEqual(["setStatus"]);
    expect(app.render(sample)).toBe(yanderifyMarkdownProse(sample, { level: "yanderu", locale: "auto" }));
    app.mutations.length = 0;
    const reopened = await app.status();
    press(reopened.component, "\u001b[B", "\u001b[B", "\u001b[D", "\u001b[B", "\u001b[B", "\u001b[B", "\r");
    await reopened.finished;
    expect(app.mutations).toEqual(["setStatus"]);
    expect(app.render(sample)).toBe(yanderifyMarkdownProse(sample, { level: "obsessed", locale: "auto" }));
    expect(currentTheme()).toBe(dark);
  });

  test("live samples use the draft style, intensity and locale without changing history or prompt settings", async () => {
    const app = fixture();
    const originalHistory = structuredClone(app.history);
    const { component, finished } = await app.status();
    expect(flattened(component, 80)).toContain(yanderify(sample, { level: "obsessed", locale: "auto" }).replace(/\s/g, ""));
    press(component, "\u001b[B", "\u001b[D", "\u001b[B", "\u001b[C", "\u001b[B", "\u001b[D");
    expect(flattened(component, 80)).toContain(yanderifyProse(sample, { level: "yanderu", locale: "tr" }).replace(/\s/g, ""));
    expect(content(component)).toContain("`raw_code`");
    press(component, "\u001b[A", "\u001b[A", "\u001b[A", " ");
    expect(content(component)).toContain("Preview · mode off");
    expect(flattened(component, 80)).toContain(sample.replace(/\s/g, ""));
    expect(app.history).toEqual(originalHistory);
    expect(app.mutations).toEqual([]);
    expect(await Bun.file(join(dir, "omp-yandere.json")).exists()).toBe(false);
    const result = await app.handlers.before_agent_start({ systemPrompt: ["base"] }, { agent: { kind: "main" } }) as { systemPrompt: string[] };
    expect(result.systemPrompt).toHaveLength(2);
    press(component, "\u001b");
    await finished;
  });

  test("saved OFF display settings remain byte-identical on cancel and display is experimental", async () => {
    const path = join(dir, "omp-yandere.json");
    const saved = '{ "enabled": false, "colors": true, "style": "display", "level": "yanderu", "locale": "tr" }\n';
    await writeFile(path, saved);
    const app = fixture();
    const { component, finished } = await app.status();
    for (const width of [12, 24, 48, 80]) {
      expect(component.render(width).every((line) => visibleWidth(line) === Math.min(width, 68))).toBe(true);
      for (const value of ["[OFF]", "display", "yanderu", "tr"]) expect(flattened(component, width)).toContain(value);
    }
    expect(component.render(80).join("\n")).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ ● ON ]"))));
    press(component, "\t");
    for (const width of [12, 24, 48, 80]) {
      expect(component.render(width).every((line) => visibleWidth(line) === Math.min(width, 68))).toBe(true);
    }
    press(component, "\u001b");
    await finished;
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(app.mutations).toEqual([]);
    expect(await app.handlers.before_agent_start({ systemPrompt: ["base"] }, { agent: { kind: "main" } })).toBeUndefined();
  });

  test("explicit prompt style reports clingy/en settings without rewrite fallback", async () => {
    const path = join(dir, "omp-yandere.json");
    const saved = '{ "enabled": true, "colors": false, "style": "prompt", "level": "clingy", "locale": "en" }\n';
    await writeFile(path, saved);
    const app = fixture();
    const { component, finished } = await app.status();
    const lines = component.render(80).join("\n");
    for (const value of ["prompt", "clingy", "en"]) expect(lines).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold(`[ ${value} ]`))));
    expect(content(component)).toContain("Preview · approximation");
    expect(content(component)).not.toContain("experimental");
    press(component, "\t");
    expect(content(component)).toContain("Prompt fallback off");
    press(component, "\u001b");
    await finished;
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(app.mutations).toEqual([]);
  });

  for (const rewrite of ["waiting for first reply", "available", "unavailable"] as const) {
    test(`honest rewrite observation ${rewrite} and display discovery remain on Compatibility`, async () => {
      const app = fixture();
      if (rewrite === "available") {
        app.render("hi");
        await app.handlers.assistant_message({ message: { role: "assistant", content: [] } });
      } else if (rewrite === "unavailable") {
        await app.handlers.message_end({ message: { role: "assistant", stopReason: "stop" } });
      }
      const { component, finished } = await app.status();
      press(component, "\u001b[B", "\u001b[D", "\t");
      const text = content(component);
      expect(text).toContain(`Rewrite         ${rewrite}`);
      expect(text).toContain(rewrite === "available" ? "available" : "waiting for first reply");
      expect(text).toContain(`Prompt fallback ${rewrite === "available" ? "off" : "on"}`);
      expect(text).toContain("saved rewrite/on settings, not the draft.");
      expect(text).toContain(`Screen display  ${rewrite === "available" ? "available" : "waiting for first reply"}`);
      expect(text).toContain("ACP/RPC         unsupported");
      expect(text).not.toContain("Tern native");
      press(component, "\u001b");
      await finished;
    });
  }

  test("screen display is available only after the host calls the reply renderer, and unavailable without the API", async () => {
    const app = fixture();
    const waiting = await app.status();
    press(waiting.component, "\t");
    expect(content(waiting.component)).toContain("Screen display  waiting for first reply");
    expect(flattened(waiting.component, 80)).toContain(RENDERER_SETTING.replace(/\s/g, ""));
    press(waiting.component, "\u001b");
    await waiting.finished;
    app.render("hi");
    const discovered = await app.status();
    press(discovered.component, "\t");
    expect(content(discovered.component)).toContain("Screen display  available");
    press(discovered.component, "\u001b");
    await discovered.finished;
    const old = await fixture(false).status();
    press(old.component, "\t");
    expect(content(old.component)).toContain("Screen display  unavailable");
    press(old.component, "\u001b");
    await old.finished;
  });

  test("dashboard uses the current light host theme supplied to the factory", async () => {
    theme = facade((await getThemeByName("light"))!);
    const app = fixture();
    const { component, finished } = await app.status();
    const lines = component.render(80).join("\n");
    expect(lines).toContain(theme.fg("success", theme.bold("[ON]")));
    expect(lines).toContain(theme.bg("selectedBg", theme.fg("accent", theme.bold("[ rewrite ]"))));
    expect(lines).toContain(theme.fg("borderMuted", "╭" + "─".repeat(66) + "╮"));
    press(component, "\u001b");
    await finished;
  });

  for (const mode of ["rpc", "print", undefined]) {
    test(`non-TUI ${mode} retains the exact plain summary even when custom exists`, async () => {
      const app = fixture();
      await app.command("status", { mode, ui: app.ui });
      expect(app.options).toBeUndefined();
      expect(app.notices).toEqual([`Yandere on; style=rewrite; level=obsessed; locale=auto; colors=off; rewrite=waiting for first reply; display=waiting for first reply (needs ${RENDERER_SETTING} in /settings); ACP/RPC display=unsupported; prompt fallback=on`]);
      expect(await Bun.file(join(dir, "omp-yandere.json")).exists()).toBe(false);
      expect(app.mutations).toEqual([]);
    });
  }

  test("TUI without custom retains the exact plain summary", async () => {
    const app = fixture(false);
    const { custom: _custom, ...ui } = app.ui;
    await app.command("status", { mode: "tui", ui });
    expect(app.options).toBeUndefined();
    expect(app.notices).toEqual(["Yandere on; style=rewrite; level=obsessed; locale=auto; colors=off; rewrite=waiting for first reply; display=unavailable; ACP/RPC display=unsupported; prompt fallback=on"]);
    expect(app.mutations).toEqual([]);
  });
});

describe("obsession meter layout", () => {
  const statusFor = (level: DereLevel) => ({
    enabled: true, style: "rewrite", level, locale: "auto", colorsEnabled: true,
    rewrite: "available", display: "available", promptFallback: false,
  }) as const;

  test("the four level chips and the heart meter fit one row of the full-width card", async () => {
    const heights = new Set<number>();
    for (const level of DERE_LEVELS) {
      const card = createStatusCard(statusFor(level), theme, () => {}, () => {});
      const lines = card.render(68);
      heights.add(lines.length);
      const row = stripEscapes(lines.find((line) => line.includes("Obsession"))!);
      expect(row).toMatch(/\[ yanderu \] [♥♡]{3} │$/);
      expect(row).toContain(`${"♥".repeat(DERE_LEVELS.indexOf(level))}${"♡".repeat(3 - DERE_LEVELS.indexOf(level))}`);
      for (const line of lines) expect(visibleWidth(line)).toBe(68);
      for (const width of [12, 24, 48]) {
        expect({ level, width, fits: card.render(width).every((line) => visibleWidth(line) === width) }).toEqual({ level, width, fits: true });
      }
    }
    expect(heights.size).toBe(1);
  });

  test("filled hearts bleed crimson only at yanderu", async () => {
    const yami = facade(tintTheme(createTheme, dark));
    expect(yami.fgSgr("mdListBullet")).not.toBe(yami.fgSgr("accent"));
    const render = (level: DereLevel) => createStatusCard(statusFor(level), yami, () => {}, () => {}).render(68).join("\n");
    expect(render("yanderu")).toContain(yami.fg("mdListBullet", "♥♥♥"));
    expect(render("obsessed")).toContain(yami.fg("accent", "♥♥"));
    expect(render("obsessed")).not.toContain(yami.fg("mdListBullet", "♥♥"));
  });
});
