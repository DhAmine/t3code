import {
  createFileTreeIconResolver,
  getBuiltInSpriteSheet,
  type FileTreeIcons,
} from "@pierre/trees";
import { VIDEO_FILE_EXTENSIONS } from "@t3tools/shared/video";
import { fileIconPathForMimeType } from "@t3tools/shared/mediaPreview";

import type { ContextChipAccentKind } from "~/lib/contextChipAccents";
import {
  MATERIAL_FILE_ICON_BY_FILE_EXTENSION,
  MATERIAL_FILE_ICON_BY_FILE_NAME,
  MATERIAL_FILE_ICON_SPRITE,
} from "./materialFileIcons";

export interface PierreIconResolution {
  name: string;
  token?: string;
}

const PIERRE_ICON_SPRITE_ID = "t3code-pierre-file-icon-sprite";

const DOCUMENT_ICON_COLORS: Readonly<Record<string, string>> = {
  "t3-file-icon-pdf": "light-dark(#d52c36, #ff6762)",
  "t3-file-icon-word": "light-dark(#1a85d4, #69b1ff)",
  "t3-file-icon-spreadsheet": "light-dark(#199f43, #5ecc71)",
  "t3-file-icon-slides": "light-dark(#d47628, #ffa359)",
  "t3-file-icon-epub": "light-dark(#693acf, #9d6afb)",
};

const T3_FILE_ICON_SPRITE = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true">
  <symbol id="t3-file-icon-agents" viewBox="0 0 32 32">
    <path fill="currentColor" d="M27.2 16c0-6.19-5.01-11.2-11.2-11.2C9.81 4.8 4.8 9.81 4.8 16S9.81 27.2 16 27.2c6.19 0 11.2-5.01 11.2-11.2Zm-5.6 2.1a1.4 1.4 0 1 1 0 2.8h-4.2a1.4 1.4 0 1 1 0-2.8Zm-11.2-6.8c.622-.373 1.42-.208 1.84.361l.079.119 2.1 3.5.088.171c.15.351.15.748 0 1.1l-.088.171-2.1 3.5a1.4 1.4 0 0 1-2.4-1.44L11.59 16l-1.67-2.78-.067-.127c-.302-.642-.075-1.42.547-1.79ZM30 16c0 7.73-6.27 14-14 14S2 23.73 2 16 8.27 2 16 2s14 6.27 14 14Z" />
  </symbol>
  <!-- Lucide Loader Circle icon, ISC license. -->
  <symbol id="t3-tree-icon-loading" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M21 12a9 9 0 1 1-6.219-8.56" />
  </symbol>
  <!-- Lucide File Type, File Text, File Spreadsheet, Presentation and Book Open icons, ISC license. -->
  <symbol id="t3-file-icon-pdf" viewBox="0 0 24 24">
    <g fill="none" style="stroke: var(--document-icon-stroke, ${DOCUMENT_ICON_COLORS["t3-file-icon-pdf"]})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M11 18h2" />
      <path d="M12 12v6" />
      <path d="M9 13v-.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v.5" />
    </g>
  </symbol>
  <symbol id="t3-file-icon-word" viewBox="0 0 24 24">
    <g fill="none" style="stroke: var(--document-icon-stroke, ${DOCUMENT_ICON_COLORS["t3-file-icon-word"]})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </g>
  </symbol>
  <symbol id="t3-file-icon-spreadsheet" viewBox="0 0 24 24">
    <g fill="none" style="stroke: var(--document-icon-stroke, ${DOCUMENT_ICON_COLORS["t3-file-icon-spreadsheet"]})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M8 13h2" />
      <path d="M14 13h2" />
      <path d="M8 17h2" />
      <path d="M14 17h2" />
    </g>
  </symbol>
  <symbol id="t3-file-icon-slides" viewBox="0 0 24 24">
    <g fill="none" style="stroke: var(--document-icon-stroke, ${DOCUMENT_ICON_COLORS["t3-file-icon-slides"]})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2 3h20" />
      <path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" />
      <path d="m7 21 5-5 5 5" />
    </g>
  </symbol>
  <symbol id="t3-file-icon-epub" viewBox="0 0 24 24">
    <g fill="none" style="stroke: var(--document-icon-stroke, ${DOCUMENT_ICON_COLORS["t3-file-icon-epub"]})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </g>
  </symbol>
  <!-- Pierre VS Code Icons 0.0.10, MIT license. -->
  <symbol id="t3-file-icon-rolldown" viewBox="0 0 16 16" style="color: light-dark(#d5512f, #ff8c5b)">
    <path fill="currentColor" d="M13.466 1c.291 0 .45.35.264.582l-3.18 3.933c-.375.462-.056 1.165.529 1.165h3.076c.292 0 .451.35.264.582l-6.154 7.61a.338.338 0 0 1-.53 0l-6.154-7.61c-.187-.231-.028-.582.264-.582H4.92c.584 0 .903-.703.53-1.165L2.268 1.582C2.082 1.351 2.242 1 2.534 1z"/>
  </symbol>
${MATERIAL_FILE_ICON_SPRITE}
</svg>`;

export const T3_PIERRE_ICONS = {
  set: "complete",
  colored: true,
  spriteSheet: T3_FILE_ICON_SPRITE,
  byFileName: {
    "package.json": "file-tree-builtin-npm",
    "tsconfig.json": "file-tree-builtin-typescript",
    "agents.md": "t3-file-icon-agents",
    "pnpm-lock.yaml": "t3-file-icon-mi-pnpm",
    "pnpm-lock.yml": "t3-file-icon-mi-pnpm",
    "pnpm-workspace.yaml": "t3-file-icon-mi-pnpm",
    "pnpm-workspace.yml": "t3-file-icon-mi-pnpm",
    "pnpmfile.js": "t3-file-icon-mi-pnpm",
    "pnpmfile.cjs": "t3-file-icon-mi-pnpm",
    "mix.lock": "t3-file-icon-mi-elixir",
    "vitest.config.js": "t3-file-icon-mi-vitest",
    "vitest.config.ts": "t3-file-icon-mi-vitest",
    "vitest.config.mjs": "t3-file-icon-mi-vitest",
    "vitest.config.mts": "t3-file-icon-mi-vitest",
    "vitest.config.cjs": "t3-file-icon-mi-vitest",
    "vitest.config.cts": "t3-file-icon-mi-vitest",
    "vitest.workspace.js": "t3-file-icon-mi-vitest",
    "vitest.workspace.ts": "t3-file-icon-mi-vitest",
    "vitest.workspace.mjs": "t3-file-icon-mi-vitest",
    "vitest.workspace.mts": "t3-file-icon-mi-vitest",
    "rolldown.config.js": "t3-file-icon-rolldown",
    "rolldown.config.ts": "t3-file-icon-rolldown",
    "rolldown.config.mjs": "t3-file-icon-rolldown",
    "rolldown.config.mts": "t3-file-icon-rolldown",
    "rolldown.config.cjs": "t3-file-icon-rolldown",
    "rolldown.config.cts": "t3-file-icon-rolldown",
    ".oxlintrc.jsonc": "file-tree-builtin-oxc",
    "oxlint.config.ts": "file-tree-builtin-oxc",
    "oxlint.config.mts": "file-tree-builtin-oxc",
    ".oxfmtrc.json": "file-tree-builtin-oxc",
    ".oxfmtrc.jsonc": "file-tree-builtin-oxc",
    "oxfmt.config.ts": "file-tree-builtin-oxc",
    "oxfmt.config.mts": "file-tree-builtin-oxc",
    ...MATERIAL_FILE_ICON_BY_FILE_NAME,
  },
  byFileExtension: {
    ...Object.fromEntries(
      VIDEO_FILE_EXTENSIONS.map((extension) => [extension, "t3-file-icon-mi-video"]),
    ),
    "test.js": "t3-file-icon-mi-test-js",
    "spec.js": "t3-file-icon-mi-test-js",
    "test.jsx": "t3-file-icon-mi-test-js",
    "spec.jsx": "t3-file-icon-mi-test-js",
    "test.ts": "t3-file-icon-mi-test-ts",
    "spec.ts": "t3-file-icon-mi-test-ts",
    "test.tsx": "t3-file-icon-mi-test-ts",
    "spec.tsx": "t3-file-icon-mi-test-ts",
    m: "t3-file-icon-mi-objective-c",
    mm: "t3-file-icon-mi-objective-c",
    pdf: "t3-file-icon-pdf",
    doc: "t3-file-icon-word",
    docx: "t3-file-icon-word",
    odt: "t3-file-icon-word",
    rtf: "t3-file-icon-word",
    xls: "t3-file-icon-spreadsheet",
    xlsx: "t3-file-icon-spreadsheet",
    ods: "t3-file-icon-spreadsheet",
    csv: "t3-file-icon-spreadsheet",
    tsv: "t3-file-icon-spreadsheet",
    ppt: "t3-file-icon-slides",
    pptx: "t3-file-icon-slides",
    odp: "t3-file-icon-slides",
    epub: "t3-file-icon-epub",
    cs: "t3-file-icon-mi-csharp",
    csx: "t3-file-icon-mi-csharp",
    dart: "t3-file-icon-mi-dart",
    diff: "t3-file-icon-mi-diff",
    patch: "t3-file-icon-mi-diff",
    ex: "t3-file-icon-mi-elixir",
    exs: "t3-file-icon-mi-elixir",
    hs: "t3-file-icon-mi-haskell",
    heic: "file-tree-builtin-image",
    heif: "file-tree-builtin-image",
    lhs: "t3-file-icon-mi-haskell",
    java: "t3-file-icon-mi-java",
    kt: "t3-file-icon-mi-kotlin",
    kts: "t3-file-icon-mi-kotlin",
    lua: "t3-file-icon-mi-lua",
    luau: "t3-file-icon-mi-lua",
    php: "t3-file-icon-mi-php",
    ps1: "t3-file-icon-mi-powershell",
    psm1: "t3-file-icon-mi-powershell",
    psd1: "t3-file-icon-mi-powershell",
    r: "t3-file-icon-mi-r",
    scala: "t3-file-icon-mi-scala",
    toml: "t3-file-icon-mi-toml",
    xml: "t3-file-icon-mi-xml",
    xsd: "t3-file-icon-mi-xml",
    xsl: "t3-file-icon-mi-xml",
    xslt: "t3-file-icon-mi-xml",
    ...MATERIAL_FILE_ICON_BY_FILE_EXTENSION,
  },
} satisfies FileTreeIcons;

const completeIconResolver = createFileTreeIconResolver(T3_PIERRE_ICONS);

const LANGUAGE_EXTENSION_ALIASES: Record<string, string> = {
  bash: "sh",
  csharp: "cs",
  elixir: "ex",
  haskell: "hs",
  javascript: "js",
  jsx: "jsx",
  kotlin: "kt",
  markdown: "md",
  mdx: "mdx",
  plaintext: "txt",
  powershell: "ps1",
  python: "py",
  ruby: "rb",
  rust: "rs",
  shell: "sh",
  shellscript: "sh",
  swift: "swift",
  typescript: "ts",
  tsx: "tsx",
  yaml: "yml",
};

export function basenameOfPath(pathValue: string): string {
  const slashIndex = pathValue.lastIndexOf("/");
  return slashIndex === -1 ? pathValue : pathValue.slice(slashIndex + 1);
}

const LANGUAGE_FILE_NAMES: Record<string, string> = {
  dockerfile: "Dockerfile",
};

export function syntheticFileNameForLanguageId(languageId: string): string {
  const normalized = languageId.toLowerCase();
  const lookup = (names: Record<string, string>) =>
    Object.hasOwn(names, normalized) ? names[normalized] : undefined;
  return lookup(LANGUAGE_FILE_NAMES) ?? `file.${lookup(LANGUAGE_EXTENSION_ALIASES) ?? normalized}`;
}

export function resolvePierreIconForEntry(
  pathValue: string,
  kind: "file" | "directory",
  mimeType?: string,
): PierreIconResolution | null {
  if (kind === "directory") return null;
  const icon = resolveFileIcon(pathValue);
  if (icon?.name === "file-tree-builtin-image" && icon.token === undefined)
    return { ...icon, token: "image" };
  return icon?.token === "default" && mimeType
    ? resolveFileIcon(fileIconPathForMimeType(pathValue, mimeType))
    : icon;
}

function resolveFileIcon(pathValue: string) {
  const icon = completeIconResolver.resolveIcon("file-tree-icon-file", pathValue);
  // @pierre/trees reads extensions from plain objects, so `.constructor` resolves to Object.prototype.
  const token: unknown = icon?.token;
  return token === undefined || typeof token === "string"
    ? icon
    : completeIconResolver.resolveIcon("file-tree-icon-file", "file");
}

const DOCUMENT_CHIP_KINDS: Readonly<Record<string, ContextChipAccentKind>> = {
  "t3-file-icon-pdf": "doc-pdf",
  "t3-file-icon-word": "doc-word",
  "t3-file-icon-spreadsheet": "doc-spreadsheet",
  "t3-file-icon-slides": "doc-slides",
  "t3-file-icon-epub": "doc-epub",
};

export function documentChipKindForFileName(fileName: string) {
  const icon = resolvePierreIconForEntry(fileName, "file");
  return icon ? DOCUMENT_CHIP_KINDS[icon.name] : undefined;
}

export function hasSpecificPierreIconForFileName(fileName: string): boolean {
  return resolvePierreIconForEntry(fileName, "file")?.token !== "default";
}

/** Puts the icon sprite in `target` once. An icon finds its symbol only in its own document. */
export function ensurePierreIconSprite(
  target = typeof document === "undefined" ? undefined : document,
): void {
  if (!target?.body || target.getElementById(PIERRE_ICON_SPRITE_ID)) return;
  const container = target.createElement("div");
  container.id = PIERRE_ICON_SPRITE_ID;
  container.setAttribute("aria-hidden", "true");
  container.style.position = "absolute";
  container.style.width = "0";
  container.style.height = "0";
  container.style.overflow = "hidden";
  container.style.pointerEvents = "none";
  container.innerHTML = `${getBuiltInSpriteSheet("complete")}${T3_FILE_ICON_SPRITE}`;
  target.body.append(container);
}
