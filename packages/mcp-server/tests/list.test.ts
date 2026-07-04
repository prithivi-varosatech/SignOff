import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  VaultManager,
  writeApproval,
  readApproval,
  hashContent,
} from "@signoff/vault-core";
import { handleList } from "../src/tools/list.js";

let tmpDir: string;
let vaultPath: string;

async function submitDoc(feature: string, type: "spec" | "plan" | "adr") {
  const projectRoot = path.dirname(vaultPath);
  const relPath = `${feature}-${type}.md`;
  await fs.writeFile(path.join(projectRoot, relPath), `# ${feature} ${type}\n`);
  const vault = await VaultManager.open(vaultPath);
  await vault.submitForReview(feature, type, relPath, "dev@org.com", "Dev");
  return path.join(projectRoot, relPath);
}

/**
 * Genuinely approve a document per policy: mark a reviewer as approved with the
 * doc's current content_hash so deriveStatus resolves to "approved" (the default
 * plan workflow has an empty required-approver set and no diagram requirement).
 */
async function approveDoc(feature: string, type: "spec" | "plan" | "adr", docAbsPath: string) {
  const record = (await readApproval(vaultPath, feature, type))!;
  const contentHash = hashContent(await fs.readFile(docAbsPath));
  const approved = {
    ...record,
    reviewers: {
      "arch@org.com": { status: "approved" as const, at: "2026-06-27T14:00:00Z", content_hash: contentHash },
    },
    history: [
      ...record.history,
      { action: "approved" as const, by: "arch@org.com", at: "2026-06-27T14:00:00Z", message: "LGTM", content_hash: contentHash },
    ],
  };
  await writeApproval(vaultPath, approved);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-mcp-list-"));
  // vaultPath is <tmp>/project/.signoff so project root is <tmp>/project/
  vaultPath = path.join(tmpDir, "project", ".signoff");
  process.env.SIGNOFF_HOME = path.join(tmpDir, ".signoff");
  await VaultManager.create(vaultPath, "test-project", "test-org");
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  delete process.env.SIGNOFF_HOME;
});

describe("handleList", () => {
  it("returns empty array when no documents are pending", async () => {
    const result = await handleList(vaultPath);
    expect(result).toEqual([]);
  });

  it("returns pending spec after submit", async () => {
    await submitDoc("user-auth", "spec");
    const result = await handleList(vaultPath);
    expect(result).toHaveLength(1);
    expect(result[0].feature).toBe("user-auth");
    expect(result[0].type).toBe("spec");
    expect(result[0].submitted_by).toBe("dev@org.com");
    expect(result[0].submitted_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("returns two pending items when two features are submitted", async () => {
    await submitDoc("user-auth", "spec");
    await submitDoc("payment-gw", "plan");
    const result = await handleList(vaultPath);
    expect(result).toHaveLength(2);
    const features = result.map((r) => r.feature).sort();
    expect(features).toEqual(["payment-gw", "user-auth"]);
  });

  it("includes a pending adr", async () => {
    await submitDoc("db-choice", "adr");
    const result = await handleList(vaultPath);
    expect(result).toHaveLength(1);
    expect(result[0].feature).toBe("db-choice");
    expect(result[0].type).toBe("adr");
  });

  it("does not include a genuinely-approved document (policy-derived, not a stamped status)", async () => {
    // Use a plan: the default plan workflow has no diagram requirement, so an
    // approved reviewer whose content_hash matches derives "approved".
    const docPath = await submitDoc("user-auth", "plan");
    await approveDoc("user-auth", "plan", docPath);

    const result = await handleList(vaultPath);
    expect(result).toHaveLength(0);
  });

  it("still includes a doc whose persisted status was flipped but policy leaves pending", async () => {
    // Regression for the desync bug: a record can carry a stale/misleading
    // persisted status="approved" while reviewers/policy do NOT clear it. The
    // authoritative path (getApprovalStatus) must still treat it as pending and
    // list_pending must include it.
    const docPath = await submitDoc("user-auth", "plan");
    const record = (await readApproval(vaultPath, "user-auth", "plan"))!;
    // No reviewer has actually approved — but the persisted status lies.
    await writeApproval(vaultPath, { ...record, status: "approved" });

    const result = await handleList(vaultPath);
    expect(result).toHaveLength(1);
    expect(result[0].feature).toBe("user-auth");
    expect(result[0].type).toBe("plan");
    // docPath retained to mirror the approve helper signature usage.
    expect(docPath).toContain("user-auth-plan.md");
  });

  it("does not include rejected documents", async () => {
    const docPath = await submitDoc("user-auth", "plan");
    const record = (await readApproval(vaultPath, "user-auth", "plan"))!;
    const contentHash = hashContent(await fs.readFile(docPath));
    // A required reviewer requesting changes derives "rejected" via policy.
    const rejected = {
      ...record,
      reviewers: {
        "arch@org.com": { status: "changes_requested" as const, at: "2026-06-27T12:00:00Z", content_hash: contentHash },
      },
      history: [
        ...record.history,
        { action: "requested_changes" as const, by: "arch@org.com", at: "2026-06-27T12:00:00Z", message: "needs work", content_hash: contentHash },
      ],
    };
    await writeApproval(vaultPath, rejected);

    const result = await handleList(vaultPath);
    expect(result).toHaveLength(0);
  });
});
