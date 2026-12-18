import type { LockDependencyGraph, LockGraphNode } from "./types.js";

/** Records of each graph's workspaces and packages, which are reused for every workspace package in the graph */
const recordCache = new WeakMap<
  LockDependencyGraph,
  { workspaces: Map<string, string>; packages: Map<string, string> }
>();

/**
 * Get the external packages that a workspace package installs, as sorted lock file keys. This includes transitive
 * dependencies and the dependencies of linked workspace packages (also transitively), since changes to those can
 * affect the package's tasks. Links from installed packages (such as overrides with `link:`) are followed too.
 *
 * Keys identify exactly which install of a package is used, such as pnpm peer dependency and patch variants of the
 * same version. A link to a directory that isn't a workspace package in the lock file is returned as `link:<path>`.
 * If that directory is a workspace package, the lock file is out of date, and callers should treat the result as
 * incomplete. Also treat every result as incomplete if `graph.incomplete` is set.
 *
 * @param workspacePath The package directory relative to the lock file's directory, with `/` separators, or `.`
 * @returns `undefined` if the package isn't in the lock file. Otherwise:
 * - `dependencies`: the reachable package keys.
 * - `edges`: one canonical record for each reachable workspace package and installed package, with each of its
 *   dependency names and the key (or link path) that the name resolves to. Use these to detect changes: unlike
 *   `dependencies`, they change when a dependency switches to a version (or alias target) that's reachable elsewhere.
 * - `missing`: dependency keys that couldn't be found in the lock file, which means the result is incomplete.
 */
export function getWorkspaceDependencies(
  graph: LockDependencyGraph,
  workspacePath: string
): { dependencies: string[]; edges: string[]; missing: string[] } | undefined {
  if (!getNode(graph.workspaces, workspacePath)) {
    return undefined;
  }

  const getRecord = createRecordGetter(graph);
  const dependencies = new Set<string>();
  const workspaceRecords: string[] = [];
  const missing: string[] = [];
  const visitedWorkspaces = new Set<string>([workspacePath]);
  const pendingWorkspaces = [workspacePath];
  const pendingPackages: string[] = [];
  const addDependencies = (node: LockGraphNode) => {
    for (const key of Object.values(node.dependencies)) {
      if (!dependencies.has(key)) {
        dependencies.add(key);
        pendingPackages.push(key);
      }
    }
    for (const link of Object.values(node.links)) {
      if (!visitedWorkspaces.has(link)) {
        visitedWorkspaces.add(link);
        pendingWorkspaces.push(link);
      }
    }
  };

  // Workspace packages and installed packages can each lead to the other, so repeat until neither has pending work
  while (pendingWorkspaces.length || pendingPackages.length) {
    for (let current = pendingWorkspaces.pop(); current !== undefined; current = pendingWorkspaces.pop()) {
      const workspace = getNode(graph.workspaces, current);
      if (workspace) {
        workspaceRecords.push(getRecord("workspace", current));
        addDependencies(workspace);
      } else {
        // Callers (such as lage's hasher) mark the result incomplete if this path is a workspace package
        dependencies.add(`link:${current}`);
      }
    }

    for (let key = pendingPackages.pop(); key !== undefined; key = pendingPackages.pop()) {
      const node = getNode(graph.packages, key);
      if (node) {
        addDependencies(node);
      } else {
        missing.push(key);
      }
    }
  }

  const sortedDependencies = [...dependencies].sort();
  // Package records follow the sorted keys, so they don't need to be sorted again
  const packageRecords = sortedDependencies
    .filter((key) => getNode(graph.packages, key))
    .map((key) => getRecord("package", key));
  return {
    dependencies: sortedDependencies,
    edges: [...packageRecords, ...workspaceRecords.sort()],
    missing: missing.sort(),
  };
}

/** Get a function that returns the memoized record of one of the graph's workspaces or packages */
function createRecordGetter(graph: LockDependencyGraph): (type: "workspace" | "package", id: string) => string {
  let records = recordCache.get(graph);
  if (!records) {
    records = { workspaces: new Map(), packages: new Map() };
    recordCache.set(graph, records);
  }
  const { workspaces, packages } = records;

  return (type, id) => {
    const cache = type === "workspace" ? workspaces : packages;
    let record = cache.get(id);
    if (record === undefined) {
      const node = getNode(type === "workspace" ? graph.workspaces : graph.packages, id)!;
      // JSON keeps records unambiguous, since keys and paths can contain any separator
      const fields = [type, id, getSortedEntries(node.dependencies), getSortedEntries(node.links)];
      const { resolution } = node;
      record = JSON.stringify(
        resolution ? [...fields, resolution.tarball ?? null, resolution.integrity ?? null] : fields
      );
      cache.set(id, record);
    }
    return record;
  };
}

/** Get a graph node without matching inherited properties (such as a path named `constructor`) */
function getNode(nodes: { [id: string]: LockGraphNode }, id: string): LockGraphNode | undefined {
  return Object.prototype.hasOwnProperty.call(nodes, id) ? nodes[id] : undefined;
}

function getSortedEntries(map: { [name: string]: string }): [string, string][] {
  return Object.entries(map).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}
