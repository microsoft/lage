import { describe, expect, it } from "@jest/globals";
import { removeNodes } from "../removeNodes.js";
import type { Target } from "../types/Target.js";

function target(id: string, dependencies: string[] = []): Target {
  return { id, task: id, label: id, cwd: "", dependencies, dependents: [], depSpecs: [] };
}

describe("removeNodes", () => {
  it("keeps the dependency between runnable tasks across consecutive noops", async () => {
    const test = target("test", ["outer"]);
    const graph = [test, target("outer", ["inner"]), target("inner", ["build"]), target("build", ["prepare"]), target("prepare")];

    const remaining = await removeNodes(graph, (node) => node.id === "outer" || node.id === "inner");

    expect(remaining.find((node) => node.id === test.id)?.dependencies).toEqual(["build"]);
  });
});
