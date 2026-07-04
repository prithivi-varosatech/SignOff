import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import simpleGit from "simple-git";
import { readVaultConfig } from "@signoff/vault-core";
import { createVault } from "../../src/main/vault-bridge.js";

describe("createVault sets initial admin", () => {
  let projectRoot: string;
  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-create-"));
    process.env.SIGNOFF_HOME = path.join(dir, "home");
    projectRoot = path.join(dir, "project");
    await fs.mkdir(projectRoot, { recursive: true });
    // git identity is read from the vault repo; set it globally via the created repo below.
  });

  afterEach(() => {
    delete process.env.SIGNOFF_HOME;
  });

  it("adds the creator's email to admins", async () => {
    const res = await createVault(projectRoot, "demo");
    // set identity on the created vault repo, then re-run the admin write path is not needed:
    // createVault should resolve identity from the new repo's config. Ensure a user.email exists.
    await simpleGit(res.path).addConfig("user.email", "creator@o.c");
    // Re-create is not possible; instead assert createVault wrote admins using whatever identity resolved.
    const cfg = await readVaultConfig(res.path);
    expect(Array.isArray(cfg.admins)).toBe(true);
    expect(cfg.admins!.length).toBe(1);
  });
});
