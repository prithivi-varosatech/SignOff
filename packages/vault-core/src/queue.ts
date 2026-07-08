import fs from "node:fs/promises";
import type { ApprovalAction, ApprovalRecord, DocumentType, QueueItem, ActivityTally } from "./types.js";
import { listFeatureNames } from "./layout.js";
import { readApproval, getApprovalStatus } from "./approval.js";
import { readWorkflows, getWorkflowForType } from "./workflow.js";
import { readManifest, resolveDocPath, hashContent } from "./manifest.js";

const DOC_TYPES: DocumentType[] = ["spec", "plan", "adr"];

function firstEntryAt(record: ApprovalRecord, action: ApprovalAction): string | null {
  return record.history.find((e) => e.action === action)?.at ?? null;
}

function lastActivityAt(record: ApprovalRecord): string | null {
  return record.history.length > 0 ? record.history[record.history.length - 1].at : null;
}

function lastSubmitter(record: ApprovalRecord): string | null {
  const subs = record.history.filter((e) => e.action === "submitted" || e.action === "resubmitted");
  return subs.length > 0 ? subs[subs.length - 1].by : null;
}

async function currentContentHash(vaultPath: string, feature: string, type: DocumentType): Promise<string | null> {
  try {
    const manifest = await readManifest(vaultPath);
    const abs = resolveDocPath(vaultPath, manifest, feature, type);
    if (!abs) return null;
    return hashContent(await fs.readFile(abs));
  } catch {
    return null;
  }
}

async function toQueueItem(
  vaultPath: string,
  feature: string,
  type: DocumentType,
  record: ApprovalRecord
): Promise<QueueItem> {
  const { status, stale } = await getApprovalStatus(vaultPath, feature, type);
  return {
    feature,
    type,
    status,
    stale: stale ?? false,
    created_at: firstEntryAt(record, "submitted"),
    first_reviewed_at: firstEntryAt(record, "started_review"),
    last_activity_at: lastActivityAt(record),
  };
}

/**
 * A vault's personal dashboard for one email: what's waiting on them as a
 * reviewer, and what they've submitted that isn't fully approved yet.
 *
 * Fails closed on a missing/corrupt workflows.json: nobody is treated as a
 * required approver, so reviewQueue stays empty rather than guessing. This
 * mirrors getApprovalStatus, which independently fails closed on the same
 * error (a broken workflow config never lets a document read as "approved").
 */
export async function getPersonalQueue(
  vaultPath: string,
  email: string
): Promise<{ reviewQueue: QueueItem[]; mySubmissions: QueueItem[] }> {
  const features = await listFeatureNames(vaultPath);
  const reviewQueue: QueueItem[] = [];
  const mySubmissions: QueueItem[] = [];

  let requiredByType: Record<DocumentType, string[]>;
  try {
    const workflows = await readWorkflows(vaultPath);
    requiredByType = {
      spec: getWorkflowForType(workflows, "spec").required_approvers ?? [],
      plan: getWorkflowForType(workflows, "plan").required_approvers ?? [],
      adr: getWorkflowForType(workflows, "adr").required_approvers ?? [],
    };
  } catch {
    requiredByType = { spec: [], plan: [], adr: [] };
  }

  for (const feature of features) {
    for (const type of DOC_TYPES) {
      const record = await readApproval(vaultPath, feature, type);
      if (!record) continue;

      const item = await toQueueItem(vaultPath, feature, type, record);
      const isOpen = item.status === "pending" || item.status === "in_review";

      if (requiredByType[type].includes(email) && isOpen) {
        const mineEntry = record.reviewers?.[email];
        const mine = mineEntry?.status ?? "pending";
        let alreadyActedThisRound = false;
        if (mine === "approved") {
          alreadyActedThisRound = !item.stale;
        } else if (mine === "changes_requested") {
          const currentHash = await currentContentHash(vaultPath, feature, type);
          const isStaleRejection =
            mineEntry?.content_hash != null && currentHash != null && mineEntry.content_hash !== currentHash;
          alreadyActedThisRound = !isStaleRejection;
        }
        if (!alreadyActedThisRound) reviewQueue.push(item);
      }

      const needsMyAttention = item.status === "pending" || item.status === "in_review" || item.status === "rejected";
      if (lastSubmitter(record) === email && needsMyAttention) mySubmissions.push(item);
    }
  }

  return { reviewQueue, mySubmissions };
}

function totalActions(t: ActivityTally): number {
  return t.approved + t.changes_requested + t.submitted;
}

export async function getVaultActivityTally(vaultPath: string): Promise<ActivityTally[]> {
  const features = await listFeatureNames(vaultPath);
  const tallies = new Map<string, ActivityTally>();

  const bump = (email: string, key: "approved" | "changes_requested" | "submitted") => {
    const t = tallies.get(email) ?? { email, approved: 0, changes_requested: 0, submitted: 0 };
    t[key] += 1;
    tallies.set(email, t);
  };

  for (const feature of features) {
    for (const type of DOC_TYPES) {
      const record = await readApproval(vaultPath, feature, type);
      if (!record) continue;
      for (const entry of record.history) {
        if (entry.action === "approved") bump(entry.by, "approved");
        else if (entry.action === "requested_changes") bump(entry.by, "changes_requested");
        else if (entry.action === "submitted" || entry.action === "resubmitted") bump(entry.by, "submitted");
      }
    }
  }

  return [...tallies.values()].sort((a, b) => {
    const diff = totalActions(b) - totalActions(a);
    return diff !== 0 ? diff : a.email.localeCompare(b.email);
  });
}
