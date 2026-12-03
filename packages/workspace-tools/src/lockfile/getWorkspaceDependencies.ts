import type { LockDependencyGraph } from "./types.js";

/**
 * Get the external packages that a workspace package installs, as sorted lock file keys. This includes transitive
 * dependencies and the dependencies of linked workspace packages (also transitively), since changes to those can
 * affect the package's tasks.
 *
 * Keys identify exactly which install of a package is used, such as pnpm peer dependency and patch variants of the
 * same version. A link to a directory that isn't a workspace package is returned as `link:<path>`.
 *
 * @param workspacePath The package directory relative to the lock file's directory, with `/` separators, or `.`
 * @returns `undefined` if the package isn't in the lock file. Otherwise, the `dependencies`, and any `missing`
 * dependency keys that couldn't be found in the lock file (which means the result is incomplete).
 */
export function getWorkspaceDependencies(
  graph: LockDependencyGraph,
  workspacePath: string
): { dependencies: string[]; missing: string[] } | undefined {
  if (!graph.workspaces[workspacePath]) {
    return undefined;
  }

  const dependencies = new Set<string>();
  const missing: string[] = [];
  const visitedWorkspaces = new Set<string>([workspacePath]);
  const pendingWorkspaces = [workspacePath];
  const pendingPackages: string[] = [];
  const addPackages = (keys: string[]) => {
    for (const key of keys) {
      if (!dependencies.has(key)) {
        dependencies.add(key);
        pendingPackages.push(key);
      }
    }
  };

  for (let current = pendingWorkspaces.pop(); current !== undefined; current = pendingWorkspaces.pop()) {
    const workspace = graph.workspaces[current];
    if (!workspace) {
      dependencies.add(`link:${current}`);
      continue;
    }
    addPackages(workspace.dependencies);
    for (const link of workspace.links) {
      if (!visitedWorkspaces.has(link)) {
        visitedWorkspaces.add(link);
        pendingWorkspaces.push(link);
      }
    }
  }

  for (let key = pendingPackages.pop(); key !== undefined; key = pendingPackages.pop()) {
    const packageDependencies = graph.packages[key];
    if (packageDependencies) {
      addPackages(packageDependencies);
    } else {
      missing.push(key);
    }
  }

  return { dependencies: [...dependencies].sort(), missing: missing.sort() };
}
