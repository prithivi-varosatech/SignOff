import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { isStale, getApprovalStatus } from "../src/approval.js";
import {
  VaultManager,
  readApproval,
  writeApproval,
  applyReviewerAction,
  deriveStatus,
  readWorkflows,
  hashContent,
} from "../src/index.js";
import type { ApprovalRecord } from "../src/types.js";

function record(history: ApprovalRecord["history"], status: ApprovalRecord["status"]): ApprovalRecord {
  return { document: "docs/a.md", feature: "f", type: "spec", workflow: "spec", status, history };
}

describe("isStale", () => {
  it("is false when the approved hash matches the current hash", () => {
    const r = record(
      [{ action: "approved", by: "a@b.c", at: "t", message: null, content_hash: "abc" }],
      "approved"
    );
    expect(isStale(r, "abc")).toBe(false);
  });

  it("is true when the doc changed after approval", () => {
    const r = record(
      [{ action: "approved", by: "a@b.c", at: "t", message: null, content_hash: "abc" }],
      "approved"
    );
    expect(isStale(r, "xyz")).toBe(true);
  });

  it("is false when not approved", () => {
    const r = record([{ action: "submitted", by: "a@b.c", at: "t", message: null }], "pending");
    expect(isStale(r, "anything")).toBe(false);
  });

  it("treats a legacy approved entry with no hash as not stale", () => {
    const r = record([{ action: "approved", by: "a@b.c", at: "t", message: null }], "approved");
    expect(isStale(r, "anything")).toBe(false);
  });
});

describe("getApprovalStatus stale flag (issue #45)", () => {
  let tmp: string, projectRoot: string, vaultPath: string;

  async function approveCurrent(): Promise<void> {
    const wf = await readWorkflows(vaultPath);
    wf.spec.required_approvers = ["dev@o.c"];
    await fs.writeFile(path.join(vaultPath, "workflows.json"), JSON.stringify(wf, null, 2) + "\n");

    const hash = hashContent(await fs.readFile(path.join(projectRoot, "docs", "a.md")));
    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "dev@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "dev@o.c", "approve", "t2", hash);
    rec.status = deriveStatus(rec, ["dev@o.c"], hash);
    await writeApproval(vaultPath, rec);
  }

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "stale-flag-"));
    projectRoot = path.join(tmp, "project");
    vaultPath = path.join(projectRoot, ".signoff");
    await fs.mkdir(path.join(projectRoot, "docs"), { recursive: true });
    await fs.writeFile(path.join(projectRoot, "docs", "a.md"), "# A\n\n```mermaid\ngraph TD; A-->B\n```\n");
    await VaultManager.create(vaultPath, "p");
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("reports stale: false for a fresh approved record", async () => {
    await approveCurrent();
    const res = await getApprovalStatus(vaultPath, "auth", "spec");
    expect(res.status).toBe("approved");
    expect(res.stale).toBeFalsy();
  });

  it("reports stale: true when the doc changed after approval", async () => {
    await approveCurrent();
    // Change the doc bytes after approval so the stored content_hash no longer matches.
    await fs.writeFile(path.join(projectRoot, "docs", "a.md"), "# A\n\n```mermaid\ngraph TD; A-->C\n```\n");
    const res = await getApprovalStatus(vaultPath, "auth", "spec");
    expect(res.stale).toBe(true);
  });
});
