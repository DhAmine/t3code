import { describe, expect, it } from "vite-plus/test";
import { deepSeekApiKeyFromCredentialsYaml, deepSeekBalanceToLimits } from "./balance.ts";

describe("deepSeekApiKeyFromCredentialsYaml", () => {
  it("reads only the DeepSeek API key reference", () => {
    const yaml = `version: 1
records:
  plugin/record:
    kind: grant
    payload:
      secret: hidden
refs:
  OTHER_KEY: other
  DEEPSEEK_API_KEY: "sk-test"
`;
    expect(deepSeekApiKeyFromCredentialsYaml(yaml)).toBe("sk-test");
  });

  it("accepts plain and single-quoted scalar values", () => {
    expect(deepSeekApiKeyFromCredentialsYaml("refs:\n  DEEPSEEK_API_KEY: sk-plain\n")).toBe(
      "sk-plain",
    );
    expect(deepSeekApiKeyFromCredentialsYaml("refs:\n  DEEPSEEK_API_KEY: 'sk-it''s'\n")).toBe(
      "sk-it's",
    );
  });

  it("returns undefined when the reference is absent", () => {
    expect(deepSeekApiKeyFromCredentialsYaml("refs:\n  OTHER_KEY: value\n")).toBeUndefined();
  });
});

describe("deepSeekBalanceToLimits", () => {
  it("maps total balance to remaining credit", () => {
    const limits = deepSeekBalanceToLimits(
      {
        balance_infos: [
          { currency: "CNY", total_balance: "110.50" },
          { currency: "USD", total_balance: "0.00" },
        ],
      },
      "2026-12-16T00:00:00.000Z",
    );
    expect(limits).toEqual({
      checkedAt: "2026-12-16T00:00:00.000Z",
      windows: [],
      creditBalances: [
        { currency: "CNY", amount: 110.5 },
        { currency: "USD", amount: 0 },
      ],
    });
  });

  it("fails the probe when no balance entry is usable", () => {
    const limits = deepSeekBalanceToLimits(
      { balance_infos: [{ currency: "CNY", total_balance: "not-a-number" }] },
      "2026-12-16T00:00:00.000Z",
    );
    expect(limits.unavailable?.reason).toBe("probeFailed");
  });
});
