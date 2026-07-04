import { describe, it, expect, beforeEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { VaultManager } from "../src/vault.js";
import { readVaultConfig, updateVaultConfig } from "../src/config.js";

async function tmpVault(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-cfg-"));
  process.env.SIGNOFF_HOME = path.join(dir, "home");
  const vaultDir = path.join(dir, ".signoff");
  await VaultManager.create(vaultDir, "demo");
  return vaultDir;
}

describe("vault config read/update", () => {
  let vaultDir: string;
  beforeEach(async () => { vaultDir = await tmpVault(); });

  it("reads the config written at create", async () => {
    const cfg = await readVaultConfig(vaultDir);
    expect(cfg.name).toBe("demo");
    expect(cfg.created_at).toBeTypeOf("string");
  });

  it("merges a patch and preserves unknown fields", async () => {
    // Simulate a config with an unknown future field.
    const p = path.join(vaultDir, "config.json");
    const raw = JSON.parse(await fs.readFile(p, "utf-8"));
    await fs.writeFile(p, JSON.stringify({ ...raw, futureField: 42 }, null, 2) + "\n");

    const updated = await updateVaultConfig(vaultDir, { alias: "Demo App", description: "notes" });
    expect(updated.alias).toBe("Demo App");
    expect(updated.description).toBe("notes");
    expect(updated.name).toBe("demo");

    const onDisk = JSON.parse(await fs.readFile(p, "utf-8"));
    expect(onDisk.futureField).toBe(42);       // unknown field preserved
    expect(onDisk.alias).toBe("Demo App");
  });

  it("can set the admins list", async () => {
    const updated = await updateVaultConfig(vaultDir, { admins: ["a@o.c", "b@o.c"] });
    expect(updated.admins).toEqual(["a@o.c", "b@o.c"]);
  });

  it("strips undefined patch keys instead of clobbering existing values", async () => {
    await updateVaultConfig(vaultDir, { alias: "Original" });
    const updated = await updateVaultConfig(vaultDir, { alias: undefined, description: "x" });
    expect(updated.alias).toBe("Original");
    expect(updated.description).toBe("x");

    const p = path.join(vaultDir, "config.json");
    const onDisk = JSON.parse(await fs.readFile(p, "utf-8"));
    expect(onDisk.alias).toBe("Original");
    expect(onDisk.description).toBe("x");
  });
});
