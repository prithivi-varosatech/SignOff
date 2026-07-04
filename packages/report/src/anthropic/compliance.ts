import { paginate, ANTHROPIC_BASE, type HttpDeps } from "./http.js";
import type { ActivityRow } from "./types.js";

const ACTIVITIES_URL = `${ANTHROPIC_BASE}/v1/compliance/activities`;

/** The UTC calendar day of an RFC-3339 timestamp. A naive slice(0,10) would take
 *  the OFFSET-local day for a non-Zulu timestamp (e.g. ...-08:00), drifting a day
 *  vs the analytics side (which is genuinely UTC). Parse → toISOString normalizes
 *  to UTC first. Returns "" for an unparseable value. */
function utcDay(iso: unknown): string {
  if (typeof iso !== "string") return "";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10);
}

/**
 * Fetch compliance activities in [since, until] (server-side date filter),
 * paging newest→older via after_id, and aggregate per user-actor email + UTC
 * day. Non-user actors (no email — api/admin/system) are dropped: the report is
 * per developer.
 */
export async function fetchActivityRows(deps: HttpDeps, since: string, until: string): Promise<ActivityRow[]> {
  const acts = await paginate<Record<string, unknown>>(
    deps, ACTIVITIES_URL,
    {
      limit: "1000",
      "created_at.gte": `${since}T00:00:00Z`,
      "created_at.lte": `${until}T23:59:59Z`,
    },
    (b) => {
      const body = (b ?? {}) as Record<string, unknown>;
      const items = (body.data as Record<string, unknown>[]) ?? [];
      // Prefer deriving the cursor from the last item's own id: the server may
      // report has_more without a top-level last_id, and dropping the cursor
      // there would silently truncate the results. Fall back to the top-level
      // last_id when the last item has no usable id.
      const lastId = items.length ? (items[items.length - 1].id as string | undefined) : undefined;
      const nextCursor = body.has_more ? (lastId ?? (body.last_id as string) ?? null) : null;
      return { items, nextCursor };
    },
    "after_id",
  );

  const map = new Map<string, ActivityRow>();
  for (const a of acts) {
    const actor = (a.actor ?? {}) as Record<string, unknown>;
    const email = actor.email_address;
    if (typeof email !== "string" || !email) continue;
    const date = utcDay(a.created_at);
    const key = `${email}|${date}`;
    let row = map.get(key);
    if (!row) { row = { actor: email, date, activity_count: 0, by_type: {} }; map.set(key, row); }
    row.activity_count++;
    const t = typeof a.type === "string" ? a.type : "unknown";
    row.by_type[t] = (row.by_type[t] ?? 0) + 1;
  }
  return [...map.values()];
}
