import { parseUrl } from "@t3tools/shared/url";

export interface ComposerLinkToken {
  readonly type: "link";
  readonly href: string;
  readonly label: string;
  readonly source: string;
  readonly start: number;
  readonly end: number;
}

const MARKDOWN_LINK_REGEX =
  /(?<!!)\[((?:\\.|[^[\]\n\\]){0,512})\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g;
const BARE_URL_REGEX = /https?:\/\/[^\s<>"'`*]+/gi;
const INLINE_CODE_REGEX = /(`+)([^`\n]*?)\1/g;
const FENCED_CODE_REGEX = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|$)/gm;

interface TextRange {
  readonly start: number;
  readonly end: number;
}

function codeRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const match of text.matchAll(FENCED_CODE_REGEX)) {
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  for (const match of text.matchAll(INLINE_CODE_REGEX)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!ranges.some((range) => start < range.end && end > range.start)) {
      ranges.push({ start, end });
    }
  }
  return ranges;
}

function trimBareUrl(raw: string): string {
  let end = raw.length;
  while (end > 0) {
    const last = raw[end - 1]!;
    if (".,;:!?…’'\"".includes(last)) {
      end -= 1;
      continue;
    }
    if (last === ")" || last === "]") {
      const open = last === ")" ? "(" : "[";
      let balance = 0;
      for (let index = 0; index < end; index += 1) {
        if (raw[index] === open) balance += 1;
        else if (raw[index] === last) balance -= 1;
      }
      if (balance < 0) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return raw.slice(0, end);
}

function decodeMarkdownLabel(raw: string): string {
  return raw.replace(/\\(.)/g, "$1");
}

function truncateLabel(value: string, maxCharacters = 44): string {
  const characters = Array.from(value);
  if (characters.length <= maxCharacters) return value;
  const head = Math.ceil((maxCharacters - 1) * 0.62);
  const tail = maxCharacters - 1 - head;
  return `${characters.slice(0, head).join("")}…${characters.slice(-tail).join("")}`;
}

/** Drops scheme, `www.` and the query so a long pasted link fits in one compact chip. */
export function shortComposerLinkLabel(label: string, href: string): string {
  const cleaned = label.replace(/\s+/g, " ").trim();
  if (cleaned.length > 0 && !/^https?:\/\//i.test(cleaned)) {
    return truncateLabel(cleaned);
  }
  const url = parseUrl(href);
  if (url === null) return truncateLabel(cleaned || href);
  const host = url.hostname.replace(/^www\./i, "");
  let path = url.pathname === "/" ? "" : url.pathname.replace(/\/+$/, "");
  try {
    path = decodeURIComponent(path);
  } catch {}
  return truncateLabel(`${host}${path}` || host);
}

export function collectComposerLinkTokens(text: string): readonly ComposerLinkToken[] {
  if (!/https?:\/\//i.test(text)) return [];
  const code = codeRanges(text);
  const tokens: ComposerLinkToken[] = [];
  const overlaps = (start: number, end: number) =>
    code.some((range) => start < range.end && end > range.start) ||
    tokens.some((token) => start < token.end && end > token.start);
  for (const match of text.matchAll(MARKDOWN_LINK_REGEX)) {
    const source = match[0];
    const href = match[2]!;
    const start = match.index;
    const end = start + source.length;
    if (overlaps(start, end)) continue;
    tokens.push({
      type: "link",
      href,
      label: shortComposerLinkLabel(decodeMarkdownLabel(match[1] ?? ""), href),
      source,
      start,
      end,
    });
  }
  for (const match of text.matchAll(BARE_URL_REGEX)) {
    const href = trimBareUrl(match[0]);
    if (!href) continue;
    const url = parseUrl(href);
    if (url === null || !url.hostname) continue;
    const start = match.index;
    const end = start + href.length;
    if (overlaps(start, end)) continue;
    tokens.push({
      type: "link",
      href,
      label: shortComposerLinkLabel("", href),
      source: href,
      start,
      end,
    });
  }
  return tokens.sort((left, right) => left.start - right.start);
}
