import { describe, it, expect } from "vitest";
import path from "node:path";
import { documentPath, documentRelPath } from "../src/layout.js";

describe("layout document paths", () => {
  it("maps spec to specs/ and plan to plans/", () => {
    expect(documentRelPath("user-auth", "spec")).toBe("specs/user-auth.md");
    expect(documentRelPath("user-auth", "plan")).toBe("plans/user-auth.md");
  });

  it("maps adr to adrs/ (not plans/)", () => {
    // Regression: layout must agree with migrate.ts docTypeDir (adr -> adrs).
    expect(documentRelPath("db-choice", "adr")).toBe("adrs/db-choice.md");
    expect(documentPath("/tmp/vault", "db-choice", "adr")).toBe(
      path.join("/tmp/vault", "adrs", "db-choice.md")
    );
  });
});
