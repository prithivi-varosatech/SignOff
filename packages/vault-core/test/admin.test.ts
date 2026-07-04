import { describe, it, expect } from "vitest";
import { isAdmin, assertAdmin, withAdminRemoved, NotAdminError } from "../src/admin.js";
import type { VaultConfig } from "../src/types.js";

const base: VaultConfig = { name: "d", created_at: "2026-01-01T00:00:00Z" };

describe("admin helpers", () => {
  it("treats empty/absent admins as unrestricted", () => {
    expect(isAdmin(base, "anyone@o.c")).toBe(true);
    expect(isAdmin({ ...base, admins: [] }, "anyone@o.c")).toBe(true);
  });

  it("restricts to listed admins when non-empty", () => {
    const cfg = { ...base, admins: ["a@o.c"] };
    expect(isAdmin(cfg, "a@o.c")).toBe(true);
    expect(isAdmin(cfg, "b@o.c")).toBe(false);
  });

  it("assertAdmin throws E_NOT_ADMIN for non-admins", () => {
    const cfg = { ...base, admins: ["a@o.c"] };
    expect(() => assertAdmin(cfg, "a@o.c")).not.toThrow();
    try {
      assertAdmin(cfg, "b@o.c");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(NotAdminError);
      expect((e as NotAdminError).code).toBe("E_NOT_ADMIN");
    }
  });

  it("withAdminRemoved refuses to remove the last admin", () => {
    expect(withAdminRemoved(["a@o.c", "b@o.c"], "a@o.c")).toEqual(["b@o.c"]);
    expect(() => withAdminRemoved(["a@o.c"], "a@o.c")).toThrow(/last admin/i);
  });
});
