import { describe, it, expect } from "vitest";
import { mergeRows, type LocalRow } from "../src/merge.js";
import type { UsageRow, ActivityRow } from "../src/anthropic/types.js";

const local: LocalRow[] = [
  { actor: "a@x.com", date: "2026-07-02", approvals: 1, audit_allow: 5, audit_block: 2 },
  { actor: "only-local@x.com", date: "2026-07-01", approvals: 3, audit_allow: 0, audit_block: 0 },
];
const usage: UsageRow[] = [{
  actor: "a@x.com", date: "2026-07-02", sessions: 4, commits: 2, prs: 1, loc_added: 80, loc_removed: 10,
  tokens_input: 100, tokens_output: 50, tokens_cache_read: 5, tokens_cache_creation: 2,
  cost_minor: 300, cost_currency: "USD", tool_accepted: 9, tool_rejected: 1,
}];
const activity: ActivityRow[] = [
  { actor: "a@x.com", date: "2026-07-02", activity_count: 7, by_type: { claude_chat_created: 7 } },
  { actor: "only-anthropic@x.com", date: "2026-07-03", activity_count: 2, by_type: { x: 2 } },
];

describe("mergeRows (full outer join by actor+date)", () => {
  it("joins matching rows and keeps unmatched rows from both sides", () => {
    const rows = mergeRows(local, usage, activity);
    const byKey = Object.fromEntries(rows.map((r) => [`${r.actor}|${r.date}`, r]));

    // matched
    expect(byKey["a@x.com|2026-07-02"]).toMatchObject({
      approvals: 1, audit_allow: 5, audit_block: 2, sessions: 4, commits: 2, activity_count: 7, cost_minor: 300,
    });
    // local-only: Anthropic fields undefined, locals present
    expect(byKey["only-local@x.com|2026-07-01"]).toMatchObject({ approvals: 3, audit_allow: 0 });
    expect(byKey["only-local@x.com|2026-07-01"].sessions).toBeUndefined();
    // anthropic-only: locals default to 0
    expect(byKey["only-anthropic@x.com|2026-07-03"]).toMatchObject({ approvals: 0, audit_allow: 0, audit_block: 0, activity_count: 2 });
  });

  it("sorts by date desc then actor asc", () => {
    const rows = mergeRows(local, usage, activity);
    expect(rows.map((r) => `${r.date}:${r.actor}`)).toEqual([
      "2026-07-03:only-anthropic@x.com",
      "2026-07-02:a@x.com",
      "2026-07-01:only-local@x.com",
    ]);
  });

  it("merges the same person across casing/whitespace differences in the email", () => {
    // Local (git email) and Anthropic (account email) differ only by casing/space.
    const localMixed: LocalRow[] = [{ actor: "Jane.Doe@Corp.com", date: "2026-07-02", approvals: 1, audit_allow: 3, audit_block: 0 }];
    const usageMixed: UsageRow[] = [{
      actor: " jane.doe@corp.com ", date: "2026-07-02", sessions: 6, commits: 0, prs: 0, loc_added: 0, loc_removed: 0,
      tokens_input: 0, tokens_output: 0, tokens_cache_read: 0, tokens_cache_creation: 0,
      cost_minor: 0, cost_currency: "USD", tool_accepted: 0, tool_rejected: 0,
    }];
    const rows = mergeRows(localMixed, usageMixed, []);
    expect(rows).toHaveLength(1);                      // one fused row, not two
    expect(rows[0].actor).toBe("jane.doe@corp.com");   // normalized
    expect(rows[0]).toMatchObject({ approvals: 1, audit_allow: 3, sessions: 6 });
  });
});
