import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import simpleGit from "simple-git";
import { readManifest, writeManifest } from "@signoff/vault-core";
import { createVault, renameFeatureBridge } from "../../src/main/vault-bridge.js";

describe("renameFeatureBridge", () => {
  let projectRoot: string;
  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-renb-"));
    process.env.SIGNOFF_HOME = path.join(dir, "home");
    projectRoot = path.join(dir, "project");
    await fs.mkdir(projectRoot, { recursive: true });
  });
  afterEach(() => { delete process.env.SIGNOFF_HOME; });

  it("renames in the manifest and commits the change to the vault repo", async () => {
    const v = await createVault(projectRoot, "p");
    await simpleGit(v.path).addConfig("user.email", "me@o.c").addConfig("user.name", "Me");
    const m = await readManifest(v.path);
    m.features["old-name"] = {};
    await writeManifest(v.path, m);
    const res = await renameFeatureBridge(v.path, "old-name", "new-name");
    expect(res.conflict ?? false).toBe(false);
    const after = await readManifest(v.path);
    expect(after.features["new-name"]).toBeDefined();
    expect(after.features["old-name"]).toBeUndefined();
    const log = await simpleGit(v.path).log({ maxCount: 1 });
    expect(log.latest?.message).toContain("rename old-name");
  });
});
