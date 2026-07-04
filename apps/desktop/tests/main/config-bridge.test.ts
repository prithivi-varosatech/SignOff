import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import simpleGit from "simple-git";
import { VaultManager } from "@signoff/vault-core";
import { readConfigBridge, updateConfigBridge } from "../../src/main/vault-bridge";

async function tmpVault(email: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-cfgb-"));
  process.env.SIGNOFF_HOME = path.join(dir, "home");
  const vaultDir = path.join(dir, ".signoff");
  await VaultManager.create(vaultDir, "demo");
  const git = simpleGit(vaultDir);
  await git.addConfig("user.email", email);
  await git.addConfig("user.name", "Tester");
  return vaultDir;
}

describe("config bridge admin guard", () => {
  let vaultDir: string;
  beforeEach(async () => { vaultDir = await tmpVault("admin@o.c"); });
  afterEach(() => { delete process.env.SIGNOFF_HOME; });

  it("bootstraps admins without a guard (empty list is unrestricted)", async () => {
    const cfg = await updateConfigBridge(vaultDir, { admins: ["admin@o.c"] });
    expect(cfg.admins).toEqual(["admin@o.c"]);
  });

  it("rejects an admin-list change by a non-admin", async () => {
    await updateConfigBridge(vaultDir, { admins: ["admin@o.c"] });
    // switch identity to a non-admin
    await simpleGit(vaultDir).addConfig("user.email", "intruder@o.c");
    await expect(updateConfigBridge(vaultDir, { admins: ["intruder@o.c"] }))
      .rejects.toThrow(/E_NOT_ADMIN|not an admin/i);
  });

  it("allows non-critical metadata edits by anyone", async () => {
    await updateConfigBridge(vaultDir, { admins: ["admin@o.c"] });
    await simpleGit(vaultDir).addConfig("user.email", "someone@o.c");
    const cfg = await updateConfigBridge(vaultDir, { alias: "Renamed" });
    expect(cfg.alias).toBe("Renamed");
  });

  it("rejects a patch that would remove the last admin", async () => {
    await updateConfigBridge(vaultDir, { admins: ["admin@o.c"] });
    await expect(updateConfigBridge(vaultDir, { admins: [] }))
      .rejects.toThrow(/last admin/i);
  });

  it("a no-op save with the same value does not throw", async () => {
    await updateConfigBridge(vaultDir, { alias: "X" });
    await expect(updateConfigBridge(vaultDir, { alias: "X" })).resolves.toBeDefined();
  });
});
