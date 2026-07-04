import { simpleGit } from "simple-git";
import { projectRootOf } from "@signoff/vault-core";

/**
 * Resolve the human's git identity for authoring commits and approval history.
 *
 * Resolves against the PROJECT root (the dir containing the vault), not the
 * vault (.signoff) repo — mirroring audit-record.ts. The vault is its own git
 * repo with no local user identity, so resolving there falls through to global
 * config, which can differ from the project-local identity.
 *
 * Fails closed: if no real git identity (user.name + user.email) is configured,
 * this throws rather than fabricating a placeholder. CLAUDE.md forbids
 * hardcoded authors and requires the human user's real git identity on every
 * commit and approval-history entry.
 */
export async function resolveGitAuthor(
  vaultPath: string
): Promise<{ name: string; email: string }> {
  const projectRoot = projectRootOf(vaultPath);
  const git = simpleGit(projectRoot);
  const [nameResult, emailResult] = await Promise.all([
    git.getConfig("user.name"),
    git.getConfig("user.email"),
  ]);
  const name = nameResult.value;
  const email = emailResult.value;
  if (!name || !email) {
    throw new Error(
      "No git identity configured. Set user.name and user.email in your git config " +
        `(e.g. \`git config user.name "Your Name"\` and \`git config user.email you@example.com\`) ` +
        "so SignOff can attribute this action to you."
    );
  }
  return { name, email };
}
