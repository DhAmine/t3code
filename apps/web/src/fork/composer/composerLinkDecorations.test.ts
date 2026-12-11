import { describe, expect, it } from "vite-plus/test";

import {
  classifyLinkKind,
  computeShortenedLinkSegments,
  detectLinksInText,
} from "./composerLinkDecorations";

function renderShortened(url: string): string {
  const segments = computeShortenedLinkSegments(url);
  let out = "";
  for (const seg of segments) {
    if (seg.role !== "hidden") {
      out += url.slice(seg.start, seg.end);
    }
    if (seg.ellipsisAfter === "slash") out += "/…";
    else if (seg.ellipsisAfter === "dot") out += "…";
  }
  return out;
}

describe("detectLinksInText", () => {
  it("detects multiple URLs and strips trailing sentence punctuation", () => {
    const text = "Check https://github.com/pingdotgg/t3code/pull/52987, and https://example.com.";
    const links = detectLinksInText(text);
    expect(links.map((l) => l.url)).toEqual([
      "https://github.com/pingdotgg/t3code/pull/52987",
      "https://example.com",
    ]);
  });

  it("keeps balanced parentheses in URLs and strips unbalanced ones", () => {
    const text = "See (https://en.wikipedia.org/wiki/Foo_(bar)) and [link](https://example.com/a).";
    const links = detectLinksInText(text);
    expect(links.map((l) => l.url)).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
      "https://example.com/a",
    ]);
  });

  it("ignores URLs inside inline backticks and incomplete hosts", () => {
    const text = "Run `https://example.com/code` and https:// or http://a";
    expect(detectLinksInText(text)).toEqual([]);
  });

  it("recognizes localhost URLs with ports", () => {
    const links = detectLinksInText("Open http://localhost:5173/settings?tab=theme");
    expect(links).toHaveLength(1);
    expect(links[0]?.kind).toBe("local");
  });
});

describe("classifyLinkKind", () => {
  it("classifies common dev hosts", () => {
    expect(classifyLinkKind("github.com")).toBe("github");
    expect(classifyLinkKind("gist.github.com")).toBe("github");
    expect(classifyLinkKind("gitlab.com")).toBe("gitlab");
    expect(classifyLinkKind("acme.atlassian.net")).toBe("jira");
    expect(classifyLinkKind("linear.app")).toBe("linear");
    expect(classifyLinkKind("www.figma.com")).toBe("figma");
    expect(classifyLinkKind("localhost")).toBe("local");
    expect(classifyLinkKind("docs.effect.website")).toBe("web");
  });
});

describe("computeShortenedLinkSegments", () => {
  it("strips protocol, www, and trailing slash", () => {
    expect(renderShortened("https://www.example.com/")).toBe("example.com");
    expect(renderShortened("https://github.com/pingdotgg/t3code")).toBe(
      "github.com/pingdotgg/t3code",
    );
  });

  it("shortens long multi-segment paths by keeping host and trailing segments", () => {
    expect(renderShortened("https://github.com/pingdotgg/t3code/pull/52987")).toBe(
      "github.com/…/pull/52987",
    );
    expect(
      renderShortened(
        "https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ChatView.tsx#L42",
      ),
    ).toBe("github.com/…/ChatView.tsx#L42");
  });

  it("collapses query strings on Jira, Figma, and localhost URLs", () => {
    expect(
      renderShortened("https://acme.atlassian.net/browse/PROJ-1234?focusedCommentId=98765"),
    ).toBe("acme.atlassian.net/browse/PROJ-1234…");
    expect(
      renderShortened("https://www.figma.com/design/abc123def456/My-App-UI?node-id=1234-5678"),
    ).toBe("figma.com/…/My-App-UI…");
    expect(renderShortened("http://localhost:5173/settings?tab=theme")).toBe(
      "localhost:5173/settings…",
    );
  });

  it("prefix-truncates a single very long segment", () => {
    expect(
      renderShortened(
        "https://example.com/a-very-long-article-slug-about-something-really-interesting",
      ),
    ).toBe("example.com/a-very-long-article-slu…");
  });

  it("always covers the entire URL cleanly in non-overlapping ascending order", () => {
    const urls = [
      "https://example.com/",
      "https://example.com/?utm=1",
      "https://github.com/pingdotgg/t3code/pull/52987",
      "https://acme.atlassian.net/browse/PROJ-1234?focusedCommentId=98765",
      "https://example.com/a-very-long-article-slug-about-something-really-interesting",
    ];
    for (const url of urls) {
      const segments = computeShortenedLinkSegments(url);
      let cursor = 0;
      for (const seg of segments) {
        expect(seg.start).toBe(cursor);
        expect(seg.end).toBeGreaterThan(seg.start);
        cursor = seg.end;
      }
      expect(cursor).toBe(url.length);
    }
  });
});
