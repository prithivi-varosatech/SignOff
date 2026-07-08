import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  VaultManager, readApproval, writeApproval, applyReviewerAction, deriveStatus,
  readWorkflows, writeWorkflows, hashContent, getPersonalQueue, getVaultActivityTally,
} from "../src/index.js";

let tmp: string, projectRoot: string, vaultPath: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "queue-"));
  projectRoot = path.join(tmp, "project");
  vaultPath = path.join(projectRoot, ".signoff");
  await fs.mkdir(path.join(projectRoot, "docs"), { recursive: true });
  await fs.writeFile(path.join(projectRoot, "docs", "a.md"), "# A\n");
  await VaultManager.create(vaultPath, "p");
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function setRequiredApprovers(type: "spec" | "plan" | "adr", emails: string[]) {
  const wf = await readWorkflows(vaultPath);
  wf[type].required_approvers = emails;
  await writeWorkflows(vaultPath, wf);
}

describe("getPersonalQueue", () => {
  it("puts a freshly submitted doc in the required approver's reviewQueue", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    const { reviewQueue, mySubmissions } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue).toHaveLength(1);
    expect(reviewQueue[0]).toMatchObject({ feature: "auth", type: "spec", status: "pending" });
    expect(reviewQueue[0].created_at).not.toBeNull();
    expect(reviewQueue[0].first_reviewed_at).toBeNull();
    expect(mySubmissions).toHaveLength(0);
  });

  it("puts the same doc in the submitter's mySubmissions, not their reviewQueue", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    const { reviewQueue, mySubmissions } = await getPersonalQueue(vaultPath, "dev@o.c");
    expect(reviewQueue).toHaveLength(0);
    expect(mySubmissions).toHaveLength(1);
    expect(mySubmissions[0]).toMatchObject({ feature: "auth", type: "spec", status: "pending" });
  });

  it("drops a doc from the reviewer's queue once they approve it", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    const hash = hashContent(await fs.readFile(path.join(projectRoot, "docs", "a.md")));
    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "reviewer@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "reviewer@o.c", "approve", "t2", hash);
    rec.status = deriveStatus(rec, ["reviewer@o.c"], hash);
    await writeApproval(vaultPath, rec);

    const { reviewQueue } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue).toHaveLength(0);
  });

  it("records first_reviewed_at from the earliest started_review entry", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "reviewer@o.c", "start_review", "2026-07-01T10:00:00.000Z");
    await writeApproval(vaultPath, rec);

    const { reviewQueue } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue[0].first_reviewed_at).toBe("2026-07-01T10:00:00.000Z");
  });

  it("keeps a doc in one required approver's queue after a different required approver acts (threshold mode)", async () => {
    await setRequiredApprovers("spec", ["a@o.c", "b@o.c"]);
    const wf = await readWorkflows(vaultPath);
    wf.spec.approval_mode = "threshold";
    wf.spec.min_approvals = 2;
    await writeWorkflows(vaultPath, wf);

    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    const hash = hashContent(await fs.readFile(path.join(projectRoot, "docs", "a.md")));
    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "a@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "a@o.c", "approve", "t2", hash);
    rec.status = deriveStatus(rec, ["a@o.c", "b@o.c"], hash, { mode: "threshold", minApprovals: 2 });
    await writeApproval(vaultPath, rec);

    const forA = await getPersonalQueue(vaultPath, "a@o.c");
    const forB = await getPersonalQueue(vaultPath, "b@o.c");
    expect(forA.reviewQueue).toHaveLength(0);
    expect(forB.reviewQueue).toHaveLength(1);
  });

  it("keeps a rejected submission in the submitter's mySubmissions", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "reviewer@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "reviewer@o.c", "request_changes", "t2", undefined, "needs work");
    rec.status = deriveStatus(rec, ["reviewer@o.c"], null);
    await writeApproval(vaultPath, rec);

    const { mySubmissions } = await getPersonalQueue(vaultPath, "dev@o.c");
    expect(mySubmissions).toHaveLength(1);
    expect(mySubmissions[0].status).toBe("rejected");
  });

  it("returns empty queues for an email with no assignments", async () => {
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");
    const { reviewQueue, mySubmissions } = await getPersonalQueue(vaultPath, "nobody@o.c");
    expect(reviewQueue).toEqual([]);
    expect(mySubmissions).toEqual([]);
  });

  it("fails closed (empty reviewQueue) when workflows.json is unreadable, without throwing", async () => {
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");
    await fs.rm(path.join(vaultPath, "workflows.json"));

    const { reviewQueue, mySubmissions } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue).toEqual([]);
    expect(mySubmissions).toEqual([]);
  });

  it("fails closed when a workflow type is missing required_approvers field, without throwing", async () => {
    const v = await VaultManager.open(vaultPath);
    // Overwrite workflows.json with a malformed config: spec type missing required_approvers
    const malformedWorkflows = {
      spec: { min_approvals: 1 },
      plan: { required_approvers: [], min_approvals: 1 },
      adr: { required_approvers: [], min_approvals: 1 },
    };
    await writeWorkflows(vaultPath, malformedWorkflows as any);

    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    // Should not throw, should return empty queues since required_approvers defaults to []
    const { reviewQueue, mySubmissions } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue).toEqual([]);
    expect(mySubmissions).toEqual([]);
  });

  it("returns a doc to the rejecting reviewer's queue once resubmitted with new content", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    // getApprovalStatus/getPersonalQueue always recompute the hash from the
    // live file on disk, so the rejection must be recorded against the real
    // content hash (not an arbitrary placeholder) for the freshness check to
    // see "no mismatch yet" here and "mismatch" only after the resubmission below.
    const originalHash = hashContent(await fs.readFile(path.join(projectRoot, "docs", "a.md")));
    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "reviewer@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "reviewer@o.c", "request_changes", "t2", originalHash, "needs work");
    rec.status = deriveStatus(rec, ["reviewer@o.c"], originalHash);
    await writeApproval(vaultPath, rec);

    let { reviewQueue } = await getPersonalQueue(vaultPath, "reviewer@o.c");
    expect(reviewQueue).toHaveLength(0); // status is "rejected" — not open, correctly excluded

    // Developer fixes the doc and resubmits.
    await fs.writeFile(path.join(projectRoot, "docs", "a.md"), "# A, fixed\n");
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    ;({ reviewQueue } = await getPersonalQueue(vaultPath, "reviewer@o.c"));
    expect(reviewQueue).toHaveLength(1);
    expect(reviewQueue[0].status).toBe("in_review");
  });
});

describe("getVaultActivityTally", () => {
  it("tallies submissions, approvals, and change requests per actor", async () => {
    await setRequiredApprovers("spec", ["reviewer@o.c"]);
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "dev@o.c", "Dev");

    const hash = hashContent(await fs.readFile(path.join(projectRoot, "docs", "a.md")));
    let rec = (await readApproval(vaultPath, "auth", "spec"))!;
    rec = applyReviewerAction(rec, "reviewer@o.c", "start_review", "t1");
    rec = applyReviewerAction(rec, "reviewer@o.c", "approve", "t2", hash);
    rec.status = deriveStatus(rec, ["reviewer@o.c"], hash);
    await writeApproval(vaultPath, rec);

    const tally = await getVaultActivityTally(vaultPath);
    expect(tally).toEqual([
      { email: "dev@o.c", approved: 0, changes_requested: 0, submitted: 1 },
      { email: "reviewer@o.c", approved: 1, changes_requested: 0, submitted: 0 },
    ]);
  });

  it("breaks ties by email alphabetically for a deterministic order", async () => {
    const v = await VaultManager.open(vaultPath);
    await v.submitForReview("auth", "spec", "docs/a.md", "zed@o.c", "Zed");
    await v.submitForReview("billing", "spec", "docs/a.md", "amy@o.c", "Amy");

    const tally = await getVaultActivityTally(vaultPath);
    expect(tally.map((t) => t.email)).toEqual(["amy@o.c", "zed@o.c"]);
  });

  it("returns an empty array for a vault with no submissions", async () => {
    const tally = await getVaultActivityTally(vaultPath);
    expect(tally).toEqual([]);
  });
});
