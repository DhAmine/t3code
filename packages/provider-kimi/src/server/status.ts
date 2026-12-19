import {
  type ModelCapabilities,
  type ServerProviderAuth,
  type ServerProviderModel,
} from "@t3tools/contracts";
import type { KimiSettings } from "../settings.ts";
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
  KIMI_DRIVER_KIND,
  KIMI_SUPPORTED_RUNTIME_MODES,
  makeKimiAcpRuntime,
} from "./acpSupport.ts";
import { kimiApiAuthFromConfig, probeKimiBalance } from "./balance.ts";

const KIMI_PRESENTATION = {
  displayName: "Kimi Code",
  showInteractionModeToggle: false,
  supportedRuntimeModes: KIMI_SUPPORTED_RUNTIME_MODES,
} as const;
const EMPTY_CAPABILITIES: ModelCapabilities = createModelCapabilities({ optionDescriptors: [] });
const KIMI_DEFAULT_MODEL_SLUG = "default";
const KIMI_BUILT_IN_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: KIMI_DEFAULT_MODEL_SLUG,
    name: "Kimi default",
    isCustom: false,
    isDefault: true,
    capabilities: EMPTY_CAPABILITIES,
  },
];
const KIMI_API_KEY_ENV = "KIMI_API_KEY";
const MOONSHOT_API_KEY_ENV = "MOONSHOT_API_KEY";
const VERSION_PROBE_TIMEOUT_MS = 10_000;

const kimiModels = (
  settings: KimiSettings,
  listed: ReadonlyArray<ServerProviderModel> = KIMI_BUILT_IN_MODELS,
) => providerModelsFromSettings(listed, settings.customModels, EMPTY_CAPABILITIES);

const snapshot = (
  settings: KimiSettings,
  checkedAt: string,
  probe: ProviderProbeResult,
  listed?: ReadonlyArray<ServerProviderModel>,
) =>
  buildServerProvider({
    driver: KIMI_DRIVER_KIND,
    presentation: KIMI_PRESENTATION,
    enabled: settings.enabled,
    checkedAt,
    models: kimiModels(settings, listed),
    probe,
  });

export const buildInitialKimiProviderSnapshot = Effect.fn(
  "KimiProvider.buildInitialKimiProviderSnapshot",
)(function* (settings: KimiSettings): Effect.fn.Return<ServerProviderDraft> {
  const now = yield* DateTime.now;
  return snapshot(settings, DateTime.formatIso(now), {
    installed: settings.enabled,
    version: null,
    status: "warning",
    auth: { status: "unknown" },
    message: settings.enabled
      ? "Checking Kimi Code CLI availability..."
      : "Kimi Code is disabled in T3 Code settings.",
  });
});

const runKimiCli = Effect.fn("KimiProvider.runKimiCli")(function* (
  settings: KimiSettings,
  args: ReadonlyArray<string>,
  environment: NodeJS.ProcessEnv,
) {
  const command = settings.binaryPath || "kimi";
  const spawnCommand = yield* resolveSpawnCommand(command, args, { env: environment });
  return yield* spawnAndCollect(
    command,
    ChildProcess.make(spawnCommand.command, spawnCommand.args, {
      env: environment,
      shell: spawnCommand.shell,
    }),
  );
});

const detectKimiAuth = Effect.fn("KimiProvider.detectAuth")(function* (
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<ServerProviderAuth, never, FileSystem.FileSystem | Path.Path> {
  if (environment[KIMI_API_KEY_ENV]?.trim() || environment[MOONSHOT_API_KEY_ENV]?.trim()) {
    return { status: "authenticated", type: "api_key", label: "Kimi API key" };
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const kimiHome = environment.KIMI_CODE_HOME?.trim() || path.join(home, ".kimi-code");
  const hasCredentials = yield* Effect.forEach(
    ["credentials.json", "config.toml"],
    (file) => fs.exists(path.join(kimiHome, file)).pipe(Effect.orElseSucceed(() => false)),
    { concurrency: "unbounded" },
  ).pipe(Effect.map((results) => results.some(Boolean)));
  if (hasCredentials) {
    return { status: "authenticated", label: "Kimi Code" };
  }
  return { status: "unknown" };
});

const readKimiApiAuth = Effect.fn("KimiProvider.readApiAuth")(function* (
  environment: NodeJS.ProcessEnv,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const kimiHome = environment.KIMI_CODE_HOME?.trim() || path.join(home, ".kimi-code");
  const configText = yield* fs
    .readFileString(path.join(kimiHome, "config.toml"))
    .pipe(Effect.orElseSucceed(() => ""));
  const config = kimiApiAuthFromConfig(configText);
  const apiKey =
    environment[KIMI_API_KEY_ENV]?.trim() ||
    environment[MOONSHOT_API_KEY_ENV]?.trim() ||
    config?.apiKey;
  if (!apiKey) return undefined;
  const baseUrl =
    environment.KIMI_BASE_URL?.trim() || environment.MOONSHOT_BASE_URL?.trim() || config?.baseUrl;
  return { apiKey, baseUrl };
});

export function kimiModelsFromConfigOptions(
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

const probeKimiModels = Effect.fn("KimiProvider.probeModels")(function* (
  settings: KimiSettings,
  environment: NodeJS.ProcessEnv,
) {
  const runtime = yield* makeKimiAcpRuntime({
    settings,
    environment,
    cwd: yield* HostProcess.WorkingDirectory,
    clientInfo: { name: "t3-code-provider-probe", version: "0.0.0" },
  });
  const started = yield* runtime.start();
  const configOptions = yield* runtime.getConfigOptions;
  yield* runtime.deleteSession(started.sessionId).pipe(
    Effect.catch(() => runtime.closeSession(started.sessionId)),
    Effect.ignore,
  );
  return kimiModelsFromConfigOptions(configOptions);
}, Effect.scoped);

export const checkKimiProviderStatus = Effect.fn("checkKimiProviderStatus")(function* (
  settings: KimiSettings,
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
      message: "Kimi Code is disabled in T3 Code settings.",
    });
  }

  const probeEnvironment = providerProbeEnvironment(environment);
  const versionResult = yield* runKimiCli(settings, ["--version"], probeEnvironment).pipe(
    Effect.timeoutOption(
      resolveProviderProbeTimeoutMs("kimi", VERSION_PROBE_TIMEOUT_MS, environment),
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
        ? "Kimi Code CLI (`kimi`) is not installed or not on PATH."
        : "Failed to run `kimi --version`.",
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
      message: "Kimi Code CLI is installed but failed to run.",
    });
  }

  const auth = yield* detectKimiAuth(environment);
  const listed =
    auth.status === "authenticated"
      ? yield* probeKimiModels(settings, probeEnvironment).pipe(
          Effect.timeoutOption(
            resolveProviderProbeTimeoutMs("kimi", AUTH_PROBE_TIMEOUT_MS, environment),
          ),
          Effect.map(Option.getOrUndefined),
          Effect.orElseSucceed(() => undefined),
        )
      : undefined;
  const usageLimits =
    auth.status === "authenticated"
      ? yield* readKimiApiAuth(environment).pipe(
          Effect.flatMap((apiAuth) =>
            apiAuth === undefined
              ? Effect.undefined
              : probeKimiBalance({
                  apiKey: apiAuth.apiKey,
                  baseUrl: apiAuth.baseUrl,
                  checkedAt,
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
      status: auth.status === "authenticated" ? "ready" : "warning",
      auth,
      ...(usageLimits === undefined ? {} : { usageLimits }),
      ...(auth.status === "authenticated"
        ? {}
        : {
            message:
              "Sign in with Kimi Code (`kimi` -> `/login`) or set KIMI_API_KEY in Environment settings.",
          }),
    },
    listed,
  );
});
