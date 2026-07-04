import path from "node:path";
import type { DocumentType } from "./types.js";
import { readManifest, manifestFeatureNames } from "./manifest.js";
import { validateFeatureName } from "./feature.js";

/** Directory a document type lives in: spec → specs, plan → plans, adr → adrs. */
function docTypeDir(type: DocumentType): string {
  return type === "spec" ? "specs" : type === "adr" ? "adrs" : "plans";
}

/** Path to a document in the vault: specs/<feature>.md, plans/<feature>.md, or adrs/<feature>.md. */
export function documentPath(
  vaultPath: string,
  feature: string,
  type: DocumentType
): string {
  validateFeatureName(feature);
  return path.join(vaultPath, docTypeDir(type), `${feature}.md`);
}

/** Relative (in-repo) path to a document, for staging. */
export function documentRelPath(feature: string, type: DocumentType): string {
  validateFeatureName(feature);
  return path.posix.join(docTypeDir(type), `${feature}.md`);
}

/** Relative (in-repo) path to an approval record, for staging. */
export function approvalRelPath(feature: string, type: DocumentType): string {
  validateFeatureName(feature);
  return path.posix.join("approvals", `${feature}.${type}.json`);
}

/** Feature names present in the vault, from the manifest. */
export async function listFeatureNames(vaultPath: string): Promise<string[]> {
  return manifestFeatureNames(await readManifest(vaultPath));
}
