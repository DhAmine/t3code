import { ProviderDriverKind, type RuntimeMode } from "@t3tools/contracts";
import type { DeepSeekSettings } from "../settings.ts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as EffectAcpErrors from "effect-acp/errors";

import * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";

export const DEEPSEEK_DRIVER_KIND = ProviderDriverKind.make("deepseek");

export const DEEPSEEK_ACP_ARGS = ["--profile", "acp"] as const;

export const DEEPSEEK_SUPPORTED_RUNTIME_MODES = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
] as const satisfies ReadonlyArray<RuntimeMode>;

type DeepSeekAcpRuntimeSettings = Pick<DeepSeekSettings, "binaryPath">;

function buildDeepSeekAcpSpawnInput(
  settings: DeepSeekAcpRuntimeSettings | null | undefined,
  cwd: string,
  environment?: NodeJS.ProcessEnv,
  extraArgs?: ReadonlyArray<string>,
): AcpSessionRuntime.AcpSpawnInput {
  return {
    command: settings?.binaryPath || "dsh",
    args: [...DEEPSEEK_ACP_ARGS, ...(extraArgs ?? [])],
    cwd,
    ...(environment === undefined ? {} : { env: environment }),
  };
}

export interface DeepSeekAcpRuntimeInput extends Omit<
  AcpSessionRuntime.AcpSessionRuntimeOptions,
  "authMethodId" | "spawn"
> {
  readonly settings: DeepSeekAcpRuntimeSettings | null | undefined;
  readonly environment?: NodeJS.ProcessEnv;
  readonly extraArgs?: ReadonlyArray<string>;
}

export const makeDeepSeekAcpRuntime = Effect.fn("DeepSeekAcpSupport.makeDeepSeekAcpRuntime")(
  function* (
    input: DeepSeekAcpRuntimeInput,
  ): Effect.fn.Return<
    AcpSessionRuntime.AcpSessionRuntime["Service"],
    EffectAcpErrors.AcpError,
    ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | Scope.Scope
  > {
    const { settings, environment, extraArgs, ...runtimeOptions } = input;
    const context = yield* Layer.build(
      AcpSessionRuntime.layer({
        ...runtimeOptions,
        spawn: buildDeepSeekAcpSpawnInput(settings, input.cwd, environment, extraArgs),
      }),
    );
    return yield* Effect.service(AcpSessionRuntime.AcpSessionRuntime).pipe(Effect.provide(context));
  },
);
