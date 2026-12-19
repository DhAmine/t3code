import { describe, expect, it } from "vite-plus/test";
import { kimiApiAuthFromConfig, kimiBalanceToLimits } from "./balance.ts";

describe("kimiApiAuthFromConfig", () => {
  it("reads the Kimi provider API key and base URL from config.toml", () => {
    const config = `default_model = "moonshot-ai/kimi-k3"

[providers.moonshot-ai]
base_url = "https://api.moonshot.ai/v1"
type = "kimi"
api_key = "sk-kimi"

[thinking]
enabled = true
`;
    expect(kimiApiAuthFromConfig(config)).toEqual({
      apiKey: "sk-kimi",
      baseUrl: "https://api.moonshot.ai/v1",
      type: "kimi",
    });
  });

  it("ignores providers without an API key", () => {
    const config = `[providers.empty]
base_url = "https://api.moonshot.ai/v1"
type = "kimi"
`;
    expect(kimiApiAuthFromConfig(config)).toBeUndefined();
  });
});

describe("kimiBalanceToLimits", () => {
  it("maps available balance to remaining credit in the endpoint currency", () => {
    expect(
      kimiBalanceToLimits(
        {
          code: 0,
          status: true,
          data: { available_balance: 49.58894 },
        },
        "https://api.moonshot.cn/v1",
        "2026-12-16T00:00:00.000Z",
      ),
    ).toEqual({
      checkedAt: "2026-12-16T00:00:00.000Z",
      windows: [],
      creditBalances: [{ currency: "CNY", amount: 49.58894 }],
    });
    expect(
      kimiBalanceToLimits(
        {
          code: 0,
          status: true,
          data: { available_balance: 12 },
        },
        "https://api.moonshot.ai/v1",
        "2026-12-16T00:00:00.000Z",
      ).creditBalances,
    ).toEqual([{ currency: "USD", amount: 12 }]);
  });

  it("fails the probe for an unsuccessful response", () => {
    const limits = kimiBalanceToLimits(
      { code: 1, status: false, data: { available_balance: 0 } },
      "https://api.moonshot.ai/v1",
      "2026-12-16T00:00:00.000Z",
    );
    expect(limits.unavailable?.reason).toBe("probeFailed");
  });
});
