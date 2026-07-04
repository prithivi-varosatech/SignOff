import { promises as fs } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "./types.js";

function configPath(vaultPath: string): string {
  return path.join(vaultPath, "config.json");
}

export async function readVaultConfig(vaultPath: string): Promise<VaultConfig> {
  const raw = await fs.readFile(configPath(vaultPath), "utf-8");
  return JSON.parse(raw) as VaultConfig;
}

type ConfigPatch = Partial<Pick<VaultConfig, "name" | "alias" | "description" | "admins">>;

/** Read-merge-write config.json, preserving any unknown fields already present.
 *  Patch keys whose value is `undefined` are dropped before merging, so e.g.
 *  `{ alias: undefined }` never clobbers an existing `alias` with a literal
 *  `undefined` — it is treated as "not provided" rather than "clear this field". */
export async function updateVaultConfig(vaultPath: string, patch: ConfigPatch): Promise<VaultConfig> {
  const raw = await fs.readFile(configPath(vaultPath), "utf-8");
  const current = JSON.parse(raw) as Record<string, unknown>;
  const definedEntries = Object.entries(patch).filter(([, v]) => v !== undefined);
  const next = { ...current, ...Object.fromEntries(definedEntries) };
  await fs.writeFile(configPath(vaultPath), JSON.stringify(next, null, 2) + "\n");
  return next as unknown as VaultConfig;
}
