import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

const COMMAND = "fast";
const FLAG = "fast";
const CONFIG_FILE_NAME = "pi-codex-fast-mode.json";
const SERVICE_TIER = "priority";
const DEFAULT_MODELS = ["openai-codex/gpt-5.4", "openai-codex/gpt-5.5"] as const;
const COMMAND_ARGS = ["on", "off", "status"] as const;

type FastConfig = {
  enabled?: boolean;
  persistState?: boolean;
  models?: string[];
};

type ResolvedConfig = {
  path: string;
  enabled: boolean;
  persistState: boolean;
  models: string[];
};

type ModelRef = NonNullable<ExtensionContext["model"]>;

type JsonObject = Record<string, unknown>;

const DEFAULT_CONFIG: Required<FastConfig> = {
  enabled: false,
  persistState: true,
  models: [...DEFAULT_MODELS],
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeModels(value: unknown, fallback: readonly string[] = DEFAULT_MODELS): string[] {
  if (!Array.isArray(value)) return [...fallback];

  const seen = new Set<string>();
  const models: string[] = [];

  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const normalized = entry.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    models.push(normalized);
  }

  return models.length > 0 ? models : [...fallback];
}

function readConfig(path: string): FastConfig {
  if (!existsSync(path)) return {};

  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!isObject(parsed)) return {};

    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : undefined,
      persistState: typeof parsed.persistState === "boolean" ? parsed.persistState : undefined,
      models: Array.isArray(parsed.models) ? normalizeModels(parsed.models) : undefined,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[pi-codex-fast-mode] Failed to read ${path}: ${message}`);
    return {};
  }
}

function writeConfig(path: string, config: Required<FastConfig>): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function getConfigPaths(cwd: string): { project: string; global: string } {
  return {
    project: join(cwd, ".pi", "extensions", CONFIG_FILE_NAME),
    global: join(getAgentDir() || join(homedir(), ".pi", "agent"), "extensions", CONFIG_FILE_NAME),
  };
}

function resolveConfig(ctx: ExtensionContext): ResolvedConfig {
  const cwd = ctx.cwd || process.cwd();
  const paths = getConfigPaths(cwd);
  const globalConfig = readConfig(paths.global);
  const projectConfig = readConfig(paths.project);
  const selectedPath = existsSync(paths.project) ? paths.project : paths.global;
  const merged = { ...DEFAULT_CONFIG, ...globalConfig, ...projectConfig };

  return {
    path: selectedPath,
    enabled: merged.enabled,
    persistState: merged.persistState,
    models: normalizeModels(merged.models),
  };
}

function currentModelKey(model: ExtensionContext["model"]): string {
  return model ? `${model.provider}/${model.id}` : "no model";
}

function isCodexResponsesModel(model: ExtensionContext["model"]): model is ModelRef {
  if (!model) return false;
  const api = String((model as { api?: unknown }).api ?? "");
  return model.provider === "openai-codex" && (api === "" || api === "openai-codex-responses");
}

function isConfiguredModel(model: ExtensionContext["model"], models: readonly string[]): boolean {
  if (!isCodexResponsesModel(model)) return false;

  const bare = model.id.toLowerCase();
  const qualified = `${model.provider}/${model.id}`.toLowerCase();
  return models.some((entry) => {
    const normalized = entry.trim().toLowerCase();
    return normalized === bare || normalized === qualified;
  });
}

function describeState(ctx: ExtensionContext, enabled: boolean, models: readonly string[]): string {
  const model = currentModelKey(ctx.model);

  if (!enabled) {
    return `Codex fast mode is off. Current model: ${model}.`;
  }

  if (isConfiguredModel(ctx.model, models)) {
    return `Codex fast mode is on for ${model} (${SERVICE_TIER} service tier).`;
  }

  return `Codex fast mode is on, but ${model} is not configured. Configured models: ${models.join(", ")}.`;
}

function applyServiceTier(payload: unknown): unknown {
  if (!isObject(payload)) return payload;
  return { ...payload, service_tier: SERVICE_TIER };
}

function toPersistedConfig(config: ResolvedConfig, enabled: boolean): Required<FastConfig> {
  return {
    enabled,
    persistState: config.persistState,
    models: [...config.models],
  };
}

export default function codexFastMode(pi: ExtensionAPI): void {
  let enabled = DEFAULT_CONFIG.enabled;
  let config: ResolvedConfig | undefined;

  function refresh(ctx: ExtensionContext): ResolvedConfig {
    config = resolveConfig(ctx);
    return config;
  }

  function getConfig(ctx: ExtensionContext): ResolvedConfig {
    return config ?? refresh(ctx);
  }

  function setEnabled(ctx: ExtensionContext, nextEnabled: boolean): void {
    const nextConfig = refresh(ctx);
    enabled = nextEnabled;

    if (nextConfig.persistState) {
      writeConfig(nextConfig.path, toPersistedConfig(nextConfig, enabled));
    }
  }

  pi.registerFlag(FLAG, {
    description: "Enable Codex fast mode for this session",
    type: "boolean",
    default: false,
  });

  pi.registerCommand(COMMAND, {
    description: "Toggle OpenAI Codex fast mode (service_tier=priority)",
    getArgumentCompletions: (prefix) => {
      const normalized = prefix.trim().toLowerCase();
      if (normalized.includes(" ")) return null;
      const matches = COMMAND_ARGS.filter((arg) => arg.startsWith(normalized));
      return matches.length > 0 ? matches.map((arg) => ({ value: arg, label: arg })) : null;
    },
    handler: async (args, ctx) => {
      const arg = args.trim().toLowerCase();

      if (arg === "status") {
        const currentConfig = refresh(ctx);
        ctx.ui.notify(describeState(ctx, enabled, currentConfig.models), "info");
        return;
      }

      if (arg === "on" || arg === "off" || arg === "") {
        const nextEnabled = arg === "" ? !enabled : arg === "on";
        setEnabled(ctx, nextEnabled);
        ctx.ui.notify(describeState(ctx, enabled, getConfig(ctx).models), nextEnabled ? "warning" : "info");
        return;
      }

      ctx.ui.notify("Usage: /fast [on|off|status]", "warning");
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    const currentConfig = refresh(ctx);
    enabled = currentConfig.enabled;

    if (pi.getFlag(FLAG) === true) {
      enabled = true;
    }

    if (enabled) {
      ctx.ui.notify(describeState(ctx, enabled, currentConfig.models), "info");
    }
  });

  pi.on("before_provider_request", (event, ctx) => {
    const currentConfig = getConfig(ctx);

    if (!enabled || !isConfiguredModel(ctx.model, currentConfig.models)) {
      return;
    }

    return applyServiceTier(event.payload);
  });
}

export const _test = {
  DEFAULT_CONFIG,
  DEFAULT_MODELS,
  SERVICE_TIER,
  normalizeModels,
  isConfiguredModel,
  applyServiceTier,
};
