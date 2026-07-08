import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { simpleGit } from 'simple-git'
import {
  VaultManager,
  readVaultConfig,
  updateVaultConfig,
  assertAdmin,
  type VaultConfig,
  readApproval,
  writeApproval,
  stageAndCommit,
  pullRebase,
  push,
  getSyncState,
  isRebaseInProgress,
  SyncConflictError,
  readWorkflows,
  getWorkflowForType,
  getApprovalStatus,
  listFeatureNames,
  inferFeatureName,
  approvalRelPath,
  readManifest,
  writeManifest,
  getFeatureDoc,
  manifestRelPath,
  listCategories,
  upsertCategory,
  removeCategory,
  setFeatureCategory,
  setFeatureTags,
  setFeatureTier,
  setFeatureTicket,
  renameFeature,
  normalizeTier,
  type Tier,
  resolveDocPath,
  hashContent,
  isStale,
  migrateToIndex,
  applyReviewerAction,
  deriveStatus,
  projectRootOf,
  readComments,
  writeComments,
  addThread,
  addReply,
  setResolved,
  commentsRelPath,
  addRemote,
  publishBranch as corePublishBranch,
  cloneVault as coreCloneVault,
  classifyGitError,
  auditRelPaths,
  readAuditEntries,
  getPersonalQueue,
  getVaultActivityTally,
  type AuditEntry,
  type VaultInfo,
  type VaultWorkflows,
  type WorkflowConfig,
  type ApprovalRecord,
  type DocumentType,
  type ReviewAction,
  type CommentsFile,
  type GitErrorKind,
  type SyncState,
  type Category,
  type CheckApprovalResult,
  type Ticket,
  type QueueItem,
  type ActivityTally,
} from '@signoff/vault-core'
import type { FeatureEntry, GitCommit, GitStatus, ReviewResult, VaultOpenResult, PerTypeApprovers, AggregatedQueueItem, QueueAggregate } from '../shared/ipc-types.js'

/** True when a remote is configured AND the branch tracks it. */
async function isOnline(vaultPath: string): Promise<boolean> {
  const s = await getSyncState(vaultPath)
  return s.hasRemote && s.hasUpstream
}

function isPushReject(message: string): boolean {
  const m = message.toLowerCase()
  return m.includes('rejected') || m.includes('non-fast-forward') || m.includes('failed to push')
}

/**
 * Atomic state mutation: pull latest → re-apply the logical change onto it →
 * commit → push (retry on non-fast-forward rejection). applyFn re-reads the
 * latest state from disk, writes the mutated file(s), and returns the in-repo
 * paths it changed + the commit message.
 *
 * Conflicts are RETURNED (not thrown) so callers can surface a resync prompt.
 * A non-conflict pull failure degrades to a local-only commit so the user's
 * action is never lost.
 *
 * On a push rejection we re-pull (`pull --rebase`) and retry rather than
 * `git reset --hard`-ing to the upstream: a hard reset would silently discard
 * any local work, whereas a rebase replays our single transaction commit on top
 * of the advanced remote and leaves the tree intact. The only case we refuse to
 * auto-resolve is a *pre-existing* local divergence (more than one unpushed
 * commit before we even apply): there we surface a conflict so the user resyncs
 * deliberately instead of having unrelated local commits silently rebased.
 */
async function transact(
  vaultPath: string,
  applyFn: () => Promise<{ files: string[]; message: string }>,
): Promise<ReviewResult> {
  const online = await isOnline(vaultPath)
  const { name, email } = await resolveVaultAuthor(vaultPath)
  // Pre-existing divergence guard: if the branch already carries more than one
  // unpushed commit relative to its upstream, a fast push could only succeed by
  // rebasing those (possibly unrelated) commits onto the advanced remote. Refuse
  // and let the user resync rather than reordering their local history for them.
  if (online && (await getSyncState(vaultPath)).ahead > 1) {
    return { pushed: false, conflict: true, reason: 'local commits diverge from the remote — resync required' }
  }
  // Apply + commit our single transaction commit once, then sync it to the
  // remote. On push-reject we rebase the commit onto the advanced remote and
  // retry the push — we never re-run applyFn (that would duplicate the commit)
  // and never hard-reset (that would discard local work).
  let lastErr = ''
  let committed = false
  for (let attempt = 0; attempt < 3; attempt++) {
    if (online) {
      try {
        await pullRebase(vaultPath)
      } catch (e) {
        if (e instanceof SyncConflictError) {
          // rebase conflict — surface it to the caller so the UI can prompt resync
          return { pushed: false, conflict: true, reason: e.message }
        }
        if (committed) {
          // We already have our commit locally; a later pull failed (network).
          // The change is safe on disk — report unsynced rather than losing it.
          return { pushed: false, reason: e instanceof Error ? e.message : String(e) }
        }
        // network/auth/other pull failure → degrade to offline: apply + commit locally
        const { files, message } = await applyFn()
        await stageAndCommit(vaultPath, files, message, email, name)
        return { pushed: false, reason: e instanceof Error ? e.message : String(e) }
      }
    }
    if (!committed) {
      const { files, message } = await applyFn()
      await stageAndCommit(vaultPath, files, message, email, name)
      committed = true
    }
    if (!online) return { pushed: false, reason: 'no remote configured' }
    try {
      await push(vaultPath)
      return { pushed: true }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err)
      if (!isPushReject(lastErr)) return { pushed: false, reason: lastErr }
      // Remote advanced between our pull and push. Loop back: the next iteration
      // re-runs `pull --rebase`, replaying our already-made commit on top of the
      // new remote tip (no hard reset, no lost work), then retries the push. A
      // real content conflict surfaces as SyncConflictError from pullRebase.
    }
  }
  return { pushed: false, reason: lastErr }
}

/**
 * Commit any uncommitted session-audit files (audit/*.jsonl) as one batch, using
 * the existing pull→commit→push transaction. No-op when there are no audit
 * changes, so we never create empty commits. The syncing user's identity is the
 * committer; each entry records its own actor.
 */
export async function commitAuditLog(vaultPath: string): Promise<void> {
  const files = await auditRelPaths(vaultPath)
  if (files.length === 0) return
  const status = await simpleGit(vaultPath).status()
  const changed = [
    ...status.not_added, ...status.created, ...status.modified, ...status.staged,
  ].some((p) => p.startsWith('audit/'))
  if (!changed) return
  await transact(vaultPath, async () => ({
    files,
    message: 'chore(audit): sync session audit log',
  }))
}

/** Read-only view of the session audit log, optionally filtered to one feature. */
export async function readAuditLog(vaultPath: string, feature?: string): Promise<AuditEntry[]> {
  return readAuditEntries(vaultPath, feature ? { feature } : {})
}

async function resolveVaultAuthor(vaultPath: string): Promise<{ name: string; email: string }> {
  const git = simpleGit(vaultPath)
  const [nameRes, emailRes] = await Promise.all([
    git.getConfig('user.name'),
    git.getConfig('user.email'),
  ])
  return { name: nameRes.value ?? 'Unknown', email: emailRes.value ?? 'unknown@local' }
}

export async function listVaults(): Promise<VaultInfo[]> {
  return VaultManager.listVaults()
}

/** Remove a vault from the recent-projects list (registry only; disk untouched). */
export async function removeVault(vaultPath: string): Promise<void> {
  return VaultManager.removeVault(vaultPath)
}

const VAULT_DIR = '.signoff'

/** Add `.signoff/` to the project's .gitignore so the vault stays uncommitted there. */
async function ensureGitignored(projectRoot: string): Promise<void> {
  const gitignore = path.join(projectRoot, '.gitignore')
  let content = ''
  try {
    content = await fs.readFile(gitignore, 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  if (content.split(/\r?\n/).some((l) => l.trim() === `${VAULT_DIR}/` || l.trim() === VAULT_DIR)) return
  const prefix = content && !content.endsWith('\n') ? content + '\n' : content
  await fs.writeFile(gitignore, `${prefix}${VAULT_DIR}/\n`)
}

/** Resolve a user-picked directory to a vault dir: a project root resolves to
 *  its `.signoff/`; an already-vault dir is used directly. */
async function resolveVaultDir(selected: string): Promise<string> {
  for (const name of [VAULT_DIR]) {
    const nested = path.join(selected, name)
    try {
      await fs.access(path.join(nested, 'config.json'))
      return nested
    } catch {
      /* not this one */
    }
  }
  return selected
}

/** Classify a markdown file as spec, plan, or adr from its path/filename. */
function classifyDoc(relPath: string): DocumentType {
  const p = relPath.toLowerCase()
  const base = path.basename(p)
  if (/(^|\/)adrs?(\/|$)/.test(p) || /(^|-)adrs?\.md$/.test(base) || base.includes('decision-record')) return 'adr'
  if (/(^|\/)plans?(\/|$)/.test(p) || /plan/.test(base)) return 'plan'
  return 'spec'
}

/** Recursively collect .md files under a directory (ignoring nested .signoff). */
async function walkMarkdown(dir: string): Promise<string[]> {
  const out: string[] = []
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name === '.signoff' || e.name === '.git' || e.name === 'node_modules') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walkMarkdown(full)))
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(full)
  }
  return out
}

/** Detect the project's existing docs (docs/) and register each
 *  markdown file in the vault manifest by project-relative path — no copy made. */
async function importProjectDocs(
  projectRoot: string,
  vaultDir: string,
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  const { name, email } = await resolveVaultAuthor(vaultDir)
  const vault = await VaultManager.open(vaultDir)
  const cfgRoots = vault.config.doc_roots ?? ['docs']
  // Collect all markdown files upfront so total is known before processing
  const allFiles: string[] = []
  for (const root of cfgRoots) {
    allFiles.push(...(await walkMarkdown(path.join(projectRoot, root))))
  }
  const total = allFiles.length
  if (total === 0) {
    if (onProgress) onProgress(0, 0)
    return 0
  }
  let count = 0
  let done = 0
  for (const file of allFiles) {
    try {
      const rel = path.relative(projectRoot, file).split(path.sep).join('/')
      const type = classifyDoc(rel)
      const feature = inferFeatureName(path.basename(file))
      if (!feature) {
        done++
        if (onProgress) onProgress(done, total)
        continue
      }
      await vault.submitForReview(feature, type, rel, email, name)
      count++
    } catch {
      /* skip a doc that fails to import; setup still completes */
    }
    done++
    if (onProgress) onProgress(done, total)
  }
  return count
}

export async function createVault(
  projectRoot: string,
  name: string,
  approvers?: PerTypeApprovers,
  onProgress?: (done: number, total: number) => void
): Promise<VaultOpenResult> {
  const vaultDir = path.join(projectRoot, VAULT_DIR)
  const manager = await VaultManager.create(vaultDir, name)
  await ensureGitignored(projectRoot)
  // Detect and register the project's existing docs so the vault isn't empty.
  // Best-effort: a doc-import failure must not abort setup.
  try {
    await importProjectDocs(projectRoot, vaultDir, onProgress)
  } catch {
    /* ignore — vault is created; docs can be added later */
  }
  // Write approvers to workflows before registering, so a registered vault always
  // reflects the requested approvers. A failed approver write rejects without
  // registering; the .signoff dir on disk can be opened/retried later.
  const cleanList = (xs: string[]): string[] => [...new Set(xs.map((a) => a.trim()).filter(Boolean))]
  const perType = {
    spec: cleanList(approvers?.spec ?? []),
    plan: cleanList(approvers?.plan ?? []),
    adr: cleanList(approvers?.adr ?? []),
  }
  if (perType.spec.length || perType.plan.length || perType.adr.length) {
    const workflows = await readWorkflows(vaultDir)
    workflows.spec.required_approvers = perType.spec
    workflows.plan.required_approvers = perType.plan
    workflows.adr.required_approvers = perType.adr
    await writeVaultWorkflows(vaultDir, workflows)
  }
  // The creator becomes the initial admin (resolved from the new repo's git identity).
  const { email: creatorEmail } = await resolveVaultAuthor(vaultDir)
  await updateConfigBridge(vaultDir, { admins: [creatorEmail] })
  await VaultManager.registerVault({
    name: manager.config.name,
    path: vaultDir,
    last_opened: new Date().toISOString(),
  })
  return { name: manager.config.name, path: vaultDir }
}

export async function openExistingVault(selected: string): Promise<VaultOpenResult> {
  const vaultDir = await resolveVaultDir(selected)
  // Migrate legacy docs-as-vault layout to index-by-path (best-effort)
  try { await migrateToIndex(vaultDir) } catch { /* best-effort */ }
  const manager = await VaultManager.open(vaultDir)
  let warning: string | undefined
  try {
    if ((await getSyncState(vaultDir)).hasUpstream) await pullRebase(vaultDir)
  } catch { /* offline/conflict surfaced later */ }
  // A pull whose rebase hit a conflict (or otherwise stalled) can leave the repo
  // mid-rebase. Detect that explicitly instead of silently swallowing it, so the
  // UI can warn the user rather than letting them act on a half-applied tree.
  if (await isRebaseInProgress(vaultDir)) {
    warning = 'A previous sync left this vault mid-rebase. Resolve or abort the rebase before making changes.'
    console.warn(`openExistingVault: ${vaultDir} is mid-rebase`)
  }
  await VaultManager.registerVault({
    name: manager.config.name,
    path: vaultDir,
    last_opened: new Date().toISOString(),
  })
  return { name: manager.config.name, path: vaultDir, ...(warning ? { warning } : {}) }
}

/**
 * Register any markdown in the project's doc roots that isn't already in the
 * manifest. Only *new* (feature, type) pairs are submitted — existing docs and
 * their approval state are left untouched — so this is safe to run on every sync.
 * Returns the number of newly registered documents.
 */
async function importNewProjectDocs(vaultPath: string): Promise<number> {
  const projectRoot = projectRootOf(vaultPath)
  const { name, email } = await resolveVaultAuthor(vaultPath)
  const vault = await VaultManager.open(vaultPath)
  const cfgRoots = vault.config.doc_roots ?? ['docs']
  const files: string[] = []
  for (const root of cfgRoots) files.push(...(await walkMarkdown(path.join(projectRoot, root))))
  const manifest = await readManifest(vaultPath)
  const seen = new Set<string>()
  let count = 0
  for (const file of files) {
    const rel = path.relative(projectRoot, file).split(path.sep).join('/')
    const type = classifyDoc(rel)
    const feature = inferFeatureName(path.basename(file))
    if (!feature) continue
    const key = `${feature}:${type}`
    if (seen.has(key) || getFeatureDoc(manifest, feature, type)) continue
    seen.add(key)
    try {
      await vault.submitForReview(feature, type, rel, email, name)
      count++
    } catch {
      /* skip a doc that fails to register; sync still succeeds */
    }
  }
  return count
}

export async function syncVault(vaultPath: string): Promise<void> {
  // Pull first, then pick up any newly added local docs. Detection runs even if
  // the pull fails (offline / no upstream) so local documents still appear.
  try {
    await pullRebase(vaultPath)
  } finally {
    await importNewProjectDocs(vaultPath).catch(() => {})
    await commitAuditLog(vaultPath).catch(() => {})
  }
}

export async function listFeatures(vaultPath: string): Promise<FeatureEntry[]> {
  const manifest = await readManifest(vaultPath)
  const byId = new Map(manifest.categories.map((c) => [c.id, c] as const))
  const entries = await listFeatureNames(vaultPath)
  const results: FeatureEntry[] = []
  for (const name of entries) {
    const [specStatus, planStatus, adrStatus] = await Promise.all([
      getApprovalStatus(vaultPath, name, 'spec'),
      getApprovalStatus(vaultPath, name, 'plan'),
      getApprovalStatus(vaultPath, name, 'adr'),
    ])
    const docs = manifest.features[name]
    results.push({
      name,
      spec: specStatus.status,
      plan: planStatus.status,
      adr: adrStatus.status,
      category: (docs?.category && byId.get(docs.category)) || null,
      tags: docs?.tags ?? [],
      tier: normalizeTier(docs?.tier),
      ticket: docs?.ticket ?? null,
      paths: {
        ...(docs?.spec ? { spec: docs.spec } : {}),
        ...(docs?.plan ? { plan: docs.plan } : {}),
        ...(docs?.adr ? { adr: docs.adr } : {}),
      },
    })
  }
  return results
}

export async function listCategoriesBridge(vaultPath: string): Promise<Category[]> {
  return listCategories(await readManifest(vaultPath))
}

export async function upsertCategoryBridge(vaultPath: string, category: Category): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, upsertCategory(await readManifest(vaultPath), category))
    return { files: [manifestRelPath], message: `chore: upsert category ${category.name}` }
  })
}

export async function removeCategoryBridge(vaultPath: string, id: string): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, removeCategory(await readManifest(vaultPath), id))
    return { files: [manifestRelPath], message: `chore: remove category ${id}` }
  })
}

export async function setFeatureCategoryBridge(
  vaultPath: string,
  feature: string,
  categoryId: string | null,
): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, setFeatureCategory(await readManifest(vaultPath), feature, categoryId))
    return { files: [manifestRelPath], message: `chore: set category of ${feature}` }
  })
}

export async function setFeatureTagsBridge(
  vaultPath: string,
  feature: string,
  tags: string[],
): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, setFeatureTags(await readManifest(vaultPath), feature, tags))
    return { files: [manifestRelPath], message: `chore: set tags of ${feature}` }
  })
}

export async function setFeatureTierBridge(
  vaultPath: string,
  feature: string,
  tier: Tier,
): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, setFeatureTier(await readManifest(vaultPath), feature, tier))
    return { files: [manifestRelPath], message: `chore: set tier of ${feature} = ${tier}` }
  })
}

export async function setFeatureTicketBridge(vaultPath: string, feature: string, ticket: Ticket | null): Promise<ReviewResult> {
  return transact(vaultPath, async () => {
    await writeManifest(vaultPath, setFeatureTicket(await readManifest(vaultPath), feature, ticket))
    return { files: [manifestRelPath], message: ticket ? `chore: set ticket for ${feature}` : `chore: clear ticket for ${feature}` }
  })
}

export async function renameFeatureBridge(
  vaultPath: string,
  from: string,
  to: string
): Promise<ReviewResult> {
  const { email } = await resolveVaultAuthor(vaultPath)
  return transact(vaultPath, async () => ({
    files: await renameFeature(vaultPath, from, to, email),
    message: `feature: rename ${from} → ${to}`,
  }))
}

export async function readDocument(vaultPath: string, feature: string, type: DocumentType): Promise<string> {
  const abs = resolveDocPath(vaultPath, await readManifest(vaultPath), feature, type)
  if (!abs) throw new Error(`no ${type} registered for ${feature}`)
  return fs.readFile(abs, 'utf-8')
}

export async function getDocumentApproval(
  vaultPath: string,
  feature: string,
  type: DocumentType
): Promise<ApprovalRecord | null> {
  return readApproval(vaultPath, feature, type)
}

export async function getDocumentStatus(
  vaultPath: string,
  feature: string,
  type: DocumentType
): Promise<CheckApprovalResult> {
  return getApprovalStatus(vaultPath, feature, type)
}

/** Write the real project file. Content lives in the project repo, not the vault repo.
 *  Returns { pushed: false } — nothing to push for vault. */
export async function writeDocument(
  vaultPath: string,
  feature: string,
  type: DocumentType,
  content: string
): Promise<ReviewResult> {
  const abs = resolveDocPath(vaultPath, await readManifest(vaultPath), feature, type)
  if (!abs) throw new Error(`no ${type} registered for ${feature}`)
  await fs.writeFile(abs, content)
  // Content lives in the project repo, not the vault — nothing to push here.
  return { pushed: false, reason: 'document saved to the project; not part of the vault repo' }
}

export async function reviewAction(
  vaultPath: string,
  feature: string,
  type: DocumentType,
  action: ReviewAction,
  message?: string | null
): Promise<ReviewResult> {
  const { email } = await resolveVaultAuthor(vaultPath)
  // Read the workflow config, enforce membership, and derive status ALL inside
  // the transaction — after pullRebase advances workflows.json from the remote —
  // so enforcement and status derivation use the same post-pull state we commit.
  //
  // Security gate (issue #46): a corrupt/unreadable workflows.json leaves the
  // required-approver set UNKNOWN. We must NOT coerce that to [] (which would
  // both skip membership enforcement and let deriveStatus treat "any reviewer
  // wins"). Instead we fail CLOSED: refuse the action, and — should we ever
  // reach deriveStatus with an unknown set — pass `null` (never []) so vault-core
  // never returns "approved". Only an intentionally-empty required_approvers from
  // a *successfully parsed* config is treated as [].
  return transact(vaultPath, async () => {
    let wf: WorkflowConfig
    try {
      wf = getWorkflowForType(await readWorkflows(vaultPath), type)
    } catch (err) {
      // Config unreadable/unparseable → required set unknown → fail closed.
      throw new Error(
        `refusing to review ${feature}/${type}: workflow config is unreadable (${err instanceof Error ? err.message : String(err)})`
      )
    }
    const required = wf.required_approvers ?? []
    if (required.length && !required.includes(email)) {
      throw new Error(`only ${required.join(', ')} may review ${feature}/${type}`)
    }
    const record = await readApproval(vaultPath, feature, type)
    if (!record) throw new Error(`no approval record for ${feature}/${type}`)
    const abs = resolveDocPath(vaultPath, await readManifest(vaultPath), feature, type)
    let hash: string | undefined
    try { hash = abs ? hashContent(await fs.readFile(abs)) : undefined } catch { hash = undefined }
    let updated = applyReviewerAction(record, email, action, new Date().toISOString(), hash, message ?? null)
    updated = { ...updated, status: deriveStatus(updated, required, hash ?? null, { mode: wf.approval_mode, minApprovals: wf.min_approvals }) }
    await writeApproval(vaultPath, updated)
    return { files: [approvalRelPath(feature, type)], message: `review: ${action} ${feature}/${type} by ${email}` }
  })
}

export async function readDocComments(vaultPath: string, feature: string, type: DocumentType): Promise<CommentsFile> {
  return readComments(vaultPath, feature, type)
}

export async function addCommentThread(vaultPath: string, feature: string, type: DocumentType, section: string, line: number, body: string, quote?: string): Promise<CommentsFile> {
  const { email } = await resolveVaultAuthor(vaultPath)
  let out!: CommentsFile
  const result = await transact(vaultPath, async () => {
    out = addThread(await readComments(vaultPath, feature, type), {
      id: randomUUID(), section, line, resolved: false,
      ...(quote ? { quote } : {}),
      comments: [{ id: randomUUID(), by: email, at: new Date().toISOString(), body }],
    })
    await writeComments(vaultPath, feature, type, out)
    return { files: [commentsRelPath(feature, type)], message: `comment: add thread on ${feature}/${type}` }
  })
  // If a sync conflict prevented the applyFn from running, out was never assigned — surface it.
  if (result.conflict) throw new SyncConflictError(result.reason ?? 'sync conflict')
  return out
}

export async function addCommentReply(vaultPath: string, feature: string, type: DocumentType, threadId: string, body: string): Promise<CommentsFile> {
  const { email } = await resolveVaultAuthor(vaultPath)
  let out!: CommentsFile
  const result = await transact(vaultPath, async () => {
    out = addReply(await readComments(vaultPath, feature, type), threadId, { id: randomUUID(), by: email, at: new Date().toISOString(), body })
    await writeComments(vaultPath, feature, type, out)
    return { files: [commentsRelPath(feature, type)], message: `comment: reply on ${feature}/${type}` }
  })
  if (result.conflict) throw new SyncConflictError(result.reason ?? 'sync conflict')
  return out
}

export async function setCommentResolved(vaultPath: string, feature: string, type: DocumentType, threadId: string, resolved: boolean): Promise<CommentsFile> {
  let out!: CommentsFile
  const result = await transact(vaultPath, async () => {
    out = setResolved(await readComments(vaultPath, feature, type), threadId, resolved)
    await writeComments(vaultPath, feature, type, out)
    return { files: [commentsRelPath(feature, type)], message: `comment: ${resolved ? 'resolve' : 'reopen'} thread on ${feature}/${type}` }
  })
  if (result.conflict) throw new SyncConflictError(result.reason ?? 'sync conflict')
  return out
}

export async function readProjectClaudeMd(vaultPath: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(projectRootOf(vaultPath), 'CLAUDE.md'), 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export async function readVaultWorkflows(vaultPath: string): Promise<VaultWorkflows> {
  return readWorkflows(vaultPath)
}

/** Write and commit the vault's workflows.json.
 *  Commits locally only (no transaction/push) — the next mutation's pull integrates this change. */
export async function writeVaultWorkflows(vaultPath: string, workflows: VaultWorkflows): Promise<void> {
  await assertVaultAdmin(vaultPath)
  await fs.writeFile(path.join(vaultPath, 'workflows.json'), JSON.stringify(workflows, null, 2) + '\n')
  const { name, email } = await resolveVaultAuthor(vaultPath)
  await stageAndCommit(vaultPath, ['workflows.json'], 'chore: update reviewers', email, name)
}

export async function readConfigBridge(vaultPath: string): Promise<VaultConfig> {
  return readVaultConfig(vaultPath)
}

/** Resolve the current vault author and throw NotAdminError if not an admin. */
export async function assertVaultAdmin(vaultPath: string): Promise<void> {
  const cfg = await readVaultConfig(vaultPath)
  const { email } = await resolveVaultAuthor(vaultPath)
  assertAdmin(cfg, email)
}

/** Update config.json. Changing `admins` is admin-guarded; metadata is not. */
export async function updateConfigBridge(
  vaultPath: string,
  patch: Partial<Pick<VaultConfig, 'name' | 'alias' | 'description' | 'admins'>>,
): Promise<VaultConfig> {
  if (patch.admins !== undefined) {
    // Guard only when an admin list already exists (empty/absent = bootstrap allowed).
    const current = await readVaultConfig(vaultPath)
    const hasExistingAdmins = (current.admins ?? []).length > 0
    if (hasExistingAdmins) await assertVaultAdmin(vaultPath)
    // Last-admin invariant: once a vault has at least one admin, a patch must never
    // drop the list to empty — that would permanently lock everyone out of admin-only
    // actions (e.g. changing admins again, connecting a remote).
    if (hasExistingAdmins && patch.admins.length === 0) {
      throw new Error('Cannot remove the last admin')
    }
  }
  const updated = await updateVaultConfig(vaultPath, patch)
  const { name, email } = await resolveVaultAuthor(vaultPath)
  await stageAndCommit(vaultPath, ['config.json'], 'chore: update project settings', email, name)
  // Keep the recents registry name in sync when the canonical name changes.
  if (patch.name) {
    await VaultManager.registerVault({ name: updated.name, path: vaultPath, last_opened: new Date().toISOString() })
  }
  return updated
}

/** True when the approved document has changed since the approval was recorded. */
export async function isDocumentStale(vaultPath: string, feature: string, type: DocumentType): Promise<boolean> {
  const record = await readApproval(vaultPath, feature, type)
  if (!record) return false
  const abs = resolveDocPath(vaultPath, await readManifest(vaultPath), feature, type)
  if (!abs) return false
  try {
    return isStale(record, hashContent(await fs.readFile(abs)))
  } catch {
    return false
  }
}

/** The git identity (name + email) configured for this vault. */
export async function getVaultAuthor(vaultPath: string): Promise<{ name: string; email: string }> {
  return resolveVaultAuthor(vaultPath)
}

/** Recent commits in the vault repo, newest first. */
export async function getVaultLog(vaultPath: string): Promise<GitCommit[]> {
  try {
    const log = await simpleGit(vaultPath).log({ maxCount: 80 })
    return log.all.map((c) => ({
      hash: c.hash,
      short: c.hash.slice(0, 7),
      message: c.message,
      author: c.author_name,
      date: c.date,
      refs: c.refs,
    }))
  } catch {
    return []
  }
}

/** Branch + ahead/behind relative to the tracked remote branch. */
export async function getVaultStatus(vaultPath: string): Promise<GitStatus> {
  try {
    const s = await simpleGit(vaultPath).status()
    return { branch: s.current, tracking: s.tracking, ahead: s.ahead, behind: s.behind }
  } catch {
    return { branch: null, tracking: null, ahead: 0, behind: 0 }
  }
}

/** Push to the remote, reporting success/failure for the UI. */
export async function pushVault(vaultPath: string): Promise<{ ok: boolean; error?: string; errorKind?: GitErrorKind }> {
  try {
    await push(vaultPath)
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg, errorKind: classifyGitError(msg) }
  }
}

/** Set the upstream and push: `git push -u origin <branch>`.
 *  Delegates to vault-core's hardened wrapper (GIT_TERMINAL_PROMPT=0, unsafe flags). */
export async function publishBranch(vaultPath: string): Promise<{ ok: boolean; error?: string; errorKind?: GitErrorKind }> {
  try {
    await corePublishBranch(vaultPath)
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg, errorKind: classifyGitError(msg) }
  }
}

/** The vault's `origin` remote URL, or null if none is configured. */
export async function getVaultRemote(vaultPath: string): Promise<string | null> {
  try {
    const remotes = await simpleGit(vaultPath).getRemotes(true)
    const origin = remotes.find((r) => r.name === 'origin') ?? remotes[0]
    return origin?.refs.fetch || origin?.refs.push || null
  } catch {
    return null
  }
}

/** Add a remote and publish the current branch to it (sets upstream). */
export async function connectRemote(
  vaultPath: string,
  url: string,
): Promise<{ ok: boolean; error?: string; errorKind?: GitErrorKind }> {
  await assertVaultAdmin(vaultPath)
  try {
    await addRemote(vaultPath, url)
    await corePublishBranch(vaultPath)
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: msg, errorKind: classifyGitError(msg) }
  }
}

/** Clone a remote vault and register it in the local registry. */
export async function cloneVault(url: string, destDir: string): Promise<VaultOpenResult> {
  try {
    await coreCloneVault(url, destDir)
  } catch (err) {
    // validateRemoteUrl / git clone failures (bad scheme, "-"-leading URL,
    // unreachable remote) surface as a clean, user-facing message instead of a
    // raw git stderr dump or an option-injection attempt reaching the shell.
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`Couldn't clone that repository: ${msg}`)
  }
  let manager
  try {
    manager = await VaultManager.open(destDir)
  } catch {
    throw new Error('That repository is not a Signoff vault.')
  }
  await VaultManager.registerVault({ name: manager.config.name, path: destDir, last_opened: new Date().toISOString() })
  return { name: manager.config.name, path: destDir }
}

/** Return the current sync state for a vault. */
export async function getSyncStateBridge(vaultPath: string): Promise<SyncState> {
  return getSyncState(vaultPath)
}

/**
 * Combines the personal queue and team activity tally across every vault in
 * the local registry. Identity is resolved per vault (not globally) via the
 * same git-config lookup `vault:author` already uses, so a person with
 * different git emails per repo gets correctly-attributed results per vault.
 * A vault whose directory is no longer reachable (deleted, unmounted) is
 * skipped and named in `unreachableVaults` rather than failing the aggregate.
 */
export async function getQueueAggregate(): Promise<QueueAggregate> {
  const vaults = await listVaults()
  const reviewQueue: AggregatedQueueItem[] = []
  const mySubmissions: AggregatedQueueItem[] = []
  const activityByEmail = new Map<string, ActivityTally>()
  const unreachableVaults: string[] = []

  for (const vault of vaults) {
    let email: string
    try {
      email = (await getVaultAuthor(vault.path)).email
    } catch {
      unreachableVaults.push(vault.name)
      continue
    }

    let personal: { reviewQueue: QueueItem[]; mySubmissions: QueueItem[] }
    let tally: ActivityTally[]
    try {
      ;[personal, tally] = await Promise.all([
        getPersonalQueue(vault.path, email),
        getVaultActivityTally(vault.path),
      ])
    } catch {
      unreachableVaults.push(vault.name)
      continue
    }

    for (const item of personal.reviewQueue) {
      reviewQueue.push({ ...item, vaultPath: vault.path, vaultName: vault.name })
    }
    for (const item of personal.mySubmissions) {
      mySubmissions.push({ ...item, vaultPath: vault.path, vaultName: vault.name })
    }
    for (const t of tally) {
      const existing = activityByEmail.get(t.email) ?? { email: t.email, approved: 0, changes_requested: 0, submitted: 0 }
      activityByEmail.set(t.email, {
        email: t.email,
        approved: existing.approved + t.approved,
        changes_requested: existing.changes_requested + t.changes_requested,
        submitted: existing.submitted + t.submitted,
      })
    }
  }

  const totalActions = (t: ActivityTally) => t.approved + t.changes_requested + t.submitted
  const activity = [...activityByEmail.values()].sort((a, b) => {
    const diff = totalActions(b) - totalActions(a)
    return diff !== 0 ? diff : a.email.localeCompare(b.email)
  })

  return { reviewQueue, mySubmissions, activity, unreachableVaults }
}
