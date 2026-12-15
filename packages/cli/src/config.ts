import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { Schema } from "effect";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

export const UserConfigSchema = Schema.Struct({
  serverUrl: Schema.String,
  token: Schema.String,
});

export type UserConfig = Schema.Schema.Type<typeof UserConfigSchema>;

export const LocalConfigSchema = Schema.Struct({
  projectId: Schema.String,
  projectKey: Schema.String,
  serverUrl: Schema.optionalKey(Schema.String),
  lastSeq: Schema.Number,
});

export type LocalConfig = Schema.Schema.Type<typeof LocalConfigSchema>;

export class ConfigError extends Schema.TaggedError<ConfigError>()("ConfigError", {
  message: Schema.String,
}) {}

const UserConfigJsonSchema = Schema.fromJsonString(UserConfigSchema);

export function userConfigPath(): string {
  return join(homedir(), ".triathlon", "config.json");
}

export function localDirPath(cwd = process.cwd()): string {
  return join(cwd, ".tri");
}

export function localConfigPath(cwd = process.cwd()): string {
  return join(localDirPath(cwd), "config.yaml");
}

export function readUserConfig(): UserConfig | null {
  const path = userConfigPath();

  if (!existsSync(path)) {
    return null;
  }

  const text = readFileSync(path, "utf8");

  return Schema.decodeUnknownSync(UserConfigJsonSchema)(text);
}

export function writeUserConfig(config: UserConfig): void {
  const path = userConfigPath();

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ serverUrl: config.serverUrl, token: config.token }, null, 2)}\n`,
    "utf8",
  );
}

export function readLocalConfig(cwd = process.cwd()): LocalConfig | null {
  const path = localConfigPath(cwd);

  if (!existsSync(path)) {
    return null;
  }

  const text = readFileSync(path, "utf8");
  const parsed = parseYaml(text);

  return Schema.decodeUnknownSync(LocalConfigSchema)(parsed);
}

export function writeLocalConfig(config: LocalConfig, cwd = process.cwd()): void {
  const path = localConfigPath(cwd);

  mkdirSync(dirname(path), { recursive: true });

  const value =
    config.serverUrl === undefined
      ? {
          projectId: config.projectId,
          projectKey: config.projectKey,
          lastSeq: config.lastSeq,
        }
      : {
          projectId: config.projectId,
          projectKey: config.projectKey,
          serverUrl: config.serverUrl,
          lastSeq: config.lastSeq,
        };

  writeFileSync(path, stringifyYaml(value, { lineWidth: 0 }), "utf8");
}
