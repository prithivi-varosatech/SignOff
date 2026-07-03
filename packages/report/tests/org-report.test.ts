import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { VaultManager, appendAuditEntry } from "@signoff/vault-core";
import { collectOrgMonitoring } from "../src/collect.js";
import { renderMarkdown, renderCsv } from "../src/render.js";

let root: string, vaultPath: string;
const orig = process.env.SIGNOFF_HOME;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-orgreport-"));
  process.env.SIGNOFF_HOME = root;
  vaultPath = path.join(root, "proj", ".signoff");
  await fs.mkdir(path.join(root, "proj"), { recursive: true });
  await VaultManager.create(vaultPath, "proj", undefined);
  await appendAuditEntry(vaultPath, {
    v: 1, session_id: "s", ts: "2026-07-02T10:00:00.000Z", actor: "a@x.com",
    feature: "f", repo: "proj", source: "gate", tool: "Write", decision: "allow",
  });
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  if (orig === undefined) delete process.env.SIGNOFF_HOME; else process.env.SIGNOFF_HOME = orig;
});

describe("collectOrgMonitoring", () => {
  it("degrades gracefully with no admin key (no fetch, local rows only)", async () => {
    let fetchCalls = 0;
    const spyFetch = (() => { fetchCalls++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve("") }); }) as unknown as typeof fetch;
    const org = await collectOrgMonitoring(vaultPath, { since: "2026-07-01", until: "2026-07-03", fetchImpl: spyFetch });
    expect(org.configured).toBe(false);
    expect(fetchCalls).toBe(0);                       // no key ⇒ no network
    expect(org.rows.find((r) => r.actor === "a@x.com")?.audit_allow).toBe(1);
    expect(org.rows[0].sessions).toBeUndefined();     // no Anthropic data
  });

  it("fetches and merges when an admin key is present", async () => {
    const f = ((url: string) => {
      const u = new URL(url);
      const body = u.pathname.includes("usage_report")
        ? { data: [{ actor: { email_address: "a@x.com", type: "user_actor" }, date: `${u.searchParams.get("starting_at")}T00:00:00Z`, core_metrics: { num_sessions: 3, commits_by_claude_code: 0, pull_requests_by_claude_code: 0, lines_of_code: { added: 0, removed: 0 } }, model_breakdown: [], tool_actions: {} }], has_more: false, next_page: null }
        : { data: [], has_more: false, first_id: null, last_id: null };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve("") });
    }) as unknown as typeof fetch;
    const org = await collectOrgMonitoring(vaultPath, { since: "2026-07-02", until: "2026-07-02", adminKey: "k", fetchImpl: f });
    expect(org.configured).toBe(true);
    const row = org.rows.find((r) => r.actor === "a@x.com" && r.date === "2026-07-02");
    expect(row).toMatchObject({ audit_allow: 1, sessions: 3 });   // local + anthropic merged
  });

  it("collects adapter errors without aborting (renders local + the surviving adapter's data)", async () => {
    // Analytics (usage_report) succeeds with a real row; compliance 403s.
    const f = ((url: string) => {
      const ok = url.includes("usage_report");
      const body = ok
        ? { data: [{ actor: { email_address: "a@x.com", type: "user_actor" }, date: "2026-07-02T00:00:00Z", core_metrics: { num_sessions: 5, commits_by_claude_code: 0, pull_requests_by_claude_code: 0, lines_of_code: { added: 0, removed: 0 } }, model_breakdown: [], tool_actions: {} }], has_more: false, next_page: null }
        : { data: [], has_more: false, first_id: null, last_id: null };
      return Promise.resolve({ ok, status: ok ? 200 : 403, json: () => Promise.resolve(body), text: () => Promise.resolve("forbidden") });
    }) as unknown as typeof fetch;
    const org = await collectOrgMonitoring(vaultPath, { since: "2026-07-02", until: "2026-07-02", adminKey: "k", fetchImpl: f });
    expect(org.configured).toBe(true);
    // The compliance failure is captured...
    expect(org.errors.some((e) => e.includes("compliance") && e.includes("403"))).toBe(true);
    // ...while the surviving analytics adapter's data AND local rows both merge onto the row.
    const row = org.rows.find((r) => r.actor === "a@x.com" && r.date === "2026-07-02");
    expect(row?.audit_allow).toBe(1);   // local survived
    expect(row?.sessions).toBe(5);      // successful adapter's data present
  });
});

describe("render org section", () => {
  it("markdown shows a 'not configured' note when the key is absent", async () => {
    const org = await collectOrgMonitoring(vaultPath, { since: "2026-07-01", until: "2026-07-03" });
    const md = renderMarkdown({ totals: { features: 0, approvedSpec: 0, approvedPlan: 0, byStatus: { approved: 0, in_review: 0, pending: 0, rejected: 0, not_found: 0 }, stale: 0 }, features: [], org });
    expect(md).toContain("## Org monitoring");
    expect(md).toContain("not configured");
    expect(md).toContain("a@x.com");
  });

  it("csv appends an org block with a header", async () => {
    const org = await collectOrgMonitoring(vaultPath, { since: "2026-07-01", until: "2026-07-03" });
    const csv = renderCsv({ totals: { features: 0, approvedSpec: 0, approvedPlan: 0, byStatus: { approved: 0, in_review: 0, pending: 0, rejected: 0, not_found: 0 }, stale: 0 }, features: [], org });
    expect(csv).toContain("actor,date,approvals,audit_allow,audit_block");
    expect(csv).toContain("a@x.com,2026-07-02,0,1,0");
  });
});
