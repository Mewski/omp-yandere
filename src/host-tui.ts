import type * as PiTui from "@oh-my-pi/pi-tui";
import type * as Keys from "@oh-my-pi/pi-tui/driver/input/keys";
import type * as Width from "@oh-my-pi/pi-tui/text/width";
import type * as ThemeRuntime from "@oh-my-pi/pi-tui/theme/runtime";
import type * as Themes from "@oh-my-pi/pi-tui/theme/theme";

// The host's own pi-tui: oms bundles it as @oh-my-soup/pi-tui, omp as @oh-my-pi/pi-tui.
// Static import cannot work: each specifier exists in only one host, and the plugin must
// share the host's instance (reactive runtime, active theme), never load a copy.
// Specifiers stay literal so the host loader maps them onto its bundled modules.
async function host<T>(oms: () => Promise<T>, omp: () => Promise<T>): Promise<T> {
  try {
    return await oms();
  } catch {
    return await omp();
  }
}

export const [tui, keys, width, themeRuntime, themes]: [
  typeof PiTui, typeof Keys, typeof Width, typeof ThemeRuntime, typeof Themes,
] = await Promise.all([
  host(() => import("@oh-my-soup/pi-tui"), () => import("@oh-my-pi/pi-tui")),
  host(() => import("@oh-my-soup/pi-tui/driver/input/keys"), () => import("@oh-my-pi/pi-tui/driver/input/keys")),
  host(() => import("@oh-my-soup/pi-tui/text/width"), () => import("@oh-my-pi/pi-tui/text/width")),
  host(() => import("@oh-my-soup/pi-tui/theme/runtime"), () => import("@oh-my-pi/pi-tui/theme/runtime")),
  host(() => import("@oh-my-soup/pi-tui/theme/theme"), () => import("@oh-my-pi/pi-tui/theme/theme")),
]);
