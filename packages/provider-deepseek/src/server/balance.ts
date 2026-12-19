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

const DEEPSEEK_DEFAULT_BASE_URL = "https://api.deepseek.com";

const DeepSeekBalanceResponse = Schema.Struct({
  balance_infos: Schema.Array(
    Schema.Struct({
      currency: Schema.String,
      total_balance: Schema.String,
    }),
  ),
});

/** Reads the API-key reference dsh keeps in $DSH_HOME/.credentials.yaml without exposing other secrets. */
export function deepSeekApiKeyFromCredentialsYaml(text: string): string | undefined {
  let inRefs = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      inRefs = line.trim() === "refs:";
      continue;
    }
    if (!inRefs) continue;
    const match = line.match(/^\s+([A-Za-z_][A-Za-z0-9_]*):(.*)$/);
    if (match?.[1] !== "DEEPSEEK_API_KEY") continue;
    const raw = (match[2] ?? "").trim();
    if (raw.length === 0 || raw.startsWith("#")) return undefined;
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try {
        const decoded: unknown = JSON.parse(raw);
        return typeof decoded === "string" && decoded.trim().length > 0
          ? decoded.trim()
          : undefined;
      } catch {
        return undefined;
      }
    }
    if (raw.startsWith("'") && raw.endsWith("'")) {
      const decoded = raw.slice(1, -1).replaceAll("''", "'").trim();
      return decoded.length > 0 ? decoded : undefined;
    }
    const value = raw.replace(/\s+#.*$/, "").trim();
    return value.length > 0 ? value : undefined;
  }
  return undefined;
}

export function deepSeekBalanceToLimits(
  response: typeof DeepSeekBalanceResponse.Type,
  checkedAt: string,
) {
  const creditBalances: ServerProviderCreditBalance[] = [];
  for (const info of response.balance_infos) {
    const amount = Number(info.total_balance);
    if (!Number.isFinite(amount) || info.currency.trim().length === 0) continue;
    creditBalances.push({ currency: info.currency.trim().toUpperCase(), amount });
  }
  return creditBalances.length > 0
    ? makeUsageLimits({ checkedAt, windows: [], creditBalances })
    : makeUnavailableUsageLimits({ checkedAt, reason: "probeFailed" });
}

export const probeDeepSeekBalance = Effect.fn("DeepSeekProvider.probeBalance")(function* (input: {
  readonly apiKey: string;
  readonly checkedAt: string;
  readonly baseUrl?: string | undefined;
}) {
  const client = yield* HttpClient.HttpClient;
  const baseUrl = (input.baseUrl?.trim() || DEEPSEEK_DEFAULT_BASE_URL).replace(/\/+$/, "");
  return yield* client
    .execute(
      HttpClientRequest.get(`${baseUrl}/user/balance`).pipe(
        HttpClientRequest.bearerToken(input.apiKey),
        HttpClientRequest.setHeader("accept", "application/json"),
      ),
    )
    .pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(DeepSeekBalanceResponse)),
      Effect.map((response) => deepSeekBalanceToLimits(response, input.checkedAt)),
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() =>
        makeUnavailableUsageLimits({
          checkedAt: input.checkedAt,
          reason: "probeFailed",
          message: "DeepSeek could not read the remaining balance.",
        }),
      ),
    );
});
