import type { Plugin } from "vite-plus";

import { FIGMA_ICON_MAP } from "./iconMap";

const VIRTUAL_ID = "\0fork-icons";
const ICONS_DIR = import.meta.dirname;

// Serves app imports of `lucide-react` from a generated module: stock Lucide re-exported, with the
// names in ./iconMap.ts replaced by the design's glyphs. Only mapped SVGs enter the bundle. The
// by-name project icon lookup keeps stock Lucide.
export function forkIconsPlugin(): Plugin {
  return {
    name: "fork-icons",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "lucide-react" || importer === undefined) return null;
      if (importer.startsWith("\0") || importer.includes("/node_modules/")) return null;
      if (importer.includes("/src/fork/icons/") || importer.includes("/src/lib/lucideIconByName")) {
        return null;
      }
      return VIRTUAL_ID;
    },
    load(id) {
      if (id !== VIRTUAL_ID) return null;
      const lines = [
        `import { figmaIcon } from ${JSON.stringify(`${ICONS_DIR}/figmaIcon.tsx`)};`,
        `export * from "lucide-react";`,
      ];
      Object.entries(FIGMA_ICON_MAP).forEach(([lucideName, svgName], index) => {
        const svgPath = JSON.stringify(`${ICONS_DIR}/figma/${svgName}.svg?raw`);
        lines.push(
          `import s${index} from ${svgPath};`,
          `const I${index} = figmaIcon(${JSON.stringify(lucideName)}, s${index});`,
          `export { I${index} as ${lucideName}, I${index} as ${lucideName}Icon };`,
        );
      });
      return lines.join("\n");
    },
  };
}
