import type { Plugin } from "vite-plus";

const FORK_ICONS_ENTRY = `${import.meta.dirname}/index.tsx`;

// Points bare `lucide-react` imports at the fork icon set (./index.tsx). Two importers keep
// the real package: the fork icon module itself, and the by-name lookup for saved project
// icons, which checks membership in Lucide's own `icons` map.
export function forkIconsPlugin(): Plugin {
  return {
    name: "fork-icons",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "lucide-react" || importer === undefined) return null;
      if (importer.includes("/src/fork/icons/") || importer.includes("/src/lib/lucideIconByName")) {
        return null;
      }
      return FORK_ICONS_ENTRY;
    },
  };
}
