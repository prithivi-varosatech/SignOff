import type { UsageRow, ActivityRow } from "./anthropic/types.js";

export interface LocalRow {
  actor: string;
  date: string;
  approvals: number;
  audit_allow: number;
  audit_block: number;
}

export interface MergedRow {
  actor: string;
  date: string;
  approvals: number;
  audit_allow: number;
  audit_block: number;
  sessions?: number;
  commits?: number;
  prs?: number;
  loc_added?: number;
  loc_removed?: number;
  tokens_input?: number;
  tokens_output?: number;
  tokens_cache_read?: number;
  tokens_cache_creation?: number;
  cost_minor?: number;
  cost_currency?: string;
  tool_accepted?: number;
  tool_rejected?: number;
  activity_count?: number;
}

export interface OrgMonitoring {
  configured: boolean;
  since: string;
  until: string;
  rows: MergedRow[];
  errors: string[];
}

/** Normalize an actor for the join key. Emails are case-insensitive, and the
 *  local side (git user.email) and the Anthropic side (account email) routinely
 *  differ in casing/whitespace — without this, the same person fragments across
 *  two rows. Lower-case + trim is the single chokepoint that keeps one person's
 *  local and Anthropic activity on one row. */
export function normalizeActor(actor: string): string {
  return actor.trim().toLowerCase();
}

/** Full outer join of local rows, Anthropic usage rows, and Anthropic activity
 *  rows by (actor, date). Actor is normalized (lower-case + trim) so casing
 *  differences between git and Anthropic emails don't split a person. Rows
 *  present on only one side keep the other side's numeric fields as 0 (locals)
 *  or undefined (Anthropic-only fields). */
export function mergeRows(local: LocalRow[], usage: UsageRow[], activity: ActivityRow[]): MergedRow[] {
  const map = new Map<string, MergedRow>();
  const get = (rawActor: string, date: string): MergedRow => {
    const actor = normalizeActor(rawActor);
    const k = `${actor}|${date}`;
    let r = map.get(k);
    if (!r) { r = { actor, date, approvals: 0, audit_allow: 0, audit_block: 0 }; map.set(k, r); }
    return r;
  };
  for (const l of local) {
    const r = get(l.actor, l.date);
    r.approvals += l.approvals; r.audit_allow += l.audit_allow; r.audit_block += l.audit_block;
  }
  for (const u of usage) {
    const r = get(u.actor, u.date);
    r.sessions = (r.sessions ?? 0) + u.sessions;
    r.commits = (r.commits ?? 0) + u.commits;
    r.prs = (r.prs ?? 0) + u.prs;
    r.loc_added = (r.loc_added ?? 0) + u.loc_added;
    r.loc_removed = (r.loc_removed ?? 0) + u.loc_removed;
    r.tokens_input = (r.tokens_input ?? 0) + u.tokens_input;
    r.tokens_output = (r.tokens_output ?? 0) + u.tokens_output;
    r.tokens_cache_read = (r.tokens_cache_read ?? 0) + u.tokens_cache_read;
    r.tokens_cache_creation = (r.tokens_cache_creation ?? 0) + u.tokens_cache_creation;
    r.cost_minor = (r.cost_minor ?? 0) + u.cost_minor;
    r.cost_currency = u.cost_currency;
    r.tool_accepted = (r.tool_accepted ?? 0) + u.tool_accepted;
    r.tool_rejected = (r.tool_rejected ?? 0) + u.tool_rejected;
  }
  for (const a of activity) {
    const r = get(a.actor, a.date);
    r.activity_count = (r.activity_count ?? 0) + a.activity_count;
  }
  return [...map.values()].sort((x, y) =>
    x.date < y.date ? 1 : x.date > y.date ? -1 : x.actor < y.actor ? -1 : x.actor > y.actor ? 1 : 0,
  );
}
