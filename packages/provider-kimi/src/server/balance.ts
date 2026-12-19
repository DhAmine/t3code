import type { ServerProviderCreditBalance } from "@t3tools/contracts";
import {
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Schema from "effect/Schema";

const KIMI_DEFAULT_BASE_URL = "https://api.moonshot.ai/v1";

const KimiBalanceResponse = Schema.Struct({
  code: Schema.Number,
  status: Schema.Boolean,
  data: Schema.Struct({
    available_balance: Schema.Number,
  }),
});

interface KimiProviderConfig {
  readonly apiKey?: string | undefined;
  readonly baseUrl?: string | undefined;
  readonly type?: string | undefined;
}

function decodeTomlString(raw: string): string | undefined {
  const value = raw.trim();
  if (value.length === 0) return undefined;
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const decoded: unknown = JSON.parse(value);
      return typeof decoded === "string" ? decoded.trim() : undefined;
    } catch {
      return undefined;
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    const decoded = value.slice(1, -1).trim();
    return decoded.length > 0 ? decoded : undefined;
  }
  const decoded = value.replace(/\s+#.*$/, "").trim();
  return decoded.length > 0 ? decoded : undefined;
}

/** Reads the active Kimi API-key provider from config.toml without a full TOML parser. */
export function kimiApiAuthFromConfig(toml: string): KimiProviderConfig | undefined {
  const providers: Array<{ id: string; config: KimiProviderConfig }> = [];
  let current: { id: string; config: KimiProviderConfig } | undefined;
  for (const line of toml.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      const header = trimmed.slice(1, -1).trim();
      if (header.startsWith("providers.")) {
        const id = header
          .slice("providers.".length)
          .trim()
          .replace(/^"(.*)"$/, "$1");
        current = { id, config: {} };
        providers.push(current);
      } else {
        current = undefined;
      }
      continue;
    }
    if (current === undefined) continue;
    const separator = line.indexOf("=");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1);
    if (key === "api_key") {
      current.config = { ...current.config, apiKey: decodeTomlString(value) };
    } else if (key === "base_url") {
      current.config = { ...current.config, baseUrl: decodeTomlString(value) };
    } else if (key === "type") {
      current.config = { ...current.config, type: decodeTomlString(value) };
    }
  }
  return providers
    .filter(({ config }) => config.apiKey !== undefined)
    .find(({ id, config }) => config.type === "kimi" || /kimi|moonshot/i.test(id))?.config;
}

function currencyForBaseUrl(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.endsWith(".cn") ? "CNY" : "USD";
  } catch {
    return "USD";
  }
}

export function kimiBalanceToLimits(
  response: typeof KimiBalanceResponse.Type,
  baseUrl: string,
  checkedAt: string,
) {
  if (response.code !== 0 || !response.status) {
    return makeUnavailableUsageLimits({ checkedAt, reason: "probeFailed" });
  }
  const amount = response.data.available_balance;
  if (!Number.isFinite(amount)) {
    return makeUnavailableUsageLimits({ checkedAt, reason: "probeFailed" });
  }
  const creditBalances: ServerProviderCreditBalance[] = [
    { currency: currencyForBaseUrl(baseUrl), amount },
  ];
  return makeUsageLimits({ checkedAt, windows: [], creditBalances });
}

export const probeKimiBalance = Effect.fn("KimiProvider.probeBalance")(function* (input: {
  readonly apiKey: string;
  readonly baseUrl?: string | undefined;
  readonly checkedAt: string;
}) {
  const client = yield* HttpClient.HttpClient;
  const baseUrl = (input.baseUrl?.trim() || KIMI_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const balanceUrl = `${baseUrl}/users/me/balance`;
  return yield* client
    .execute(
      HttpClientRequest.get(balanceUrl).pipe(
        HttpClientRequest.bearerToken(input.apiKey),
        HttpClientRequest.setHeader("accept", "application/json"),
      ),
    )
    .pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(KimiBalanceResponse)),
      Effect.map((response) => kimiBalanceToLimits(response, baseUrl, input.checkedAt)),
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() =>
        makeUnavailableUsageLimits({
          checkedAt: input.checkedAt,
          reason: "probeFailed",
          message: "Kimi could not read the remaining balance.",
        }),
      ),
    );
});
