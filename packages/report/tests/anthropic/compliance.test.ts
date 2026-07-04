import { describe, it, expect } from "vitest";
import { fetchActivityRows } from "../../src/anthropic/compliance.js";
import type { HttpDeps } from "../../src/anthropic/http.js";

const deps = (f: typeof fetch): HttpDeps => ({ fetch: f, adminKey: "k" });

function act(id: string, email: string | null, type: string, created: string) {
  const actor = email ? { type: "user_actor", email_address: email } : { type: "api_actor", api_key_id: "key_1" };
  return { id, created_at: created, actor, type };
}

describe("fetchActivityRows", () => {
  it("pages with after_id, sends created_at.gte/.lte, aggregates per actor+day", async () => {
    const urls: string[] = [];
    const pages = [
      { data: [act("a1", "u@x.com", "claude_chat_created", "2026-07-02T09:00:00Z"), act("a2", "u@x.com", "claude_file_uploaded", "2026-07-02T10:00:00Z")], has_more: true, first_id: "a1", last_id: "a2" },
      { data: [act("a3", "u@x.com", "claude_chat_created", "2026-07-03T11:00:00Z")], has_more: false, first_id: "a3", last_id: "a3" },
    ];
    let i = 0;
    const f = ((url: string) => {
      urls.push(url);
      const body = pages[Math.min(i, pages.length - 1)]; i++;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve("") });
    }) as unknown as typeof fetch;

    const rows = await fetchActivityRows(deps(f), "2026-07-01", "2026-07-03");
    expect(urls[0]).toContain("created_at.gte=2026-07-01T00%3A00%3A00Z");
    expect(urls[0]).toContain("created_at.lte=2026-07-03T23%3A59%3A59Z");
    expect(urls[1]).toContain("after_id=a2");

    const byKey = Object.fromEntries(rows.map((r) => [`${r.actor}|${r.date}`, r]));
    expect(byKey["u@x.com|2026-07-02"].activity_count).toBe(2);
    expect(byKey["u@x.com|2026-07-02"].by_type).toEqual({ claude_chat_created: 1, claude_file_uploaded: 1 });
    expect(byKey["u@x.com|2026-07-03"].activity_count).toBe(1);
  });

  it("advances via the last item's own id when has_more but no top-level cursor", async () => {
    const urls: string[] = [];
    const pages = [
      // has_more: true but NO top-level last_id — must fall back to the last item's id (a2).
      { data: [act("a1", "u@x.com", "claude_chat_created", "2026-07-02T09:00:00Z"), act("a2", "u@x.com", "claude_file_uploaded", "2026-07-02T10:00:00Z")], has_more: true },
      { data: [act("a3", "u@x.com", "claude_chat_created", "2026-07-03T11:00:00Z")], has_more: false },
    ];
    let i = 0;
    const f = ((url: string) => {
      urls.push(url);
      const body = pages[Math.min(i, pages.length - 1)]; i++;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve("") });
    }) as unknown as typeof fetch;

    const rows = await fetchActivityRows(deps(f), "2026-07-01", "2026-07-03");
    expect(urls[1]).toContain("after_id=a2");
    const byKey = Object.fromEntries(rows.map((r) => [`${r.actor}|${r.date}`, r]));
    expect(byKey["u@x.com|2026-07-02"].activity_count).toBe(2);
    expect(byKey["u@x.com|2026-07-03"].activity_count).toBe(1);
  });

  it("drops non-user actors (no email)", async () => {
    const f = (() => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ data: [act("a1", null, "api_call", "2026-07-02T09:00:00Z")], has_more: false, first_id: "a1", last_id: "a1" }),
      text: () => Promise.resolve(""),
    })) as unknown as typeof fetch;
    const rows = await fetchActivityRows(deps(f), "2026-07-01", "2026-07-03");
    expect(rows).toEqual([]);
  });

  it("buckets by UTC day even when created_at carries a non-Zulu offset", async () => {
    // 2026-07-02T23:30:00-08:00 is 2026-07-03T07:30:00Z — the UTC day is the 3rd,
    // not the offset-local 2nd. A naive slice(0,10) would mis-bucket it.
    const f = (() => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ data: [act("a1", "u@x.com", "claude_chat_created", "2026-07-02T23:30:00-08:00")], has_more: false, first_id: "a1", last_id: "a1" }),
      text: () => Promise.resolve(""),
    })) as unknown as typeof fetch;
    const rows = await fetchActivityRows(deps(f), "2026-07-01", "2026-07-05");
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBe("2026-07-03");
  });
});
