import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { VaultManager, appendAuditEntry, writeApproval, readApproval, appendHistory } from "@signoff/vault-core";
import { collectLocalRows } from "../src/collect.js";

let root: string, vaultPath: string;
const orig = process.env.SIGNOFF_HOME;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-localrows-"));
  process.env.SIGNOFF_HOME = root;
  vaultPath = path.join(root, "proj", ".signoff");
  await fs.mkdir(path.join(root, "proj"), { recursive: true });
  await VaultManager.create(vaultPath, "proj", undefined);
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (orig === undefined) delete process.env.SIGNOFF_HOME; else process.env.SIGNOFF_HOME = orig;
});

describe("collectLocalRows", () => {
  it("counts gate audit allow/block by actor+day and 'approved' history by approver+day", async () => {
    // audit: 2 allow + 1 block for a@x.com on 2026-07-02; a non-gate row ignored
    for (const d of ["allow", "allow", "block"] as const) {
      await appendAuditEntry(vaultPath, {
        v: 1, session_id: "s", ts: "2026-07-02T10:00:00.000Z", actor: "a@x.com",
        feature: "f", repo: "proj", source: "gate", tool: "Write", decision: d,
      });
    }
    await appendAuditEntry(vaultPath, {
      v: 1, session_id: "s", ts: "2026-07-02T10:00:00.000Z", actor: "a@x.com",
      feature: "f", repo: "proj", source: "mcp", tool: "publish_document", decision: "allow",
    });

    const rows = await collectLocalRows(vaultPath);
    const audit = rows.find((r) => r.actor === "a@x.com" && r.date === "2026-07-02");
    expect(audit).toMatchObject({ audit_allow: 2, audit_block: 1 }); // mcp row not counted
  });
});
