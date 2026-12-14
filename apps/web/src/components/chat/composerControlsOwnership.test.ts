import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

describe("resolveComposerControlsOwnership", () => {
  it("labels the chip in the expanded footer and keeps it out of the overflow", () => {
    expect(
      resolveComposerControlsOwnership({ collapsed: false, measuredHiddenBlockCount: 0 }),
    ).toMatchObject({
      accessDisplay: "label",
      hiddenBlockCount: 0,
      overflowShowsPermissions: false,
    });
  });

  it("moves permissions into the overflow when the chip no longer fits", () => {
    expect(
      resolveComposerControlsOwnership({ collapsed: true, measuredHiddenBlockCount: 1 }),
    ).toMatchObject({
      accessDisplay: "icon",
      hiddenBlockIds: ["mode"],
      overflowShowsPermissions: true,
    });
  });
});
