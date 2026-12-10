import type * as PiTui from "@oh-my-pi/pi-tui";

// The host's own pi-tui: oms bundles it as @oh-my-soup/pi-tui, omp as @oh-my-pi/pi-tui.
// Static import cannot work: each specifier exists in only one host, and the plugin must
// share the host's instance (key parsing, TUI and Loader prototypes), never load a copy.
// Specifiers stay literal so the host loader maps them onto its bundled module.
async function loadHostTui(): Promise<typeof PiTui> {
  try {
    return await import("@oh-my-soup/pi-tui");
  } catch {
    return await import("@oh-my-pi/pi-tui");
  }
}

export const hostTui = await loadHostTui();
