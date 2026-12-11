// What the status sidebar keeps between redraws: the state file's text as last read.
export type SidebarFile = {
  // Raw text of .astro-conversion/state.json, or null when the project has none.
  text: string | null;
  // Its modification time when read, to notice changes.
  mtimeMs: number;
};

declare module 'claude-code' {
  interface PluginState {
    'astro-conversion': { file: SidebarFile };
  }
}
