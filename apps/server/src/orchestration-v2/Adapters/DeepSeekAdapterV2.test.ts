import { describe, expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import { AcpScript, makeAcpContractDriver } from "@t3tools/provider-acp/testing";
import { DeepSeekSettings } from "@t3tools/provider-deepseek/settings";
import {
  DEEPSEEK_DRIVER_KIND,
  deepseekModelsFromConfigOptions,
  makeDeepSeekAdapterV2,
} from "@t3tools/provider-deepseek/testing";
import * as AdapterContract from "@t3tools/provider-testing/adapterContract";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const ENABLED_DEEPSEEK_SETTINGS = Schema.decodeSync(DeepSeekSettings)({ enabled: true });
const DEFAULT_MODEL = '["deepseek-official","deepseek-v4-flash"]';
const PRO_MODEL = '["deepseek-official","deepseek-v4-pro"]';

AdapterContract.suite(
  "DeepSeekAdapterV2",
  makeAcpContractDriver({
    driver: DEEPSEEK_DRIVER_KIND,
    defaultModel: DEFAULT_MODEL,
    runtimeDefaults: {
      configOptions: [
        AcpScript.selectOption("model", "model", DEFAULT_MODEL, [DEFAULT_MODEL, PRO_MODEL]),
        AcpScript.selectOption("reasoning_effort", "thought_level", "high", [
          "off",
          "low",
          "high",
          "max",
        ]),
      ],
    },
    makeAdapter: ({ attach }) =>
      Effect.gen(function* () {
        const selfInvocation = yield* resolveSelfInvocation();
        return yield* makeDeepSeekAdapterV2({
          instanceId: ProviderInstanceId.make("deepseek-contract"),
          settings: ENABLED_DEEPSEEK_SETTINGS,
          environment: {},
          selfInvocation,
          makeRuntime: (input) => Effect.succeed(attach(input)),
        });
      }),
  }),
);

describe("deepseekModelsFromConfigOptions", () => {
  it("flattens grouped DeepSeek model options and attaches reasoning_effort", () => {
    const models = deepseekModelsFromConfigOptions([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: DEFAULT_MODEL,
        options: [
          {
            groupId: "deepseek-official",
            name: "DeepSeek API",
            options: [
              { value: DEFAULT_MODEL, name: "deepseek-v4-flash" },
              { value: PRO_MODEL, name: "DeepSeek-V4-Pro" },
            ],
          },
        ],
      },
      {
        id: "reasoning_effort",
        name: "Reasoning effort",
        category: "thought_level",
        type: "select",
        currentValue: "high",
        options: [
          { value: "off", name: "Off" },
          { value: "low", name: "Low" },
          { value: "high", name: "High" },
          { value: "max", name: "Max" },
        ],
      },
    ]);

    expect(models?.map((m) => ({ slug: m.slug, name: m.name, isDefault: m.isDefault }))).toEqual([
      { slug: DEFAULT_MODEL, name: "deepseek-v4-flash", isDefault: true },
      { slug: PRO_MODEL, name: "DeepSeek-V4-Pro", isDefault: undefined },
    ]);
    expect(models?.[0]?.capabilities?.optionDescriptors?.map((d) => d.id)).toEqual([
      "reasoning_effort",
    ]);
  });
});
