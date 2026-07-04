import { describe, it, expect, beforeEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  VaultManager, renameFeature, readManifest, writeManifest,
  readApproval, writeApproval, readActiveFeature, writeActiveFeature,
  commentsRelPath, approvalFilePath,
} from "../src/index.js";

let vaultPath: string;
let projectRoot: string;

beforeEach(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-rename-"));
  process.env.SIGNOFF_HOME = path.join(dir, "home");
  projectRoot = path.join(dir, "project");
  vaultPath = path.join(projectRoot, ".signoff");
  await fs.mkdir(projectRoot, { recursive: true });
  await VaultManager.create(vaultPath, "p");
  // seed a feature with a spec approval and a comments file
  const m = await readManifest(vaultPath);
  m.features["old-name"] = { spec: "docs/specs/old-name-design.md", tags: ["x"] };
  await writeManifest(vaultPath, m);
  await writeApproval(vaultPath, {
    document: "docs/specs/old-name-design.md", feature: "old-name", type: "spec",
    workflow: "spec", status: "approved",
    reviewers: { "r@o.c": { status: "approved", at: "2026-07-04T00:00:00Z", content_hash: "h1" } },
    history: [{ action: "approved", by: "r@o.c", at: "2026-07-04T00:00:00Z", message: null, content_hash: "h1" }],
  });
  await fs.mkdir(path.join(vaultPath, "comments"), { recursive: true });
  await fs.writeFile(path.join(vaultPath, commentsRelPath("old-name", "spec")),
    JSON.stringify({ version: 1, threads: [] }));
});

describe("renameFeature", () => {
  it("moves manifest entry with all metadata", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    const m = await readManifest(vaultPath);
    expect(m.features["old-name"]).toBeUndefined();
    expect(m.features["new-name"]).toEqual({ spec: "docs/specs/old-name-design.md", tags: ["x"] });
  });

  it("moves the approval record, preserving status and appending a renamed history entry", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect(await readApproval(vaultPath, "old-name", "spec")).toBeNull();
    const rec = await readApproval(vaultPath, "new-name", "spec");
    expect(rec?.feature).toBe("new-name");
    expect(rec?.status).toBe("approved");
    const last = rec!.history[rec!.history.length - 1];
    expect(last.action).toBe("renamed");
    expect(last.by).toBe("me@o.c");
    expect(last.message).toBe("from old-name");
  });

  it("moves comments files", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    await expect(fs.access(path.join(vaultPath, commentsRelPath("old-name", "spec")))).rejects.toThrow();
    await expect(fs.access(path.join(vaultPath, commentsRelPath("new-name", "spec")))).resolves.toBeUndefined();
  });

  it("updates the active-feature pointer only when it names `from`", async () => {
    await writeActiveFeature(projectRoot, { feature: "old-name", vaultPath });
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect((await readActiveFeature(projectRoot))?.feature).toBe("new-name");
    // pointer naming another feature is untouched
    await writeActiveFeature(projectRoot, { feature: "unrelated", vaultPath });
    const m = await readManifest(vaultPath);
    m.features["a"] = {}; await writeManifest(vaultPath, m);
    await renameFeature(vaultPath, "a", "b", "me@o.c");
    expect((await readActiveFeature(projectRoot))?.feature).toBe("unrelated");
  });

  it("returns the vault-relative changed paths", async () => {
    const changed = await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect(changed).toContain("index.json");
    expect(changed).toContain(path.posix.join("approvals", "old-name.spec.json"));
    expect(changed).toContain(path.posix.join("approvals", "new-name.spec.json"));
    expect(changed).toContain(commentsRelPath("old-name", "spec"));
    expect(changed).toContain(commentsRelPath("new-name", "spec"));
  });

  it("refuses to overwrite an orphaned target approval file", async () => {
    // Seed a file at the `to` path directly on disk, with no manifest entry —
    // an orphan (e.g. left over from a previous failed/partial operation).
    await fs.mkdir(path.join(vaultPath, "approvals"), { recursive: true });
    await fs.writeFile(
      approvalFilePath(vaultPath, "new-name", "spec"),
      JSON.stringify({
        document: "docs/specs/new-name-design.md", feature: "new-name", type: "spec",
        workflow: "spec", status: "draft", reviewers: {}, history: [],
      })
    );
    await expect(renameFeature(vaultPath, "old-name", "new-name", "me@o.c")).rejects.toThrow(/already exists/);
    // Old feature is left fully intact.
    const m = await readManifest(vaultPath);
    expect(m.features["old-name"]).toBeDefined();
    expect(await readApproval(vaultPath, "old-name", "spec")).not.toBeNull();
  });

  it("deletes old files only after the new identity is complete", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    // Old approval and old comments are both gone...
    await expect(fs.access(approvalFilePath(vaultPath, "old-name", "spec"))).rejects.toThrow();
    await expect(fs.access(path.join(vaultPath, commentsRelPath("old-name", "spec")))).rejects.toThrow();
    // ...and the new identity (approval + comments) is fully present.
    await expect(fs.access(approvalFilePath(vaultPath, "new-name", "spec"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(vaultPath, commentsRelPath("new-name", "spec")))).resolves.toBeUndefined();
  });

  it("throws untouched on missing source, existing target, invalid name; no-ops on same name", async () => {
    await expect(renameFeature(vaultPath, "nope", "x", "me@o.c")).rejects.toThrow(/not found/);
    const m = await readManifest(vaultPath);
    m.features["taken"] = {}; await writeManifest(vaultPath, m);
    await expect(renameFeature(vaultPath, "old-name", "taken", "me@o.c")).rejects.toThrow(/already exists/);
    await expect(renameFeature(vaultPath, "old-name", "bad/name", "me@o.c")).rejects.toThrow(/path separators/);
    expect(await renameFeature(vaultPath, "old-name", "old-name", "me@o.c")).toEqual([]);
    // failed attempts left everything in place
    expect((await readManifest(vaultPath)).features["old-name"]).toBeDefined();
    expect(await readApproval(vaultPath, "old-name", "spec")).not.toBeNull();
  });
});
