import {
  type ModelCapabilities,
  type ServerProviderAuth,
  type ServerProviderModel,
} from "@t3tools/contracts";
import type { DeepSeekSettings } from "../settings.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { createModelCapabilities } from "@t3tools/shared/model";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import type * as HttpClient from "effect/http/HttpClient";
import type * as EffectAcpSchema from "effect-acp/compat";

import {
  acpProviderOptionDescriptors,
  flattenSelectChoices,
} from "@t3tools/provider-acp/server/sessionConfig";
import {
  AUTH_PROBE_TIMEOUT_MS,
  buildServerProvider,
  isCommandMissingCause,
  parseCliVersionResult,
  type ProviderProbeResult,
  providerModelsFromSettings,
  providerProbeEnvironment,
  resolveProviderProbeTimeoutMs,
  type ServerProviderDraft,
  spawnAndCollect,
} from "@t3tools/provider-core/server/snapshotProbe";
import {
  DEEPSEEK_DRIVER_KIND,
  DEEPSEEK_SUPPORTED_RUNTIME_MODES,
  makeDeepSeekAcpRuntime,
} from "./acpSupport.ts";
import { deepSeekApiKeyFromCredentialsYaml, probeDeepSeekBalance } from "./balance.ts";

const DEEPSEEK_PRESENTATION = {
  displayName: "DeepSeek Harness",
  showInteractionModeToggle: false,
  supportedRuntimeModes: DEEPSEEK_SUPPORTED_RUNTIME_MODES,
} as const;
const EMPTY_CAPABILITIES: ModelCapabilities = createModelCapabilities({ optionDescriptors: [] });
const DEEPSEEK_DEFAULT_MODEL_SLUG = "default";
const DEEPSEEK_BUILT_IN_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: DEEPSEEK_DEFAULT_MODEL_SLUG,
    name: "DeepSeek default",
    isCustom: false,
    isDefault: true,
    capabilities: EMPTY_CAPABILITIES,
  },
];
const DEEPSEEK_API_KEY_ENV = "DEEPSEEK_API_KEY";
const VERSION_PROBE_TIMEOUT_MS = 10_000;
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const deepseekModels = (
  settings: DeepSeekSettings,
  listed: ReadonlyArray<ServerProviderModel> = DEEPSEEK_BUILT_IN_MODELS,
) => providerModelsFromSettings(listed, settings.customModels, EMPTY_CAPABILITIES);

const snapshot = (
  settings: DeepSeekSettings,
  checkedAt: string,
  probe: ProviderProbeResult,
  listed?: ReadonlyArray<ServerProviderModel>,
) =>
  buildServerProvider({
    driver: DEEPSEEK_DRIVER_KIND,
    presentation: DEEPSEEK_PRESENTATION,
    enabled: settings.enabled,
    checkedAt,
    models: deepseekModels(settings, listed),
    probe,
  });

export const buildInitialDeepSeekProviderSnapshot = Effect.fn(
  "DeepSeekProvider.buildInitialDeepSeekProviderSnapshot",
)(function* (settings: DeepSeekSettings): Effect.fn.Return<ServerProviderDraft> {
  const now = yield* DateTime.now;
  return snapshot(settings, DateTime.formatIso(now), {
    installed: settings.enabled,
    version: null,
    status: "warning",
    auth: { status: "unknown" },
    message: settings.enabled
      ? "Checking DeepSeek Harness CLI availability..."
      : "DeepSeek Harness is disabled in T3 Code settings.",
  });
});

const runDeepSeekCli = Effect.fn("DeepSeekProvider.runDeepSeekCli")(function* (
  settings: DeepSeekSettings,
  args: ReadonlyArray<string>,
  environment: NodeJS.ProcessEnv,
) {
  const command = settings.binaryPath || "dsh";
  const spawnCommand = yield* resolveSpawnCommand(command, args, { env: environment });
  return yield* spawnAndCollect(
    command,
    ChildProcess.make(spawnCommand.command, spawnCommand.args, {
      env: environment,
      shell: spawnCommand.shell,
    }),
  );
});

const detectDeepSeekAuth = Effect.fn("DeepSeekProvider.detectAuth")(function* (
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<ServerProviderAuth, never, FileSystem.FileSystem | Path.Path> {
  if (environment[DEEPSEEK_API_KEY_ENV]?.trim()) {
    return { status: "authenticated", type: "api_key", label: "DeepSeek API key" };
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const dshHome = environment.DSH_HOME?.trim() || path.join(home, ".dsh");
  const hasCredentials = yield* fs
    .exists(path.join(dshHome, ".credentials.yaml"))
    .pipe(Effect.orElseSucceed(() => false));
  if (hasCredentials) {
    return { status: "authenticated", label: "DeepSeek Harness" };
  }
  return { status: "unknown" };
});

const readDeepSeekApiKey = Effect.fn("DeepSeekProvider.readApiKey")(function* (
  environment: NodeJS.ProcessEnv,
) {
  const envKey = environment[DEEPSEEK_API_KEY_ENV]?.trim();
  if (envKey) return envKey;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const dshHome = environment.DSH_HOME?.trim() || path.join(home, ".dsh");
  const text = yield* fs
    .readFileString(path.join(dshHome, ".credentials.yaml"))
    .pipe(Effect.orElseSucceed(() => ""));
  return deepSeekApiKeyFromCredentialsYaml(text);
});

export function deepseekModelsFromConfigOptions(
  configOptions: ReadonlyArray<EffectAcpSchema.SessionConfigOption>,
): ReadonlyArray<ServerProviderModel> | undefined {
  const modelOption = configOptions.find(
    (option): option is Extract<EffectAcpSchema.SessionConfigOption, { readonly type: "select" }> =>
      option.type === "select" && (option.category === "model" || option.id === "model"),
  );
  if (modelOption === undefined) return undefined;

  const optionDescriptors = acpProviderOptionDescriptors({
    configOptions,
    modeState: undefined,
  });
  const capabilities = createModelCapabilities({ optionDescriptors });
  const choices = flattenSelectChoices(modelOption.options);
  if (choices.length === 0) return undefined;

  const seen = new Set<string>();
  const models: Array<ServerProviderModel> = [];
  for (const choice of choices) {
    const slug = choice.value.trim();
    if (slug.length === 0 || seen.has(slug)) continue;
    seen.add(slug);
    models.push({
      slug,
      name: choice.name.trim() || slug,
      isCustom: false,
      ...(slug === modelOption.currentValue ? { isDefault: true } : {}),
      capabilities,
    });
  }
  return models.length > 0 ? models : undefined;
}

/**
 * Probes `dsh --profile acp` for advertised models and reasoning options in an
 * isolated temporary session directory. DeepSeek persists `session/new` before
 * any prompt and does not advertise `session/delete`.
 */
const probeDeepSeekModels = Effect.fn("DeepSeekProvider.probeModels")(function* (
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-dsh-probe-" });
  const patchPath = path.join(directory, "probe.json");
  const patch = yield* encodeJson([
    { id: "session-persistence-jsonl", config: { root: path.join(directory, "sessions") } },
    { id: "session-projection-cache", disabled: true },
  ]);
  yield* fs.writeFileString(patchPath, patch);

  const runtime = yield* makeDeepSeekAcpRuntime({
    settings,
    environment,
    extraArgs: ["--patch", patchPath],
    cwd: yield* HostProcess.WorkingDirectory,
    clientInfo: { name: "t3-code-provider-probe", version: "0.0.0" },
  });
  const started = yield* runtime.start();
  const configOptions = yield* runtime.getConfigOptions;
  yield* runtime.closeSession(started.sessionId).pipe(Effect.ignore);
  return deepseekModelsFromConfigOptions(configOptions);
}, Effect.scoped);

export const checkDeepSeekProviderStatus = Effect.fn("checkDeepSeekProviderStatus")(function* (
  settings: DeepSeekSettings,
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<
  ServerProviderDraft,
  never,
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | SecureRandom.SecureRandom
> {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  if (!settings.enabled) {
    return snapshot(settings, checkedAt, {
      installed: false,
      version: null,
      status: "warning",
      auth: { status: "unknown" },
      message: "DeepSeek Harness is disabled in T3 Code settings.",
    });
  }

  const probeEnvironment = providerProbeEnvironment(environment);
  const versionResult = yield* runDeepSeekCli(settings, ["--version"], probeEnvironment).pipe(
    Effect.timeoutOption(
      resolveProviderProbeTimeoutMs("deepseek", VERSION_PROBE_TIMEOUT_MS, environment),
    ),
    Effect.result,
  );
  if (Result.isFailure(versionResult) || Option.isNone(versionResult.success)) {
    const missing = Result.isFailure(versionResult) && isCommandMissingCause(versionResult.failure);
    return snapshot(settings, checkedAt, {
      installed: !missing,
      version: null,
      status: "error",
      auth: { status: "unknown" },
      message: missing
        ? "DeepSeek Harness CLI (`dsh`) is not installed or not on PATH."
        : "Failed to run `dsh --version`.",
    });
  }
  const versionOutput = versionResult.success.value;
  const version = parseCliVersionResult(versionOutput);
  if (versionOutput.code !== 0) {
    return snapshot(settings, checkedAt, {
      installed: true,
      version,
      status: "error",
      auth: { status: "unknown" },
      message: "DeepSeek Harness CLI is installed but failed to run.",
    });
  }

  const auth = yield* detectDeepSeekAuth(environment);
  const listed = yield* probeDeepSeekModels(settings, probeEnvironment).pipe(
    Effect.timeoutOption(
      resolveProviderProbeTimeoutMs("deepseek", AUTH_PROBE_TIMEOUT_MS, environment),
    ),
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  );

  const effectiveAuth: ServerProviderAuth =
    auth.status === "authenticated"
      ? auth
      : listed !== undefined && listed.length > 0
        ? { status: "authenticated", label: "DeepSeek Harness" }
        : auth;
  const usageLimits =
    effectiveAuth.status === "authenticated"
      ? yield* readDeepSeekApiKey(environment).pipe(
          Effect.flatMap((apiKey) =>
            apiKey === undefined
              ? Effect.undefined
              : probeDeepSeekBalance({
                  apiKey,
                  checkedAt,
                  baseUrl: environment.DEEPSEEK_BASE_URL,
                }),
          ),
        )
      : undefined;

  return snapshot(
    settings,
    checkedAt,
    {
      installed: true,
      version,
      status: effectiveAuth.status === "authenticated" ? "ready" : "warning",
      auth: effectiveAuth,
      ...(usageLimits === undefined ? {} : { usageLimits }),
      ...(effectiveAuth.status === "authenticated"
        ? {}
        : {
            message:
              "Set DEEPSEEK_API_KEY in Environment settings or sign in with DeepSeek Harness (`dsh`).",
          }),
    },
    listed,
  );
});
