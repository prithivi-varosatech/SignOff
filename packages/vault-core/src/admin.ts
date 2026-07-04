import type { VaultConfig } from "./types.js";

export class NotAdminError extends Error {
  readonly code = "E_NOT_ADMIN";
  constructor(email: string) {
    super(`${email} is not an admin of this vault`);
    this.name = "NotAdminError";
  }
}

/** Empty/absent admins = unrestricted (legacy vaults). Otherwise membership check. */
export function isAdmin(config: VaultConfig, email: string): boolean {
  const admins = config.admins ?? [];
  return admins.length === 0 || admins.includes(email);
}

export function assertAdmin(config: VaultConfig, email: string): void {
  if (!isAdmin(config, email)) throw new NotAdminError(email);
}

/** Remove an admin, refusing to empty a non-empty list (keep at least one). */
export function withAdminRemoved(admins: string[], email: string): string[] {
  const next = admins.filter((a) => a !== email);
  if (admins.length > 0 && next.length === 0) {
    throw new Error("Cannot remove the last admin");
  }
  return next;
}
