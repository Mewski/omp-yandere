import type { ExtensionRows, ExtensionTheme } from "@oh-my-pi/pi-coding-agent";
import { keys, width as cells } from "./host-tui.ts";
import { atLeast, DERE_LEVELS, type DereLevel, levelRank, type YandereLocale, yanderify, yanderifyProse } from "./yandere.ts";

const { truncate, visibleWidth, wrap } = cells;
const KEY_CONTEXT = { kitty: false, backspaceIsCtrl: false };

const TITLE_FACES: Record<DereLevel, string> = { dere: "♡", clingy: "♡", obsessed: "(◉‿◉)🔪", yanderu: "(◉ˍ◉)🔪" };

export type YandereSettings = {
  enabled: boolean;
  style: "rewrite" | "prompt" | "display";
  level: DereLevel;
  locale: YandereLocale;
  colorsEnabled: boolean;
};

export const DEFAULT_SETTINGS: Readonly<YandereSettings> = {
  enabled: true, style: "rewrite", level: "obsessed", locale: "auto", colorsEnabled: false,
};

export type Capability = "waiting for first reply" | "available" | "unavailable";

/** The omp setting that lets extensions restyle assistant replies on screen. */
export const RENDERER_SETTING = "Extension Reply Renderers (extensionRenderers.assistantText)";

export type YandereStatus = YandereSettings & {
  rewrite: Capability;
  display: Capability;
  promptFallback: boolean;
};

export function createStatusCard(
  status: YandereStatus,
  theme: ExtensionTheme,
  done: (settings: YandereSettings | undefined) => void,
  requestRender: () => void,
): ExtensionRows {
  const draft: YandereSettings = {
    enabled: status.enabled, style: status.style, level: status.level,
    locale: status.locale, colorsEnabled: status.colorsEnabled,
  };
  const styles: YandereSettings["style"][] = ["rewrite", "prompt", "display"];
  const levels: DereLevel[] = [...DERE_LEVELS];
  const locales: YandereLocale[] = ["auto", "en", "tr"];
  const sample = "You did really good work together with me. Merhaba, bugün beraber çalışalım. Keep `raw_code` unchanged.";
  let tab: "controls" | "compatibility" = "controls";
  let focus = 0;
  let closed = false;
  const close = (settings?: YandereSettings) => {
    if (closed) return;
    closed = true;
    done(settings);
  };
  const cycle = <T,>(values: T[], current: T, direction: number): T =>
    values[(values.indexOf(current) + direction + values.length) % values.length];

  return {
    render(width: number): string[] {
      if (width < 1) return [];
      const cardWidth = Math.min(68, Math.floor(width));
      const bordered = cardWidth >= 4;
      const padding = cardWidth >= 24 ? 1 : 0;
      const contentWidth = cardWidth - (bordered ? 2 : 0) - padding * 2;
      const lines: string[] = [];
      const border = (text: string) => theme.fg("borderMuted", text);
      const rule = (left: string, right: string) => {
        if (bordered) lines.push(border(`${left}${"─".repeat(cardWidth - 2)}${right}`));
      };
      const row = (text: string) => {
        for (const wrapped of wrap(text, contentWidth)) {
          const line = truncate(wrapped, contentWidth, "");
          const padded = `${" ".repeat(padding)}${line}${" ".repeat(Math.max(0, contentWidth - visibleWidth(line)) + padding)}`;
          lines.push(bordered ? `${border("│")}${padded}${border("│")}` : padded);
        }
      };
      const chip = (label: string, selected: boolean) => selected
        ? theme.bg("selectedBg", theme.fg("accent", theme.bold(`[ ${label} ]`)))
        : theme.fg("text", `[ ${label} ]`);
      const presets = (values: string[], selected: string) => values.map((value) => chip(value, value === selected)).join(" ");
      const control = (index: number, label: string, value: string) => {
        const cursor = theme.fg("accent", focus === index ? "› " : "  ");
        const name = theme.fg(focus === index ? "accent" : "text", label);
        if (contentWidth >= 42) row(`${cursor}${name}${" ".repeat(Math.max(1, 14 - label.length))}${value}`);
        else {
          row(`${cursor}${name}`);
          row(`  ${value}`);
        }
      };
      const setting = (label: string, value: string) => {
        const key = contentWidth >= 34 ? label.padEnd(16) : `${label}: `;
        row(`${theme.fg("text", key)}${value}`);
      };
      const levelRow = (textFor: (level: DereLevel) => string) => {
        const reserved = Math.max(...levels.map((level) => wrap(textFor(level), contentWidth).length));
        const text = textFor(draft.level);
        row(text);
        for (let used = wrap(text, contentWidth).length; used < reserved; used++) row("");
      };

      rule("╭", "╮");
      const badge = theme.fg(draft.enabled ? "success" : "text", theme.bold(draft.enabled ? "[ON]" : "[OFF]"));
      levelRow((level) => {
        const title = theme.fg("accent", theme.bold(`Yandere settings ${TITLE_FACES[level]}`));
        return `${title}${" ".repeat(Math.max(1, contentWidth - visibleWidth(title) - visibleWidth(badge)))}${badge}`;
      });
      row(`${chip("Controls", tab === "controls")} ${chip("Compatibility", tab === "compatibility")}`);
      rule("├", "┤");
      if (tab === "controls") {
        control(0, "Mode", `${chip(draft.enabled ? "● ON" : "ON", draft.enabled)} ${chip(draft.enabled ? "OFF" : "OFF ●", !draft.enabled)}`);
        control(1, "Style", presets(styles, draft.style));
        const filled = levelRank(draft.level);
        const hearts = theme.fg(atLeast(draft.level, "yanderu") ? "mdListBullet" : "accent", "♥".repeat(filled));
        control(2, "Obsession", `${presets(levels, draft.level)} ${hearts}${theme.fg("dim", "♡".repeat(levels.length - 1 - filled))}`);
        control(3, "Locale", presets(locales, draft.locale));
        control(4, "Yami colors", `${chip(draft.colorsEnabled ? "● ON" : "ON", draft.colorsEnabled)} ${chip(draft.colorsEnabled ? "OFF" : "OFF ●", !draft.colorsEnabled)}`);
        row("");
        row(`${theme.fg("accent", focus === 5 ? "› " : "  ")}${chip("Save", focus === 5)}`);
        row(`${theme.fg("accent", focus === 6 ? "› " : "  ")}${chip("Reset to defaults", focus === 6)}`);
        const changes = (Object.keys(draft) as (keyof YandereSettings)[]).filter((key) => draft[key] !== status[key]).length;
        row(theme.fg(changes ? "warning" : "text", changes ? `${changes} unsaved ${changes === 1 ? "change" : "changes"}` : "Draft unchanged"));
        rule("├", "┤");
        const previewKind = !draft.enabled ? "mode off" : draft.style === "display" ? "prose only · experimental" : draft.style === "prompt" ? "approximation" : "deterministic";
        row(theme.fg("accent", theme.bold(`Preview · ${previewKind}`)));
        levelRow((level) => theme.fg("text", !draft.enabled ? sample : draft.style === "display"
          ? yanderifyProse(sample, { level, locale: draft.locale })
          : yanderify(sample, { level, locale: draft.locale })));
        rule("├", "┤");
        row(theme.fg("text", "↑↓ focus · ←→ / Enter / Space edit"));
        row(theme.fg("text", "Tab tabs · Enter on Save/Reset · Esc cancel"));
      } else {
        row(theme.fg("accent", theme.bold("Observed capabilities")));
        setting("Rewrite", theme.fg(status.rewrite === "available" ? "success" : "text", status.rewrite));
        setting("Screen display", theme.fg(status.display === "available" ? "success" : "text", status.display));
        setting("ACP/RPC", theme.fg("warning", "unsupported"));
        setting("Prompt fallback", theme.fg(status.promptFallback ? "success" : "text", status.promptFallback ? "on" : "off"));
        row("");
        row(theme.fg("text", `Fallback reflects saved ${status.style}/${status.enabled ? "on" : "off"} settings, not the draft.`));
        row(theme.fg("warning", `Display and reply colors are experimental and need ${RENDERER_SETTING}; in Tern, colors stay off.`));
        row(theme.fg("text", "Observed in this session, not a support guarantee. Display never adds a prompt or changes history."));
        rule("├", "┤");
        row(theme.fg("text", "Tab controls · Esc cancel"));
      }
      rule("╰", "╯");
      return lines;
    },
    handleInput(data: string) {
      if (closed) return;
      const key = keys.decodeKey(data, KEY_CONTEXT)?.id;
      if (key === "escape") {
        close();
        return;
      }
      const edit = key === "left" || key === "right" || key === "enter" || key === "space";
      if (key === "tab") {
        tab = tab === "controls" ? "compatibility" : "controls";
      } else if (tab === "controls" && key === "up") {
        focus = (focus + 6) % 7;
      } else if (tab === "controls" && key === "down") {
        focus = (focus + 1) % 7;
      } else if (tab === "controls" && focus === 5 && key === "enter") {
        close({ ...draft });
        return;
      } else if (tab === "controls" && focus === 6 && (key === "enter" || key === "space")) {
        Object.assign(draft, DEFAULT_SETTINGS);
      } else if (tab === "controls" && focus < 5 && edit) {
        const direction = key === "left" ? -1 : 1;
        if (focus === 0) draft.enabled = !draft.enabled;
        else if (focus === 1) draft.style = cycle(styles, draft.style, direction);
        else if (focus === 2) draft.level = cycle(levels, draft.level, direction);
        else if (focus === 3) draft.locale = cycle(locales, draft.locale, direction);
        else draft.colorsEnabled = !draft.colorsEnabled;
      } else return;
      requestRender();
    },
  };
}
