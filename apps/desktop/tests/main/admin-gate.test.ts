import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import simpleGit from "simple-git";
import { VaultManager, readWorkflows } from "@signoff/vault-core";
import { updateConfigBridge, writeVaultWorkflows } from "../../src/main/vault-bridge.js";

async function tmpVault(email: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-gate-"));
  process.env.SIGNOFF_HOME = path.join(dir, "home");
  const vaultDir = path.join(dir, ".signoff");
  await VaultManager.create(vaultDir, "demo");
  const git = simpleGit(vaultDir);
  await git.addConfig("user.email", email);
  await git.addConfig("user.name", "Tester");
  return vaultDir;
}

describe("admin gate on critical writes", () => {
  let vaultDir: string;
  beforeEach(async () => {
    vaultDir = await tmpVault("admin@o.c");
    await updateConfigBridge(vaultDir, { admins: ["admin@o.c"] });
  });
  afterEach(() => { delete process.env.SIGNOFF_HOME; });

  it("lets an admin write workflows", async () => {
    const wf = await readWorkflows(vaultDir);
    wf.spec.required_approvers = ["admin@o.c"];
    await expect(writeVaultWorkflows(vaultDir, wf)).resolves.toBeUndefined();
  });

  it("blocks a non-admin from writing workflows", async () => {
    await simpleGit(vaultDir).addConfig("user.email", "intruder@o.c");
    const wf = await readWorkflows(vaultDir);
    await expect(writeVaultWorkflows(vaultDir, wf)).rejects.toThrow(/E_NOT_ADMIN|not an admin/i);
  });
});
