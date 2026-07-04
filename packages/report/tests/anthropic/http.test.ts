import { describe, it, expect } from "vitest";
import { paginate, getJson, type HttpDeps } from "../../src/anthropic/http.js";

/** Build a fake `fetch` that returns queued JSON bodies in order and records URLs. */
function fakeFetch(pages: unknown[], urls: string[]) {
  let i = 0;
  return ((url: string) => {
    urls.push(url);
    const body = pages[Math.min(i, pages.length - 1)];
    i++;
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(""),
    });
  }) as unknown as typeof fetch;
}

const deps = (fetchImpl: typeof fetch): HttpDeps => ({ fetch: fetchImpl, adminKey: "sk-ant-admin-x" });

describe("getJson", () => {
  it("sends x-api-key + anthropic-version and returns parsed JSON", async () => {
    let seenHeaders: Record<string, string> = {};
    const f = ((url: string, init?: RequestInit) => {
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: 1 }), text: () => Promise.resolve("") });
    }) as unknown as typeof fetch;
    const body = await getJson(deps(f), "https://api.anthropic.com/x", { a: "1" });
    expect(body).toEqual({ ok: 1 });
    expect(seenHeaders["x-api-key"]).toBe("sk-ant-admin-x");
    expect(seenHeaders["anthropic-version"]).toBe("2023-06-01");
  });

  it("throws with status + endpoint on a non-ok response", async () => {
    const f = (() => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({}), text: () => Promise.resolve("forbidden") })) as unknown as typeof fetch;
    await expect(getJson(deps(f), "https://api.anthropic.com/x", {})).rejects.toThrow(/403/);
  });
});

describe("paginate", () => {
  it("threads the cursor param and stops when extract returns null", async () => {
    const urls: string[] = [];
    const pages = [
      { data: [1, 2], has_more: true, next_page: "cur2" },
      { data: [3], has_more: false, next_page: null },
    ];
    const items = await paginate<number>(
      deps(fakeFetch(pages, urls)),
      "https://api.anthropic.com/list",
      { limit: "1000" },
      (b: any) => ({ items: b.data, nextCursor: b.has_more ? b.next_page : null }),
      "page",
    );
    expect(items).toEqual([1, 2, 3]);
    expect(urls[0]).toContain("limit=1000");
    expect(urls[0]).not.toContain("page=");
    expect(urls[1]).toContain("page=cur2");
  });

  it("breaks when the cursor does not advance instead of spinning to the cap", async () => {
    const urls: string[] = [];
    // has_more stays true and the cursor is always "same" — a non-advancing cursor.
    const pages = [{ data: [1], has_more: true, next_page: "same" }];
    const items = await paginate<number>(
      deps(fakeFetch(pages, urls)),
      "https://api.anthropic.com/list",
      { limit: "1000" },
      (b: any) => ({ items: b.data, nextCursor: b.has_more ? b.next_page : null }),
      "page",
    );
    // first fetch (no cursor) + one fetch with page=same, then it detects the
    // cursor did not advance and stops — 2 requests, not 10000.
    expect(urls.length).toBe(2);
    expect(items).toEqual([1, 1]);
  });
});
