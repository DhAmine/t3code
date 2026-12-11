import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, type Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

import { isPasteTransaction } from "~/composer-undo-grouping";

export type ComposerLinkKind = "github" | "gitlab" | "jira" | "linear" | "figma" | "local" | "web";

export interface DetectedLink {
  readonly start: number;
  readonly end: number;
  readonly url: string;
  readonly host: string;
  readonly kind: ComposerLinkKind;
}

export interface LinkDisplaySegment {
  readonly start: number;
  readonly end: number;
  readonly role: "host" | "path" | "hidden";
  readonly ellipsisAfter?: "dot" | "slash";
}

const URL_PATTERN = /https?:\/\/[^\s<>"'`\]]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"]+$/;
const LINE_HASH_PATTERN = /^#L\d+(?:-L?\d+)?$/;
const MAX_VISIBLE_PATH_CHARS = 24;

function trimTrailingDelimiters(raw: string): string {
  let text = raw;
  while (text.length > 0) {
    const stripped = text.replace(TRAILING_PUNCTUATION, "");
    if (stripped.length !== text.length) {
      text = stripped;
      continue;
    }
    const last = text[text.length - 1];
    if (last === ")" || last === "]" || last === "}") {
      const opener = last === ")" ? "(" : last === "]" ? "[" : "{";
      let balance = 0;
      for (const ch of text) {
        if (ch === opener) balance += 1;
        else if (ch === last) balance -= 1;
      }
      if (balance < 0) {
        text = text.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return text;
}

function hasValidHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (hostname === "localhost" || hostname.startsWith("[")) return true;
  return hostname.includes(".") && !hostname.startsWith(".") && !hostname.endsWith(".");
}

export function classifyLinkKind(hostname: string): ComposerLinkKind {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local")) {
    return "local";
  }
  if (host === "github.com" || host.endsWith(".github.com") || host === "github.dev") {
    return "github";
  }
  if (host === "gitlab.com" || host.endsWith(".gitlab.com")) {
    return "gitlab";
  }
  if (host.endsWith(".atlassian.net") || host.includes("jira.")) {
    return "jira";
  }
  if (host === "linear.app" || host.endsWith(".linear.app")) {
    return "linear";
  }
  if (host === "figma.com" || host.endsWith(".figma.com")) {
    return "figma";
  }
  return "web";
}

function isInsideBackticks(text: string, offset: number): boolean {
  let backticks = 0;
  for (let i = 0; i < offset; i++) {
    if (text[i] === "`") backticks += 1;
  }
  return backticks % 2 === 1;
}

export function detectLinksInText(text: string): DetectedLink[] {
  const links: DetectedLink[] = [];
  URL_PATTERN.lastIndex = 0;
  for (let match = URL_PATTERN.exec(text); match !== null; match = URL_PATTERN.exec(text)) {
    const start = match.index;
    if (isInsideBackticks(text, start)) continue;
    const candidate = trimTrailingDelimiters(match[0]);
    if (!candidate) continue;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      continue;
    }
    if (!hasValidHostname(parsed.hostname)) continue;
    links.push({
      start,
      end: start + candidate.length,
      url: candidate,
      host: parsed.hostname,
      kind: classifyLinkKind(parsed.hostname),
    });
  }
  return links;
}

function findPathSegments(
  url: string,
  start: number,
  end: number,
): Array<{ start: number; end: number }> {
  const segments: Array<{ start: number; end: number }> = [];
  let cursor = start;
  while (cursor < end) {
    if (url[cursor] === "/") {
      const nextSlash = url.indexOf("/", cursor + 1);
      const segEnd = nextSlash === -1 || nextSlash > end ? end : nextSlash;
      if (segEnd > cursor + 1) {
        segments.push({ start: cursor, end: segEnd });
      }
      cursor = segEnd;
    } else {
      cursor += 1;
    }
  }
  return segments;
}

export function computeShortenedLinkSegments(url: string): LinkDisplaySegment[] {
  const schemeMatch = /^(?:https?:\/\/)(?:www\.)?/i.exec(url);
  const hostStart = schemeMatch ? schemeMatch[0].length : 0;

  let hostEnd = url.length;
  for (let i = hostStart; i < url.length; i++) {
    const ch = url[i];
    if (ch === "/" || ch === "?" || ch === "#") {
      hostEnd = i;
      break;
    }
  }

  const segments: LinkDisplaySegment[] = [];
  if (hostStart > 0) {
    segments.push({ start: 0, end: hostStart, role: "hidden" });
  }

  const rest = url.slice(hostEnd);
  if (rest === "" || rest === "/") {
    segments.push({ start: hostStart, end: hostEnd, role: "host" });
    if (hostEnd < url.length) {
      segments.push({ start: hostEnd, end: url.length, role: "hidden" });
    }
    return segments;
  }

  let queryOrHashStart = url.length;
  for (let i = hostEnd; i < url.length; i++) {
    const ch = url[i];
    if (ch === "?" || ch === "#") {
      queryOrHashStart = i;
      break;
    }
  }

  const pathLen = queryOrHashStart - hostEnd;
  const effectivePathEnd =
    pathLen > 1 && url[queryOrHashStart - 1] === "/" ? queryOrHashStart - 1 : queryOrHashStart;
  const visiblePathLen = effectivePathEnd - hostEnd;
  const hasQueryOrHash = queryOrHashStart < url.length;
  const queryOrHash = url.slice(queryOrHashStart);

  // Root path with query/hash only (e.g. https://example.com/?utm=1)
  if (visiblePathLen <= 1 && url[hostEnd] === "/" && hasQueryOrHash) {
    const keepShortHash =
      queryOrHash.startsWith("#") && !queryOrHash.includes("?") && queryOrHash.length <= 16;
    if (keepShortHash) {
      segments.push({ start: hostStart, end: hostEnd, role: "host" });
      if (queryOrHashStart > hostEnd) {
        segments.push({ start: hostEnd, end: queryOrHashStart, role: "hidden" });
      }
      segments.push({ start: queryOrHashStart, end: url.length, role: "path" });
      return segments;
    }
    segments.push({ start: hostStart, end: hostEnd, role: "host", ellipsisAfter: "dot" });
    segments.push({ start: hostEnd, end: url.length, role: "hidden" });
    return segments;
  }

  // Short path
  if (visiblePathLen <= MAX_VISIBLE_PATH_CHARS) {
    segments.push({ start: hostStart, end: hostEnd, role: "host" });
    const keepShortHash =
      hasQueryOrHash &&
      queryOrHash.startsWith("#") &&
      !queryOrHash.includes("?") &&
      visiblePathLen + queryOrHash.length <= MAX_VISIBLE_PATH_CHARS + 8;

    if (!hasQueryOrHash) {
      if (effectivePathEnd > hostEnd) {
        segments.push({ start: hostEnd, end: effectivePathEnd, role: "path" });
      }
      if (effectivePathEnd < url.length) {
        segments.push({ start: effectivePathEnd, end: url.length, role: "hidden" });
      }
      return segments;
    }

    if (keepShortHash) {
      segments.push({ start: hostEnd, end: url.length, role: "path" });
      return segments;
    }

    if (effectivePathEnd > hostEnd) {
      segments.push({
        start: hostEnd,
        end: effectivePathEnd,
        role: "path",
        ellipsisAfter: "dot",
      });
    } else {
      segments[segments.length - 1] = {
        start: hostStart,
        end: hostEnd,
        role: "host",
        ellipsisAfter: "dot",
      };
    }
    segments.push({ start: effectivePathEnd, end: url.length, role: "hidden" });
    return segments;
  }

  // Long path: prefer keeping the host + trailing segment (and its parent when the leaf is short, like /pull/52987)
  const pathParts = findPathSegments(url, hostEnd, effectivePathEnd);
  if (pathParts.length >= 3) {
    const lastPart = pathParts[pathParts.length - 1]!;
    const prevPart = pathParts[pathParts.length - 2]!;
    const lastLen = effectivePathEnd - lastPart.start - 1;
    const includePrev = lastLen <= 8 && effectivePathEnd - prevPart.start <= MAX_VISIBLE_PATH_CHARS;
    const tailStart = includePrev
      ? prevPart.start
      : effectivePathEnd - lastPart.start <= MAX_VISIBLE_PATH_CHARS
        ? lastPart.start
        : null;

    if (tailStart !== null && tailStart > hostEnd) {
      const keepLineHash =
        hasQueryOrHash &&
        LINE_HASH_PATTERN.test(queryOrHash) &&
        effectivePathEnd - tailStart + queryOrHash.length <= MAX_VISIBLE_PATH_CHARS + 10;

      segments.push({ start: hostStart, end: hostEnd, role: "host", ellipsisAfter: "slash" });
      segments.push({ start: hostEnd, end: tailStart, role: "hidden" });

      if (keepLineHash) {
        segments.push({ start: tailStart, end: url.length, role: "path" });
        return segments;
      }

      segments.push({
        start: tailStart,
        end: effectivePathEnd,
        role: "path",
        ...(hasQueryOrHash ? { ellipsisAfter: "dot" as const } : {}),
      });
      if (effectivePathEnd < url.length) {
        segments.push({ start: effectivePathEnd, end: url.length, role: "hidden" });
      }
      return segments;
    }
  }

  // Fallback for 1–2 very long segments: prefix-truncate path
  const cutoff = Math.min(effectivePathEnd, hostEnd + MAX_VISIBLE_PATH_CHARS);
  segments.push({ start: hostStart, end: hostEnd, role: "host" });
  segments.push({ start: hostEnd, end: cutoff, role: "path", ellipsisAfter: "dot" });
  if (cutoff < url.length) {
    segments.push({ start: cutoff, end: url.length, role: "hidden" });
  }
  return segments;
}

interface DocLink extends DetectedLink {
  readonly from: number;
  readonly to: number;
}

function collectDocLinks(doc: ProseMirrorNode): DocLink[] {
  const results: DocLink[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock") return false;
    if (!node.isTextblock) return true;

    let runStart = -1;
    let runText = "";

    const flush = () => {
      if (runStart === -1 || !runText) return;
      for (const link of detectLinksInText(runText)) {
        results.push({
          ...link,
          from: runStart + link.start,
          to: runStart + link.end,
        });
      }
      runStart = -1;
      runText = "";
    };

    node.forEach((child, offset) => {
      const childPos = pos + 1 + offset;
      const isCode = child.marks.some((mark) => mark.type.name === "code");
      if (!child.isText || isCode || !child.text) {
        flush();
        return;
      }
      if (runStart === -1) {
        runStart = childPos;
      }
      runText += child.text;
    });
    flush();

    return false;
  });
  return results;
}

function findLinkAtPos(doc: ProseMirrorNode, pos: number): DocLink | null {
  for (const link of collectDocLinks(doc)) {
    if (pos >= link.from && pos <= link.to) return link;
  }
  return null;
}

function shouldExpandLink(
  link: DocLink,
  selection: Selection,
  focused: boolean,
  edgeCollapsed: boolean,
): boolean {
  if (!focused) return false;
  if (selection.empty) {
    return edgeCollapsed
      ? selection.from > link.from && selection.from < link.to
      : selection.from >= link.from && selection.from <= link.to;
  }
  return selection.from < link.to && selection.to > link.from;
}

function buildLinkDecorations(
  state: EditorState,
  focused: boolean,
  edgeCollapsed: boolean,
): DecorationSet {
  const links = collectDocLinks(state.doc);
  if (links.length === 0) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  for (const link of links) {
    const expanded = shouldExpandLink(link, state.selection, focused, edgeCollapsed);
    if (expanded) {
      decorations.push(
        Decoration.inline(link.from, link.to, {
          class: "fork-composer-link fork-composer-link-expanded",
          "data-link-kind": link.kind,
          title: link.url,
        }),
      );
      continue;
    }

    decorations.push(
      Decoration.inline(link.from, link.to, {
        class: "fork-composer-link fork-composer-link-short",
        "data-link-kind": link.kind,
        title: link.url,
      }),
    );

    for (const seg of computeShortenedLinkSegments(link.url)) {
      if (seg.start >= seg.end) continue;
      if (seg.role === "hidden") {
        decorations.push(
          Decoration.inline(link.from + seg.start, link.from + seg.end, {
            class: "fork-composer-link-hidden",
          }),
        );
        continue;
      }
      const classes = [
        seg.role === "host" ? "fork-composer-link-host" : "fork-composer-link-path",
        seg.ellipsisAfter === "slash"
          ? "fork-composer-link-ellipsis-slash"
          : seg.ellipsisAfter === "dot"
            ? "fork-composer-link-ellipsis"
            : "",
      ]
        .filter(Boolean)
        .join(" ");
      decorations.push(
        Decoration.inline(link.from + seg.start, link.from + seg.end, {
          class: classes,
        }),
      );
    }
  }

  return DecorationSet.create(state.doc, decorations);
}

interface LinkDecorationMeta {
  readonly focused?: boolean;
  readonly mouseReleased?: boolean;
}

interface LinkDecorationState {
  readonly decorations: DecorationSet;
  readonly focused: boolean;
  readonly edgeCollapsed: boolean;
}

const composerLinkDecorationsKey = new PluginKey<LinkDecorationState>(
  "forkComposerLinkDecorations",
);

export const ComposerLinkDecorationsExtension = Extension.create({
  name: "forkComposerLinkDecorations",

  addProseMirrorPlugins() {
    let view: EditorView | null = null;
    let mouseSelecting = false;

    return [
      new Plugin<LinkDecorationState>({
        key: composerLinkDecorationsKey,

        view(editorView) {
          view = editorView;
          const target = editorView.dom.ownerDocument.defaultView ?? editorView.dom.ownerDocument;
          const release = () => {
            if (!mouseSelecting) return;
            mouseSelecting = false;
            if (view && !view.isDestroyed) {
              view.dispatch(
                view.state.tr.setMeta(composerLinkDecorationsKey, {
                  mouseReleased: true,
                } satisfies LinkDecorationMeta),
              );
            }
          };
          target.addEventListener("mouseup", release);
          target.addEventListener("dragstart", release);
          target.addEventListener("contextmenu", release);
          return {
            destroy() {
              target.removeEventListener("mouseup", release);
              target.removeEventListener("dragstart", release);
              target.removeEventListener("contextmenu", release);
              view = null;
            },
          };
        },

        state: {
          init(_config, state) {
            return {
              decorations: buildLinkDecorations(state, false, true),
              focused: false,
              edgeCollapsed: true,
            };
          },
          apply(tr, old, _oldState, newState) {
            const meta = tr.getMeta(composerLinkDecorationsKey) as LinkDecorationMeta | undefined;
            const focused = meta?.focused ?? old.focused;
            const edgeCollapsed = isPasteTransaction(tr)
              ? true
              : tr.docChanged || tr.selectionSet
                ? false
                : old.edgeCollapsed;

            if (mouseSelecting && !tr.docChanged && !meta) {
              return {
                decorations: old.decorations.map(tr.mapping, tr.doc),
                focused,
                edgeCollapsed,
              };
            }

            if (!tr.docChanged && !tr.selectionSet && !meta) {
              return old;
            }

            return {
              decorations: buildLinkDecorations(newState, focused, edgeCollapsed),
              focused,
              edgeCollapsed,
            };
          },
        },

        props: {
          decorations(state) {
            return composerLinkDecorationsKey.getState(state)?.decorations;
          },
          handleDOMEvents: {
            mousedown(editorView, event) {
              if (event.button !== 0) return false;
              if (event.metaKey || event.ctrlKey) {
                const coords = editorView.posAtCoords({
                  left: event.clientX,
                  top: event.clientY,
                });
                if (coords) {
                  const hit = findLinkAtPos(editorView.state.doc, coords.pos);
                  if (hit) {
                    event.preventDefault();
                    window.open(hit.url, "_blank", "noopener,noreferrer");
                    return true;
                  }
                }
              }
              mouseSelecting = true;
              return false;
            },
            focus(editorView) {
              const current = composerLinkDecorationsKey.getState(editorView.state);
              if (current?.focused) return false;
              editorView.dispatch(
                editorView.state.tr.setMeta(composerLinkDecorationsKey, {
                  focused: true,
                } satisfies LinkDecorationMeta),
              );
              return false;
            },
            blur(editorView) {
              const current = composerLinkDecorationsKey.getState(editorView.state);
              if (!current?.focused) return false;
              editorView.dispatch(
                editorView.state.tr.setMeta(composerLinkDecorationsKey, {
                  focused: false,
                } satisfies LinkDecorationMeta),
              );
              return false;
            },
          },
        },
      }),
    ];
  },
});
