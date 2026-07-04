import { describe, it, expect } from "vitest";
import { renderMarkdown, renderCsv } from "../src/render.js";
import type { Report } from "../src/collect.js";
import type { OrgMonitoring } from "../src/merge.js";

const report: Report = {
  totals: { features: 2, approvedSpec: 1, approvedPlan: 0,
    byStatus: { approved: 1, in_review: 0, pending: 1, rejected: 0, not_found: 2 }, stale: 1 },
  features: [
    { name: "alpha", spec: "approved", plan: "pending", specStale: false, planStale: false },
    { name: "beta", spec: "approved", plan: "not_found", specStale: true, planStale: false },
  ],
};

describe("renderMarkdown", () => {
  it("shows coverage with percentages, by-status, stale annotation, and — for none", () => {
    const md = renderMarkdown(report);
    expect(md).toContain("Approved spec: 1/2 (50%)");
    expect(md).toContain("Approved plan: 0/2 (0%)");
    expect(md).toContain("Stale approvals: 1");
    expect(md).toContain("none 2");
    expect(md).toContain("approved (stale)");
    expect(md).toContain("| beta | approved (stale) | — |");
  });
  it("0 features → 0/0 (0%) with no NaN", () => {
    const empty: Report = { totals: { features: 0, approvedSpec: 0, approvedPlan: 0, byStatus: { approved: 0, in_review: 0, pending: 0, rejected: 0, not_found: 0 }, stale: 0 }, features: [] };
    const md = renderMarkdown(empty);
    expect(md).toContain("Approved spec: 0/0 (0%)");
    expect(md).not.toContain("NaN");
  });
});

describe("renderCsv", () => {
  it("emits a header + one row per feature; not_found → empty cell; booleans lowercase", () => {
    const csv = renderCsv(report);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("feature,spec,plan,spec_stale,plan_stale");
    expect(lines).toContain("alpha,approved,pending,false,false");
    expect(lines).toContain("beta,approved,,true,false");
  });
});

describe("output escaping (issue #47)", () => {
  const org = (over: Partial<OrgMonitoring["rows"][number]> = {}): OrgMonitoring => ({
    configured: true, since: "2026-07-01", until: "2026-07-03", errors: [],
    rows: [{ actor: "a@b.com", date: "2026-07-01", approvals: 1, audit_allow: 0, audit_block: 0, ...over }],
  });

  it("CSV: neutralizes a formula-injection feature name with a leading single quote", () => {
    const evil = '=HYPERLINK("http://evil","x")';
    const r: Report = { ...report, features: [{ name: evil, spec: "approved", plan: "pending", specStale: false, planStale: false }] };
    const csv = renderCsv(r);
    // the value contains a comma and a quote → must be wrapped in quotes,
    // AND the leading = must be neutralized with a prefixed single quote.
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    // no raw unescaped =HYPERLINK at the start of the field
    expect(csv).not.toMatch(/^=HYPERLINK/m);
  });

  it("CSV: neutralizes a formula-injection actor in the org rows", () => {
    const csv = renderCsv({ ...report, org: org({ actor: "=1+2" }) });
    expect(csv).toContain(`'=1+2`);
    expect(csv).not.toMatch(/(^|,)=1\+2($|,)/m);
  });

  it("CSV: wraps a value containing a comma in double quotes", () => {
    const r: Report = { ...report, features: [{ name: "a,b", spec: "approved", plan: "pending", specStale: false, planStale: false }] };
    const csv = renderCsv(r);
    expect(csv).toContain(`"a,b"`);
  });

  it("markdown: escapes a pipe in a feature name so it does not add columns", () => {
    const r: Report = { ...report, features: [{ name: "a|b", spec: "approved", plan: "pending", specStale: false, planStale: false }] };
    const md = renderMarkdown(r);
    const row = md.split("\n").find((l) => l.includes("a\\|b"))!;
    expect(row).toContain("a\\|b");
    // the row must still have exactly 3 data columns (4 pipes as delimiters)
    expect(row.match(/(?<!\\)\|/g)?.length).toBe(4);
  });

  it("markdown: escapes a pipe in an org actor and does not add columns", () => {
    const md = renderMarkdown({ ...report, org: org({ actor: "x|y" }) });
    const row = md.split("\n").find((l) => l.includes("x\\|y"))!;
    expect(row).toBeDefined();
    // 16 columns → 17 delimiter pipes
    expect(row.match(/(?<!\\)\|/g)?.length).toBe(17);
  });

  it("markdown: strips CR/LF from an interpolated cell", () => {
    const r: Report = { ...report, features: [{ name: "a\nb\r\nc", spec: "approved", plan: "pending", specStale: false, planStale: false }] };
    const md = renderMarkdown(r);
    const row = md.split("\n").find((l) => l.includes("approved") && l.includes("pending") && /a.*b.*c/.test(l))!;
    expect(row).toBeDefined();
    expect(row).not.toMatch(/[\r\n]a/);
  });
});
