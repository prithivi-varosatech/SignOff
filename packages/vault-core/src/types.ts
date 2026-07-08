export type DocumentType = "spec" | "plan" | "adr";

export type ApprovalAction =
  | "submitted"
  | "resubmitted"
  | "started_review"
  | "approved"
  | "requested_changes"
  | "reopened"
  | "renamed";

export type ApprovalStatus =
  | "pending"
  | "in_review"
  | "approved"
  | "rejected"
  | "not_found";

export type ReviewerStatus = "pending" | "in_review" | "approved" | "changes_requested";

export type ApprovalMode = "unanimous" | "threshold";

export interface ReviewerState {
  status: ReviewerStatus;
  at: string;              // ISO 8601 UTC
  content_hash?: string;   // doc hash at approve/request_changes time
}

export interface ApprovalHistoryEntry {
  action: ApprovalAction;
  by: string;       // git commit email of the actor
  at: string;       // ISO 8601 UTC
  message: string | null;
  content_hash?: string;   // sha-256 of the doc bytes when this action was recorded
}

export interface ApprovalRecord {
  document: string;           // e.g. "spec.md"
  feature: string;            // e.g. "user-auth"
  type: DocumentType;
  workflow: string;           // workflow key used, e.g. "spec"
  status: ApprovalStatus;
  reviewers: Record<string, ReviewerState>;
  history: ApprovalHistoryEntry[];
}

export interface WorkflowConfig {
  required_approvers: string[];   // git emails
  optional_approvers?: string[];
  min_approvals: number;
  approval_mode?: ApprovalMode;   // absent ⇒ "unanimous"
  require_diagram?: boolean;      // absent ⇒ false
}

export interface VaultWorkflows {
  spec: WorkflowConfig;
  plan: WorkflowConfig;
  adr: WorkflowConfig;
}

export interface VaultConfig {
  name: string;
  alias?: string;        // display override shown in the UI
  description?: string;  // freeform notes
  admins?: string[];     // git emails allowed to edit critical config; empty/absent = unrestricted
  org?: string;          // optional, legacy
  created_at: string;    // ISO 8601 UTC
  doc_roots?: string[];  // dirs scanned for docs; default ["docs"]
}

export interface VaultInfo {
  name: string;
  path: string;           // absolute path to vault directory
  last_opened: string;    // ISO 8601 UTC
}

export interface VaultsRegistry {
  vaults: VaultInfo[];
}

export interface PublishResult {
  vault_path: string;
  document_path: string;
  commit_sha: string;
}

export interface CheckApprovalResult {
  status: ApprovalStatus;
  approved_by?: string;
  approved_at?: string;
  stale?: boolean;
  missing_diagram?: boolean;     // require_diagram is on and the doc has no diagram
}

export interface QueueItem {
  feature: string;
  type: DocumentType;
  status: ApprovalStatus;
  stale: boolean;
  created_at: string | null;
  first_reviewed_at: string | null;
  last_activity_at: string | null;
}

export interface ActivityTally {
  email: string;
  approved: number;
  changes_requested: number;
  submitted: number;
}
