import { describe, it, expect } from "vitest";
import { fetchUsageRows } from "../../src/anthropic/analytics.js";
import type { HttpDeps } from "../../src/anthropic/http.js";

function rec(over: Record<string, unknown> = {}) {
  return {
    actor: { email_address: "a@b.com", type: "user_actor" },
    date: "2026-07-01T00:00:00Z",
    core_metrics: { commits_by_claude_code: 3, lines_of_code: { added: 100, removed: 20 }, num_sessions: 2, pull_requests_by_claude_code: 1 },
    model_breakdown: [
      { model: "claude-sonnet", tokens: { input: 10, output: 5, cache_read: 2, cache_creation: 1 }, estimated_cost: { amount: 150, currency: "USD" } },
      { model: "claude-haiku", tokens: { input: 4, output: 1, cache_read: 0, cache_creation: 0 }, estimated_cost: { amount: 50, currency: "USD" } },
    ],
    tool_actions: { edit_tool: { accepted: 4, rejected: 1 }, write_tool: { accepted: 2, rejected: 0 } },
    ...over,
  };
}

/** Fake fetch: returns one page per day request; records the `starting_at` seen. */
function dayFetch(daySeen: string[]) {
  return ((url: string) => {
    const u = new URL(url);
    daySeen.push(u.searchParams.get("starting_at") ?? "");
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ data: [rec({ date: `${u.searchParams.get("starting_at")}T00:00:00Z` })], has_more: false, next_page: null }),
      text: () => Promise.resolve(""),
    });
  }) as unknown as typeof fetch;
}

const deps = (f: typeof fetch): HttpDeps => ({ fetch: f, adminKey: "k" });

describe("fetchUsageRows", () => {
  it("iterates each date in the range and sums models + tools", async () => {
    const days: string[] = [];
    const rows = await fetchUsageRows(deps(dayFetch(days)), "2026-07-01", "2026-07-03");
    expect(days).toEqual(["2026-07-01", "2026-07-02", "2026-07-03"]);
    expect(rows).toHaveLength(3);
    const r = rows[0];
    expect(r).toMatchObject({
      actor: "a@b.com", date: "2026-07-01", sessions: 2, commits: 3, prs: 1,
      loc_added: 100, loc_removed: 20,
      tokens_input: 14, tokens_output: 6, tokens_cache_read: 2, tokens_cache_creation: 1,
      cost_minor: 200, cost_currency: "USD", tool_accepted: 6, tool_rejected: 1,
    });
  });

  it("maps an api_actor (no email) to api:<name>", async () => {
    const f = (() => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ data: [rec({ actor: { api_key_name: "ci-key", type: "api_actor" } })], has_more: false, next_page: null }),
      text: () => Promise.resolve(""),
    })) as unknown as typeof fetch;
    const rows = await fetchUsageRows(deps(f), "2026-07-01", "2026-07-01");
    expect(rows[0].actor).toBe("api:ci-key");
  });
});
