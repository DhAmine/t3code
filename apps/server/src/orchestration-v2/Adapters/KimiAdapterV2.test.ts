import { describe, expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import { AcpScript, makeAcpContractDriver } from "@t3tools/provider-acp/testing";
import { KimiSettings } from "@t3tools/provider-kimi/settings";
import {
  KIMI_DRIVER_KIND,
  kimiModelsFromConfigOptions,
  makeKimiAdapterV2,
} from "@t3tools/provider-kimi/testing";
import * as AdapterContract from "@t3tools/provider-testing/adapterContract";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const ENABLED_KIMI_SETTINGS = Schema.decodeSync(KimiSettings)({ enabled: true });
const DEFAULT_MODEL = "kimi-for-coding";
const PRO_MODEL = "kimi-k3-pro";

AdapterContract.suite(
  "KimiAdapterV2",
  makeAcpContractDriver({
    driver: KIMI_DRIVER_KIND,
    defaultModel: DEFAULT_MODEL,
    runtimeDefaults: {
      configOptions: [
        AcpScript.selectOption("model", "model", DEFAULT_MODEL, [DEFAULT_MODEL, PRO_MODEL]),
        AcpScript.selectOption("thinking", "thought_level", "high", ["low", "high", "max"]),
      ],
    },
    makeAdapter: ({ attach }) =>
      Effect.gen(function* () {
        const selfInvocation = yield* resolveSelfInvocation();
        return yield* makeKimiAdapterV2({
          instanceId: ProviderInstanceId.make("kimi-contract"),
          settings: ENABLED_KIMI_SETTINGS,
          environment: {},
          selfInvocation,
          makeRuntime: (input) => Effect.succeed(attach(input)),
        });
      }),
  }),
);

describe("kimiModelsFromConfigOptions", () => {
  it("parses Kimi model options and attaches thought_level descriptors", () => {
    const models = kimiModelsFromConfigOptions([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: DEFAULT_MODEL,
        options: [
          { value: DEFAULT_MODEL, name: "Kimi for Coding" },
          { value: PRO_MODEL, name: "Kimi K3 Pro" },
        ],
      },
      {
        id: "thinking",
        name: "Thinking",
        category: "thought_level",
        type: "select",
        currentValue: "high",
        options: [
          { value: "low", name: "Low" },
          { value: "high", name: "High" },
          { value: "max", name: "Max" },
        ],
      },
    ]);

    expect(models?.map((m) => ({ slug: m.slug, name: m.name, isDefault: m.isDefault }))).toEqual([
      { slug: DEFAULT_MODEL, name: "Kimi for Coding", isDefault: true },
      { slug: PRO_MODEL, name: "Kimi K3 Pro", isDefault: undefined },
    ]);
    expect(models?.[0]?.capabilities?.optionDescriptors?.map((d) => d.id)).toEqual(["thinking"]);
  });
});
