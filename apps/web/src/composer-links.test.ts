import { describe, expect, it } from "vite-plus/test";

import { collectComposerLinkTokens, shortComposerLinkLabel } from "./composer-links";

describe("collectComposerLinkTokens", () => {
  it("shortens bare URLs by dropping the scheme, www, query and hash", () => {
    const [token] = collectComposerLinkTokens(
      "Check https://www.example.com/a/very/long/path?utm_source=test#section now.",
    );
    expect(token).toMatchObject({
      type: "link",
      href: "https://www.example.com/a/very/long/path?utm_source=test#section",
      label: "example.com/a/very/long/path",
      source: "https://www.example.com/a/very/long/path?utm_source=test#section",
    });
  });

  it("keeps markdown labels and keeps the full source", () => {
    const [token] = collectComposerLinkTokens("Read [the docs](https://example.com/docs) first");
    expect(token).toMatchObject({
      href: "https://example.com/docs",
      label: "the docs",
      source: "[the docs](https://example.com/docs)",
    });
  });

  it("ignores links inside code", () => {
    expect(
      collectComposerLinkTokens("`https://example.com` and\n```\nhttps://example.com\n```"),
    ).toEqual([]);
  });

  it("truncates path-only labels without dropping the domain", () => {
    const label = shortComposerLinkLabel(
      "",
      "https://example.com/a/very/long/path/that/keeps/going/and/going/forever",
    );
    expect(label.startsWith("example.com/")).toBe(true);
    expect(label.includes("…")).toBe(true);
  });
});
