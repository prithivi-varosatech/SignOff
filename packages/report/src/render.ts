import type { Report, DocStatus } from "./collect.js";
import type { OrgMonitoring } from "./merge.js";

const STATUS_ORDER: DocStatus[] = ["approved", "in_review", "pending", "rejected", "not_found"];
const STATUS_LABEL: Record<DocStatus, string> = {
  approved: "approved", in_review: "in_review", pending: "pending", rejected: "rejected", not_found: "none",
};

function pct(n: number, d: number): string {
  return d === 0 ? "0/0 (0%)" : `${n}/${d} (${Math.round((n / d) * 100)}%)`;
}

/** Escape one CSV field: neutralize spreadsheet formula injection (a leading
 *  =/+/-/@/tab/CR gets a `'` prefix), then RFC-4180 quote if it contains a
 *  comma, quote, or newline (doubling embedded quotes). Applied to EVERY field. */
function csvField(v: string | number | boolean): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Escape one markdown-table cell: strip CR/LF (they would break the row) and
 *  escape `|` so a value cannot inject extra columns. */
function mdField(v: string | number): string {
  return String(v).replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|");
}

function mdCell(status: DocStatus, stale: boolean): string {
  if (status === "not_found") return "—";
  return stale ? `${status} (stale)` : status;
}

export function renderMarkdown(report: Report): string {
  const t = report.totals;
  const byStatus = STATUS_ORDER.map((s) => `${STATUS_LABEL[s]} ${t.byStatus[s]}`).join(" · ");
  const body = [
    "# SignOff approval report",
    "",
    `- Features: ${t.features}`,
    `- Approved spec: ${pct(t.approvedSpec, t.features)}`,
    `- Approved plan: ${pct(t.approvedPlan, t.features)}`,
    `- Stale approvals: ${t.stale}`,
    `- By status (spec+plan docs): ${byStatus}`,
    "",
    "| Feature | Spec | Plan |",
    "|---|---|---|",
    ...report.features.map((f) => `| ${mdField(f.name)} | ${mdField(mdCell(f.spec, f.specStale))} | ${mdField(mdCell(f.plan, f.planStale))} |`),
    "",
  ].join("\n");
  return report.org ? body + renderOrgMarkdown(report.org) : body;
}

function csvCell(status: DocStatus): string {
  return status === "not_found" ? "" : status;
}

export function renderCsv(report: Report): string {
  const rows = ["feature,spec,plan,spec_stale,plan_stale"];
  for (const f of report.features) {
    rows.push([f.name, csvCell(f.spec), csvCell(f.plan), String(f.specStale), String(f.planStale)].map(csvField).join(","));
  }
  const base = rows.join("\n") + "\n";
  return report.org ? base + "\n" + renderOrgCsv(report.org) : base;
}

function fmtCost(minor: number | undefined, currency: string | undefined): string {
  if (minor === undefined) return "—";
  const major = (minor / 100).toFixed(2);
  return `${currency ?? "USD"} ${major}`;
}

function n(v: number | undefined): string {
  return v === undefined ? "—" : String(v);
}

export function renderOrgMarkdown(org: OrgMonitoring): string {
  const lines: string[] = ["", `## Org monitoring (${org.since} → ${org.until})`, ""];
  if (!org.configured) {
    lines.push("> Anthropic org data: not configured (set ANTHROPIC_ADMIN_KEY). Showing local activity only.", "");
  }
  for (const e of org.errors) lines.push(`> ⚠️ ${e}`);
  if (org.errors.length) lines.push("");
  lines.push(
    "| Actor | Date | Approvals | Allow | Block | Sessions | Commits | PRs | LOC+ | LOC− | Tokens in | Tokens out | Cost | Tool ✓ | Tool ✗ | Activity |",
    "|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  );
  for (const r of org.rows) {
    lines.push(`| ${mdField(r.actor)} | ${mdField(r.date)} | ${r.approvals} | ${r.audit_allow} | ${r.audit_block} | ${n(r.sessions)} | ${n(r.commits)} | ${n(r.prs)} | ${n(r.loc_added)} | ${n(r.loc_removed)} | ${n(r.tokens_input)} | ${n(r.tokens_output)} | ${mdField(fmtCost(r.cost_minor, r.cost_currency))} | ${n(r.tool_accepted)} | ${n(r.tool_rejected)} | ${n(r.activity_count)} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function csvNum(v: number | undefined): string {
  return v === undefined ? "" : String(v);
}

export function renderOrgCsv(org: OrgMonitoring): string {
  const header = "actor,date,approvals,audit_allow,audit_block,sessions,commits,prs,loc_added,loc_removed,tokens_input,tokens_output,cost_minor,cost_currency,tool_accepted,tool_rejected,activity_count";
  const rows = org.rows.map((r) => [
    r.actor, r.date, r.approvals, r.audit_allow, r.audit_block,
    csvNum(r.sessions), csvNum(r.commits), csvNum(r.prs), csvNum(r.loc_added), csvNum(r.loc_removed),
    csvNum(r.tokens_input), csvNum(r.tokens_output), csvNum(r.cost_minor), r.cost_currency ?? "",
    csvNum(r.tool_accepted), csvNum(r.tool_rejected), csvNum(r.activity_count),
  ].map(csvField).join(","));
  return [header, ...rows].join("\n") + "\n";
}
