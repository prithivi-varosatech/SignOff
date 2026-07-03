import fs from "node:fs/promises";
import {
  readManifest, manifestFeatureNames, getApprovalStatus, readApproval,
  resolveDocPath, hashContent, isStale, readAuditEntries,
  type ApprovalStatus, type DocumentType, type Manifest,
} from "@signoff/vault-core";
import { mergeRows, type LocalRow, type OrgMonitoring } from "./merge.js";
import { fetchUsageRows } from "./anthropic/analytics.js";
import { fetchActivityRows } from "./anthropic/compliance.js";
import type { HttpDeps } from "./anthropic/http.js";

export type DocStatus = ApprovalStatus | "not_found";

export interface FeatureReport {
  name: string;
  spec: DocStatus;
  plan: DocStatus;
  specStale: boolean;
  planStale: boolean;
}

export interface ReportTotals {
  features: number;
  approvedSpec: number;
  approvedPlan: number;
  byStatus: Record<DocStatus, number>;
  stale: number;
}

export interface Report {
  totals: ReportTotals;
  features: FeatureReport[];
  org?: OrgMonitoring;
}

const TYPES: DocumentType[] = ["spec", "plan"];
const DOC_TYPES: DocumentType[] = ["spec", "plan", "adr"];

/** True when an approval exists for this doc and the doc has changed since
 *  (vault-core isStale). Any read error ⇒ false (never crash a report). */
async function docStale(vaultPath: string, manifest: Manifest, feature: string, type: DocumentType): Promise<boolean> {
  try {
    const record = await readApproval(vaultPath, feature, type);
    if (!record) return false;
    const abs = resolveDocPath(vaultPath, manifest, feature, type);
    if (!abs) return false;
    return isStale(record, hashContent(await fs.readFile(abs)));
  } catch {
    return false;
  }
}

export async function collectReport(vaultPath: string): Promise<Report> {
  const manifest = await readManifest(vaultPath);
  const names = manifestFeatureNames(manifest);
  const byStatus: Record<DocStatus, number> = {
    approved: 0, in_review: 0, pending: 0, rejected: 0, not_found: 0,
  };
  const features: FeatureReport[] = [];
  let approvedSpec = 0, approvedPlan = 0, stale = 0;

  for (const name of names) {
    // adr keys satisfy Record<DocumentType,…>; TYPES (spec/plan only) drives the
    // loop, so adr is never collected or surfaced — ADR stays out of report coverage.
    const status: Record<DocumentType, DocStatus> = { spec: "not_found", plan: "not_found", adr: "not_found" };
    const staleFlag: Record<DocumentType, boolean> = { spec: false, plan: false, adr: false };
    for (const type of TYPES) {
      try {
        status[type] = (await getApprovalStatus(vaultPath, name, type)).status;
      } catch {
        status[type] = "not_found";
      }
      byStatus[status[type]] = (byStatus[status[type]] ?? 0) + 1;
      staleFlag[type] = await docStale(vaultPath, manifest, name, type);
      if (staleFlag[type]) stale++;
    }
    if (status.spec === "approved") approvedSpec++;
    if (status.plan === "approved") approvedPlan++;
    features.push({ name, spec: status.spec, plan: status.plan, specStale: staleFlag.spec, planStale: staleFlag.plan });
  }

  return { totals: { features: names.length, approvedSpec, approvedPlan, byStatus, stale }, features };
}

/** Local per-(actor, day) rows: 'approved' history actions across all doc types,
 *  plus gate-source audit allow/block counts. Tolerant of missing/bad data. */
export async function collectLocalRows(vaultPath: string): Promise<LocalRow[]> {
  const map = new Map<string, LocalRow>();
  const get = (actor: string, date: string): LocalRow => {
    const k = `${actor}|${date}`;
    let r = map.get(k);
    if (!r) { r = { actor, date, approvals: 0, audit_allow: 0, audit_block: 0 }; map.set(k, r); }
    return r;
  };

  const manifest = await readManifest(vaultPath);
  for (const name of manifestFeatureNames(manifest)) {
    for (const type of DOC_TYPES) {
      const rec = await readApproval(vaultPath, name, type).catch(() => null);
      if (!rec) continue;
      for (const h of rec.history ?? []) {
        if (h.action !== "approved") continue;
        if (typeof h.by !== "string" || typeof h.at !== "string") continue;
        get(h.by, h.at.slice(0, 10)).approvals++;
      }
    }
  }

  const entries = await readAuditEntries(vaultPath).catch(() => []);
  for (const e of entries) {
    if (e.source !== "gate") continue;
    const r = get(e.actor, e.ts.slice(0, 10));
    if (e.decision === "allow") r.audit_allow++;
    else if (e.decision === "block") r.audit_block++;
  }

  return [...map.values()];
}

export interface OrgOptions {
  since: string;
  until: string;
  adminKey?: string;
  fetchImpl?: typeof fetch;
}

/** Build the org-monitoring section: local rows always; Anthropic rows only when
 *  an admin key is present. Adapter failures are collected, not fatal. */
export async function collectOrgMonitoring(vaultPath: string, opts: OrgOptions): Promise<OrgMonitoring> {
  const local = await collectLocalRows(vaultPath);
  if (!opts.adminKey) {
    return { configured: false, since: opts.since, until: opts.until, rows: mergeRows(local, [], []), errors: [] };
  }
  const deps: HttpDeps = { fetch: opts.fetchImpl ?? fetch, adminKey: opts.adminKey };
  const errors: string[] = [];
  const usage = await fetchUsageRows(deps, opts.since, opts.until).catch((e: unknown) => {
    errors.push(`analytics: ${e instanceof Error ? e.message : String(e)}`); return [];
  });
  const activity = await fetchActivityRows(deps, opts.since, opts.until).catch((e: unknown) => {
    errors.push(`compliance: ${e instanceof Error ? e.message : String(e)}`); return [];
  });
  return { configured: true, since: opts.since, until: opts.until, rows: mergeRows(local, usage, activity), errors };
}
