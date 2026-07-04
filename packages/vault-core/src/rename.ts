import { promises as fs } from "node:fs";
import path from "node:path";
import type { DocumentType } from "./types.js";
import { readManifest, writeManifest, manifestRelPath, projectRootOf } from "./manifest.js";
import { validateFeatureName } from "./feature.js";
import { readApproval, writeApproval, approvalFilePath } from "./approval.js";
import { commentsRelPath } from "./comments.js";
import { readActiveFeature, writeActiveFeature } from "./activeFeature.js";

const DOC_TYPES: DocumentType[] = ["spec", "plan", "adr"];

/**
 * Rename a feature everywhere it is an identity key: manifest entry,
 * approval records (with a "renamed" history entry), comments files, and the
 * project's active-feature pointer. Doc files on disk are NOT renamed — the
 * manifest maps feature → path. Returns the vault-relative paths changed so
 * the caller can stage them as one commit.
 *
 * Crash-safety ordering: this proceeds in four phases and MUST NOT interleave
 * them, so that a crash at any point leaves the vault in one of two
 * unambiguous, fully-valid states — never a half-renamed one:
 *   A. Validate  — all pre-checks, including refusing to clobber an orphaned
 *      `to` file (one that exists on disk without a manifest entry). Throws
 *      before any file is touched.
 *   B. Write new — write every new approval file (with the rewritten
 *      `feature` field and a "renamed" history entry) and COPY (not move)
 *      every comments file to its new path. No deletions here: if this phase
 *      fails partway, the vault is still fully valid under `from` (the new
 *      files are harmless untracked duplicates).
 *   C. Commit identity — write the manifest with the feature moved from
 *      `from` to `to`, then update the active-feature pointer if it names
 *      `from`. Once this completes, the vault is valid under `to`.
 *   D. Delete old — remove the old approval and comments files now that the
 *      new identity is fully committed. If this phase fails partway, the
 *      leftover old files are harmless (the manifest no longer points at
 *      them).
 * A crash before C completes: vault is valid under the OLD name (plus
 * harmless duplicates from B). A crash after C completes: vault is valid
 * under the NEW name (plus harmless leftovers pending D).
 */
export async function renameFeature(
  vaultPath: string,
  from: string,
  to: string,
  by: string
): Promise<string[]> {
  validateFeatureName(from);
  validateFeatureName(to);
  if (from === to) return [];
  const manifest = await readManifest(vaultPath);
  if (!manifest.features[from]) throw new Error(`feature "${from}" not found`);
  if (manifest.features[to]) throw new Error(`feature "${to}" already exists`);

  // Phase A (cont'd): refuse to clobber orphaned files at the `to` path —
  // files that exist on disk despite `to` being absent from the manifest
  // (e.g. left over from a previous partial/failed operation).
  for (const type of DOC_TYPES) {
    if (await pathExists(approvalFilePath(vaultPath, to, type))) {
      throw new Error(`feature "${to}" already exists`);
    }
    if (await pathExists(path.join(vaultPath, commentsRelPath(to, type)))) {
      throw new Error(`feature "${to}" already exists`);
    }
  }

  const changed: string[] = [];
  const at = new Date().toISOString();
  const movedApprovals: DocumentType[] = [];
  const movedComments: DocumentType[] = [];

  // Phase B: write new approval + comments files. No deletions.
  for (const type of DOC_TYPES) {
    const record = await readApproval(vaultPath, from, type);
    if (record) {
      const prevHash = record.history[record.history.length - 1]?.content_hash;
      const renamed = {
        ...record,
        feature: to,
        history: [
          ...record.history,
          { action: "renamed" as const, by, at, message: `from ${from}`, content_hash: prevHash },
        ],
      };
      await writeApproval(vaultPath, renamed); // writes to the `to` path (path derives from record.feature)
      movedApprovals.push(type);
      changed.push(path.posix.join("approvals", `${from}.${type}.json`));
      changed.push(path.posix.join("approvals", `${to}.${type}.json`));
    }
    const oldComments = path.join(vaultPath, commentsRelPath(from, type));
    try {
      await fs.copyFile(oldComments, path.join(vaultPath, commentsRelPath(to, type)));
      movedComments.push(type);
      changed.push(commentsRelPath(from, type), commentsRelPath(to, type));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  // Phase C: commit the identity change.
  manifest.features[to] = manifest.features[from];
  delete manifest.features[from];
  await writeManifest(vaultPath, manifest);
  changed.push(manifestRelPath);

  const pointer = await readActiveFeature(projectRootOf(vaultPath)).catch(() => null);
  if (pointer?.feature === from) {
    await writeActiveFeature(projectRootOf(vaultPath), { ...pointer, feature: to });
    changed.push("active-feature.json");
  }

  // Phase D: delete the old files now that the new identity is committed.
  for (const type of movedApprovals) {
    await fs.rm(approvalFilePath(vaultPath, from, type));
  }
  for (const type of movedComments) {
    await fs.rm(path.join(vaultPath, commentsRelPath(from, type)));
  }

  return changed;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}
