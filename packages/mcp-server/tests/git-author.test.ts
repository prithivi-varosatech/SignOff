import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { simpleGit } from "simple-git";
import { VaultManager } from "@signoff/vault-core";
import { resolveGitAuthor } from "../src/tools/git-author.js";

let tmpDir: string;
let vaultPath: string;
let projectRoot: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-mcp-author-"));
  // vaultPath is <tmp>/project/.signoff so project root is <tmp>/project/
  vaultPath = path.join(tmpDir, "project", ".signoff");
  projectRoot = path.dirname(vaultPath);
  process.env.SIGNOFF_HOME = path.join(tmpDir, ".signoff");
  await VaultManager.create(vaultPath, "p");
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  delete process.env.SIGNOFF_HOME;
});

describe("resolveGitAuthor", () => {
  it("returns the identity configured in the project root repo", async () => {
    // Make the project root a git repo with its own local identity so we can
    // prove resolution happens against the project root, not the vault repo.
    await simpleGit(projectRoot).init();
    await simpleGit(projectRoot).addConfig("user.name", "Ada Lovelace");
    await simpleGit(projectRoot).addConfig("user.email", "ada@example.com");

    const author = await resolveGitAuthor(vaultPath);
    expect(author).toEqual({ name: "Ada Lovelace", email: "ada@example.com" });
  });

  it("throws (fails closed) when no git identity is available", async () => {
    // Strip global/system git config so no identity can be resolved anywhere.
    const savedGlobal = process.env.GIT_CONFIG_GLOBAL;
    const savedSystem = process.env.GIT_CONFIG_SYSTEM;
    process.env.GIT_CONFIG_GLOBAL = "/dev/null";
    process.env.GIT_CONFIG_SYSTEM = "/dev/null";
    try {
      await expect(resolveGitAuthor(vaultPath)).rejects.toThrow(/git identity|user\.name|user\.email/i);
    } finally {
      if (savedGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = savedGlobal;
      if (savedSystem === undefined) delete process.env.GIT_CONFIG_SYSTEM;
      else process.env.GIT_CONFIG_SYSTEM = savedSystem;
    }
  });

  it("does NOT fabricate the unknown@local placeholder", async () => {
    const savedGlobal = process.env.GIT_CONFIG_GLOBAL;
    const savedSystem = process.env.GIT_CONFIG_SYSTEM;
    process.env.GIT_CONFIG_GLOBAL = "/dev/null";
    process.env.GIT_CONFIG_SYSTEM = "/dev/null";
    try {
      let resolved: { name: string; email: string } | undefined;
      try {
        resolved = await resolveGitAuthor(vaultPath);
      } catch {
        resolved = undefined;
      }
      expect(resolved?.email).not.toBe("unknown@local");
    } finally {
      if (savedGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = savedGlobal;
      if (savedSystem === undefined) delete process.env.GIT_CONFIG_SYSTEM;
      else process.env.GIT_CONFIG_SYSTEM = savedSystem;
    }
  });
});
