import type { ApprovalRecord, ApprovalStatus, ReviewerStatus, ApprovalAction, ApprovalMode } from "./types.js";

export type ReviewAction = "start_review" | "approve" | "request_changes" | "reopen";

const NEXT: Record<ReviewAction, ReviewerStatus> = {
  start_review: "in_review",
  approve: "approved",
  request_changes: "changes_requested",
  reopen: "in_review",
};

const HISTORY_ACTION: Record<ReviewAction, ApprovalAction> = {
  start_review: "started_review",
  approve: "approved",
  request_changes: "requested_changes",
  reopen: "reopened",
};

/** Apply a reviewer's action, returning a new record. Throws on illegal transitions. */
export function applyReviewerAction(
  record: ApprovalRecord,
  email: string,
  action: ReviewAction,
  now: string,
  contentHash?: string,
  message?: string | null
): ApprovalRecord {
  const reviewers = record.reviewers ?? {};
  const current = reviewers[email]?.status ?? "pending";
  if ((action === "approve" || action === "request_changes") && current !== "in_review") {
    throw new Error(`reviewer must be in review before "${action}" (current: ${current})`);
  }
  const state = {
    status: NEXT[action],
    at: now,
    ...(action === "approve" || action === "request_changes" ? { content_hash: contentHash } : {}),
  };
  return {
    ...record,
    reviewers: { ...reviewers, [email]: state },
    history: [...(record.history ?? []), { action: HISTORY_ACTION[action], by: email, at: now, message: message ?? null, content_hash: contentHash }],
  };
}

/**
 * Roll the per-reviewer statuses up to a single document status.
 *
 * `requiredApprovers` is the configured required-approver set, or `null` when
 * that set is UNKNOWN (e.g. the workflow config could not be read/parsed). When
 * the required set is unknown we MUST fail closed: never return "approved",
 * because we cannot prove the policy was satisfied. This is the security gate —
 * a missing/corrupt workflows.json must not downgrade to "any reviewer wins".
 */
export function deriveStatus(
  record: ApprovalRecord,
  requiredApprovers: string[] | null,
  currentHash: string | null,
  options?: { mode?: ApprovalMode; minApprovals?: number; diagramOk?: boolean }
): ApprovalStatus {
  const reviewers = record.reviewers ?? {};
  const entries = Object.entries(reviewers);
  // A required-but-missing diagram is an unmet content precondition on approval:
  // when false, an otherwise-approved doc must NOT be "approved" (mirrors staleness).
  const diagramOk = options?.diagramOk !== false;
  const approvedFresh = (s: { status: ReviewerStatus; content_hash?: string }) =>
    s.status === "approved" && (!currentHash || s.content_hash === currentHash);

  // changes requested by any required reviewer wins, unless the document was
  // resubmitted with new content since — an explicit content_hash mismatch is
  // positive proof the rejection is stale. Missing hash data on either side
  // means we cannot prove staleness, so it still blocks (fail closed, same
  // direction as approvedFresh but inverted: unknown data keeps code gated).
  const changesRequestedStale = (s: { content_hash?: string }) =>
    s.content_hash != null && currentHash != null && s.content_hash !== currentHash;

  if (
    requiredApprovers !== null &&
    requiredApprovers.some((e) => reviewers[e]?.status === "changes_requested" && !changesRequestedStale(reviewers[e]))
  ) {
    return "rejected";
  }

  if (requiredApprovers === null) {
    // Required set unknown — fail closed; never "approved".
  } else if (requiredApprovers.length > 0) {
    if (options?.mode === "threshold") {
      const min = Math.min(
        requiredApprovers.length,
        Math.max(1, Math.floor(options.minApprovals ?? 1) || 1)
      );
      const freshCount = requiredApprovers.filter((e) => reviewers[e] && approvedFresh(reviewers[e])).length;
      if (freshCount >= min && diagramOk) return "approved";
    } else if (requiredApprovers.every((e) => reviewers[e] && approvedFresh(reviewers[e])) && diagramOk) {
      return "approved";
    }
  } else if (entries.some(([, s]) => approvedFresh(s)) && diagramOk) {
    return "approved";
  }

  if (entries.some(([, s]) => s.status === "in_review" || s.status === "approved" || s.status === "changes_requested")) {
    return "in_review";
  }
  return "pending";
}
