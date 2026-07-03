import { paginate, ANTHROPIC_BASE, type HttpDeps } from "./http.js";
import type { UsageRow } from "./types.js";

const USAGE_URL = `${ANTHROPIC_BASE}/v1/organizations/usage_report/claude_code`;

const DAY_MS = 86_400_000;

/** Inclusive list of UTC YYYY-MM-DD dates from `since` to `until`. */
export function eachDate(since: string, until: string): string[] {
  const days: string[] = [];
  const end = new Date(`${until}T00:00:00Z`).getTime();
  for (let t = new Date(`${since}T00:00:00Z`).getTime(); t <= end; t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

function actorKey(actor: unknown): string {
  const a = (actor ?? {}) as Record<string, unknown>;
  if (typeof a.email_address === "string" && a.email_address) return a.email_address;
  if (typeof a.api_key_name === "string" && a.api_key_name) return `api:${a.api_key_name}`;
  return "unknown";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function toUsageRow(rec: Record<string, unknown>): UsageRow {
  const cm = (rec.core_metrics ?? {}) as Record<string, unknown>;
  const loc = (cm.lines_of_code ?? {}) as Record<string, unknown>;
  let tin = 0, tout = 0, tcr = 0, tcc = 0, cost = 0, currency = "USD";
  for (const m of (rec.model_breakdown as unknown[] ?? [])) {
    const mm = m as Record<string, unknown>;
    const tk = (mm.tokens ?? {}) as Record<string, unknown>;
    tin += num(tk.input); tout += num(tk.output);
    tcr += num(tk.cache_read); tcc += num(tk.cache_creation);
    const ec = (mm.estimated_cost ?? {}) as Record<string, unknown>;
    cost += num(ec.amount);
    if (typeof ec.currency === "string" && ec.currency) currency = ec.currency;
  }
  let acc = 0, rej = 0;
  const ta = (rec.tool_actions ?? {}) as Record<string, { accepted?: number; rejected?: number }>;
  for (const k of Object.keys(ta)) { acc += num(ta[k]?.accepted); rej += num(ta[k]?.rejected); }
  return {
    actor: actorKey(rec.actor),
    date: typeof rec.date === "string" ? rec.date.slice(0, 10) : "",
    sessions: num(cm.num_sessions),
    commits: num(cm.commits_by_claude_code),
    prs: num(cm.pull_requests_by_claude_code),
    loc_added: num(loc.added),
    loc_removed: num(loc.removed),
    tokens_input: tin, tokens_output: tout, tokens_cache_read: tcr, tokens_cache_creation: tcc,
    cost_minor: cost, cost_currency: currency,
    tool_accepted: acc, tool_rejected: rej,
  };
}

/** Fetch daily Claude Code usage across [since, until] (one request per day, paginated). */
export async function fetchUsageRows(deps: HttpDeps, since: string, until: string): Promise<UsageRow[]> {
  const rows: UsageRow[] = [];
  for (const day of eachDate(since, until)) {
    const recs = await paginate<Record<string, unknown>>(
      deps, USAGE_URL, { starting_at: day, limit: "1000" },
      (b) => {
        const body = (b ?? {}) as Record<string, unknown>;
        return { items: (body.data as Record<string, unknown>[]) ?? [], nextCursor: body.has_more ? ((body.next_page as string) ?? null) : null };
      },
      "page",
    );
    for (const rec of recs) rows.push(toUsageRow(rec));
  }
  return rows;
}
