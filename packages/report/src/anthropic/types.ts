/** Normalized Claude Code Analytics row, keyed by actor email + UTC date. */
export interface UsageRow {
  actor: string;
  date: string;
  sessions: number;
  commits: number;
  prs: number;
  loc_added: number;
  loc_removed: number;
  tokens_input: number;
  tokens_output: number;
  tokens_cache_read: number;
  tokens_cache_creation: number;
  cost_minor: number;      // summed across models, in minor currency units (e.g. cents)
  cost_currency: string;
  tool_accepted: number;   // summed across tools
  tool_rejected: number;
}

/** Normalized Compliance activity row, keyed by actor email + UTC date. */
export interface ActivityRow {
  actor: string;
  date: string;
  activity_count: number;
  by_type: Record<string, number>;
}
