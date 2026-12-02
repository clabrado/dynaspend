import { describe, expect, it } from "vitest";
import { ENTITY_ID, entityLogsDql, entityTarget, entityType, environmentAppUrl, entityLink, notebookLink, dqlString } from "../data/deepLinks";

const HOST = "HOST-AAAAAAAAAAAAAAAA";

describe("deep links", () => {
  it("recognises entity ids and their types", () => {
    expect(ENTITY_ID.test(HOST)).toBe(true);
    expect(ENTITY_ID.test("HOST-xyz")).toBe(false);
    expect(entityType(HOST)).toBe("HOST");
    expect(entityType("K8S_CLUSTER-AAAAAAAAAAAAAAAA")).toBe("K8S_CLUSTER");
    expect(entityType("nope")).toBeNull();
  });
  it("routes an entity type to its app and unknown types to Smartscape", () => {
    expect(entityTarget("HOST", HOST)!.appId).toBe("dynatrace.infraops");
    expect(entityTarget("K8S_CLUSTER", "K8S_CLUSTER-AAAAAAAAAAAAAAAA")!.appId).toBe("dynatrace.kubernetes");
    expect(entityTarget("APPLICATION", "APPLICATION-AAAAAAAAAAAAAAAA")!.appId).toBe("dynatrace.smartscape");
    expect(entityTarget("HOST", "bad id")).toBeNull();
  });
  it("gives no link outside AppEngine instead of a dead one", () => {
    expect(entityLink("HOST", HOST)).toBeNull();
    expect(notebookLink("fetch logs")).toBeNull();
    expect(notebookLink("  ")).toBeNull();
    expect(environmentAppUrl("dynatrace.logs")).toBeNull();
  });
  it("builds a host logs query only for a valid host id and escapes the name", () => {
    expect(entityLogsDql("bad")).toBeNull();
    expect(entityLogsDql("APPLICATION-AAAAAAAAAAAAAAAA")).toBeNull();
    const q = entityLogsDql(HOST, 'a"b')!;
    expect(q).toContain(dqlString(HOST));
    expect(q).toContain('"a\\"b"');
    expect(q).toContain("limit 200");
  });
});
