import {
  readApproval,
  getApprovalStatus,
  listFeatureNames,
  type DocumentType,
} from "@signoff/vault-core";

export interface PendingItem {
  feature: string;
  type: string;
  submitted_at: string;
  submitted_by: string;
}

const DOC_TYPES: DocumentType[] = ["spec", "plan", "adr"];

export async function handleList(vaultPath: string): Promise<PendingItem[]> {
  const features = await listFeatureNames(vaultPath);
  const pending: PendingItem[] = [];

  for (const feature of features) {
    for (const type of DOC_TYPES) {
      const record = await readApproval(vaultPath, feature, type);
      if (!record) continue;

      // Status is derived from policy (reviewers + workflow), NOT read from the
      // persisted record.status, which can desync from the authoritative
      // derivation. getApprovalStatus is the single source of truth.
      const { status } = await getApprovalStatus(vaultPath, feature, type);
      if (status !== "pending") continue;

      const submittedEntry = record.history.find(
        (e) => e.action === "submitted" || e.action === "resubmitted"
      );
      pending.push({
        feature,
        type,
        submitted_at: submittedEntry?.at ?? record.history[0]?.at ?? "",
        submitted_by: submittedEntry?.by ?? record.history[0]?.by ?? "",
      });
    }
  }

  return pending;
}
