import crypto from "crypto";
import path from "path";
import type { Dependencies, LockDependency, LockDependencyGraph, ParsedLock } from "./types.js";

// pnpm lockfileVersion 13.0 (written by pnpm 12 with `lockfile.format: v13`, and planned as the default in pnpm 13).
// Packages are keyed by `name@version`, and references have no peer or patch suffix. A package installed with
// several sets of peers lists them under `snapshots`, and the referrer's scope selects which one a reference uses.
// This follows pnpm's reader (crates/lockfile/src/next_format/read in pnpm/pnpm), which rebuilds the
// lockfileVersion 9.0 snapshots. Keys are rebuilt the same way, so they match lockfileVersion 9.0 keys.

/** pnpm `pnpm-lock.yaml` format for lockfileVersion 13.0 (only the fields used here) */
export interface PnpmV13LockFile {
  lockfileVersion?: string | number;
  settings?: {
    catalogs?: { [catalog: string]: { [name: string]: string | { specifier: string; version: string } } };
    patchedDependencies?: { [selector: string]: string };
    dedupePeers?: boolean;
    peersSuffixMaxLength?: number;
  };
  projects?: { [projectPath: string]: PnpmV13Project };
  packages?: { [key: string]: PnpmV13Package };
}

interface PnpmV13Project {
  name?: string;
  dependencies?: PnpmV13ProjectDependencies;
  devDependencies?: PnpmV13ProjectDependencies;
  optionalDependencies?: PnpmV13ProjectDependencies;
}

type PnpmV13ProjectDependencies = {
  [alias: string]: string | { specifier: string; version?: string; with?: PnpmV13Bindings };
};

/** A version, or a map of version and the peer bindings that name one snapshot of the package */
type PnpmV13Reference = string | { version?: string; with?: PnpmV13Bindings };

type PnpmV13Bindings = { [peer: string]: PnpmV13Reference };

interface PnpmV13Snapshot {
  dependencies?: { [alias: string]: PnpmV13Reference };
  optionalDependencies?: { [alias: string]: PnpmV13Reference };
  /** A declared range, or details including the bound `version` (`below` for a peer that a dependency needs) */
  peerDependencies?: { [peer: string]: string | { version?: string; with?: PnpmV13Bindings; below?: boolean } };
}

interface PnpmV13Package extends PnpmV13Snapshot {
  /** Version of a package whose key doesn't contain it, such as a directory or tarball */
  version?: string;
  /** What differs between the package's snapshots, when it's installed with several sets of peers */
  snapshots?: PnpmV13Snapshot[];
}

interface Reference {
  version: string;
  /** The peer bindings that name one snapshot of the package (`with` in the lock file) */
  with?: Bindings;
}

type Bindings = Map<string, Reference>;

/** One install of a package, with one set of peer bindings */
interface Snapshot {
  /** `packages` key: `name@version` */
  key: string;
  name: string;
  dependencies: Map<string, Reference>;
  optionalDependencies: Map<string, Reference>;
  /** The package's own peers */
  peers: Bindings;
  /** Peers that a dependency below the package needs, bound by this package */
  peersBelow: Bindings;
}

interface ProjectDependency {
  alias: string;
  specifier: string;
  /** `undefined` if the version doesn't follow from the specifier */
  version: string | undefined;
  with?: Bindings;
  isOptional: boolean;
  isDev: boolean;
}

type Referrer = { project: string } | { snapshot: number };
type Provider = { snapshot: number } | { link: string } | { missing: string };
type Child = { alias: string; snapshot: number };

interface PatchGroup {
  exact: Map<string, string>;
  ranges: string[];
  all?: string;
}

const defaultPeersSuffixMaxLength = 1000;

/** Parse a pnpm lockfileVersion 13.0 lock file */
export function parsePnpmV13Lock(lockFile: PnpmV13LockFile): ParsedLock {
  const lock = new PnpmV13Lock(lockFile);
  return { type: "success", object: lock.getObject(), dependencyGraph: lock.getDependencyGraph() };
}

class PnpmV13Lock {
  private readonly snapshots: Snapshot[] = [];
  /** Each package's first snapshot and snapshot count, by `packages` key */
  private readonly packageRanges = new Map<string, { start: number; count: number }>();
  private readonly projects = new Map<string, ProjectDependency[]>();
  private readonly children: Child[][];
  private readonly projectChildren = new Map<string, Child[]>();
  /** Dependency keys that have no `packages` entry, by snapshot index or project path */
  private readonly missingChildren = new Map<number | string, string[]>();
  /** The referrer that first reaches each snapshot: the scope its peers are bound in */
  private readonly parents: (Referrer | undefined)[];
  private readonly providers: { name: string; provider: Provider }[][];

  constructor(private readonly lockFile: PnpmV13LockFile) {
    for (const [key, entry] of Object.entries(lockFile.packages ?? {})) {
      const shared = createSnapshot(key, entry ?? {});
      const snapshots = entry?.snapshots?.length
        ? entry.snapshots.map((snapshot) => mergeSnapshots(createSnapshot(key, snapshot ?? {}), shared))
        : [shared];
      this.packageRanges.set(key, { start: this.snapshots.length, count: snapshots.length });
      this.snapshots.push(...snapshots);
    }

    this.readProjects();
    this.children = this.snapshots.map((snapshot, index) =>
      this.chooseChildren(index, [snapshot.dependencies, snapshot.optionalDependencies], { snapshot: index })
    );
    for (const [projectPath, dependencies] of this.projects) {
      const references = new Map<string, Reference>();
      for (const { alias, version, with: bindings } of dependencies) {
        version !== undefined && references.set(alias, { version, with: bindings });
      }
      this.projectChildren.set(projectPath, this.chooseChildren(projectPath, [references], { project: projectPath }));
    }
    this.parents = this.getParents();
    this.providers = this.snapshots.map((snapshot, index) =>
      [...getBindings(snapshot)].map(([name, reference]) => ({
        name,
        provider: this.getProvider(index, name, reference),
      }))
    );
  }

  /** The normalized `ParsedLock.object`, matching what `parsePnpmLock` produces for lockfileVersion 9.0 */
  public getObject(): ParsedLock["object"] {
    const object: { [key: string]: LockDependency } = {};
    for (const [key, { start, count }] of this.packageRanges) {
      // Like lockfileVersion 9.0, where later snapshots of the same version overwrite earlier ones
      const snapshot = this.snapshots[start + count - 1];
      const dependencies: Dependencies = {};
      for (const references of [snapshot.dependencies, snapshot.optionalDependencies, snapshot.peers]) {
        for (const [name, reference] of references) {
          dependencies[name] = reference.version;
        }
      }
      object[key] = {
        version: key.slice(getVersionSeparatorIndex(key) + 1),
        dependencies: Object.keys(dependencies).length ? dependencies : undefined,
      };
    }
    for (const [projectPath, projectDependencies] of this.projects) {
      const dependencies: Dependencies = {};
      for (const { alias, version, isOptional } of projectDependencies) {
        if (version !== undefined && !isOptional) {
          dependencies[alias] = version;
        }
      }
      object[projectPath] = { version: projectPath, dependencies };
    }
    return object;
  }

  public getDependencyGraph(): LockDependencyGraph {
    const keys = this.getKeys();
    const graph: LockDependencyGraph = { workspaces: {}, packages: {} };

    this.snapshots.forEach((snapshot, index) => {
      // Snapshots with the same key (which pnpm doesn't write) are merged
      const dependencies = new Set(graph.packages[keys[index]]);
      this.children[index].forEach((child) => dependencies.add(keys[child.snapshot]));
      this.missingChildren.get(index)?.forEach((key) => dependencies.add(key));
      // The package's own peers are installed next to it, like dependencies
      for (const { name, provider } of this.providers[index]) {
        if (snapshot.peers.has(name)) {
          "snapshot" in provider && dependencies.add(keys[provider.snapshot]);
          "missing" in provider && dependencies.add(provider.missing);
        }
      }
      graph.packages[keys[index]] = [...dependencies];
    });

    for (const [projectPath, projectDependencies] of this.projects) {
      const dependencies = new Set<string>();
      const links = new Set<string>();
      for (const { alias, specifier, version } of projectDependencies) {
        if (version === undefined) {
          // No lock file entry has this key, so the project's dependencies are reported as incomplete
          dependencies.add(`${alias}@${specifier}`);
        } else if (version.startsWith("link:")) {
          links.add(path.posix.join(projectPath, version.slice("link:".length)));
        }
      }
      this.projectChildren.get(projectPath)?.forEach((child) => dependencies.add(keys[child.snapshot]));
      this.missingChildren.get(projectPath)?.forEach((key) => dependencies.add(key));
      graph.workspaces[projectPath] = { dependencies: [...dependencies], links: [...links] };
    }

    return graph;
  }

  /** Each project's dependencies, with versions derived from specifiers where the lock file leaves them out */
  private readProjects(): void {
    const projects = this.lockFile.projects ?? {};
    const injectedPaths = getInjectedPaths(this.packageRanges.keys());
    const namedProjects = getNamedProjects(projects);

    for (const [projectPath, project] of Object.entries(projects)) {
      const dependencies: ProjectDependency[] = [];
      for (const group of ["dependencies", "devDependencies", "optionalDependencies"] as const) {
        for (const [alias, dependency] of Object.entries(project?.[group] ?? {})) {
          const specifier = typeof dependency === "string" ? dependency : dependency.specifier;
          const version =
            typeof dependency === "object" && dependency.version !== undefined
              ? dependency.version
              : this.getImpliedVersion({ projectPath, alias, specifier, injectedPaths, namedProjects });
          dependencies.push({
            alias,
            specifier,
            version,
            with: typeof dependency === "object" ? toBindings(dependency.with) : undefined,
            isOptional: group === "optionalDependencies",
            isDev: group === "devDependencies",
          });
        }
      }
      this.projects.set(projectPath, dependencies);
    }
  }

  /** The version a project dependency's specifier implies (pnpm's `implied_version`), if any */
  private getImpliedVersion(params: {
    projectPath: string;
    alias: string;
    specifier: string;
    injectedPaths: Map<string, string>;
    namedProjects: Map<string, string>;
  }): string | undefined {
    const { projectPath, alias, specifier, injectedPaths, namedProjects } = params;

    if (specifier.startsWith("workspace:")) {
      const target = specifier.slice("workspace:".length);
      const separatorIndex = getVersionSeparatorIndex(target);
      const name = separatorIndex === -1 ? undefined : target.slice(0, separatorIndex);
      const injectedPath = injectedPaths.get(name ?? alias);
      const linkedProject = namedProjects.get(name ?? alias);
      if (injectedPath !== undefined && linkedProject === undefined) {
        return name !== undefined && name !== alias ? `${name}@file:${injectedPath}` : `file:${injectedPath}`;
      }
      if (injectedPath === undefined && linkedProject !== undefined) {
        return `link:${getLinkPath(projectPath, linkedProject)}`;
      }
      return undefined;
    }

    if (specifier.startsWith("catalog:")) {
      const catalog = specifier.slice("catalog:".length) || "default";
      const entry = this.lockFile.settings?.catalogs?.[catalog]?.[alias];
      if (entry === undefined) {
        return undefined;
      }
      const catalogSpecifier = typeof entry === "string" ? entry : entry.specifier;
      const version = typeof entry === "string" ? getCatalogImpliedVersion(entry) : entry.version;
      if (version === undefined) {
        return undefined;
      }
      if (catalogSpecifier.startsWith("npm:")) {
        const aliasTarget = catalogSpecifier.slice("npm:".length);
        const separatorIndex = getVersionSeparatorIndex(aliasTarget);
        return `${separatorIndex === -1 ? aliasTarget : aliasTarget.slice(0, separatorIndex)}@${version}`;
      }
      return version;
    }

    return specifier.startsWith("npm:") ? specifier.slice("npm:".length) : specifier;
  }

  /** The snapshot each dependency reference selects, sorted by name */
  private chooseChildren(owner: number | string, referenceMaps: Map<string, Reference>[], referrer: Referrer): Child[] {
    const children: Child[] = [];
    for (const references of referenceMaps) {
      for (const [alias, reference] of references) {
        const key = resolveKey(alias, reference.version);
        if (key === undefined) {
          continue;
        }
        const snapshot = this.choose(key, reference.with, referrer);
        if (snapshot === undefined) {
          this.missingChildren.set(owner, [...(this.missingChildren.get(owner) ?? []), key]);
        } else {
          children.push({ alias, snapshot });
        }
      }
    }
    return children.sort((left, right) => compareNames(left.alias, right.alias));
  }

  /** The snapshot of package `key` that a reference from `referrer` selects, or `undefined` if the package is missing */
  private choose(key: string, bindings: Bindings | undefined, referrer: Referrer): number | undefined {
    const range = this.packageRanges.get(key);
    if (!range) {
      return undefined;
    }
    if (range.count === 1) {
      return range.start;
    }
    return (bindings && this.getSnapshotWithBindings(range, bindings)) ?? this.getSnapshotInScope(range, referrer);
  }

  /** The snapshot that binds every named peer, with the fewest bindings */
  private getSnapshotWithBindings(range: { start: number; count: number }, wanted: Bindings): number | undefined {
    let best: { snapshot: number; bindingCount: number } | undefined;
    for (let index = range.start; index < range.start + range.count; index++) {
      const bindings = getBindings(this.snapshots[index]);
      const matches = [...wanted].every(([name, wantedReference]) =>
        bindings.some(([boundName, bound]) => boundName === name && isNamedBinding(wantedReference, bound))
      );
      if (matches && (!best || bindings.length < best.bindingCount)) {
        best = { snapshot: index, bindingCount: bindings.length };
      }
    }
    return best?.snapshot;
  }

  /**
   * The snapshot none of whose bindings disagrees with the referrer's scope, agreeing on the most names, then binding
   * the fewest names the scope lacks. The first snapshot if every one disagrees.
   */
  private getSnapshotInScope(range: { start: number; count: number }, referrer: Referrer): number {
    let best: { snapshot: number; agreeing: number; absent: number } | undefined;
    for (let index = range.start; index < range.start + range.count; index++) {
      let agreeing = 0;
      let absent = 0;
      let disagrees = false;
      for (const [name, reference] of getBindings(this.snapshots[index])) {
        const binding = this.getBindingInScope(referrer, name, reference);
        if (binding === "disagrees") {
          disagrees = true;
          break;
        } else if (binding === "agrees") {
          agreeing++;
        } else {
          absent++;
        }
      }
      if (!disagrees && (!best || agreeing > best.agreeing || (agreeing === best.agreeing && absent < best.absent))) {
        best = { snapshot: index, agreeing, absent };
      }
    }
    return best?.snapshot ?? range.start;
  }

  private getBindingInScope(referrer: Referrer, name: string, reference: Reference): "agrees" | "disagrees" | "absent" {
    if ("snapshot" in referrer) {
      const scope = this.snapshots[referrer.snapshot];
      const scoped = getReferenceInScope(scope, name);
      if (scoped) {
        return isSameTarget(name, scoped.version, reference.version) ? "agrees" : "disagrees";
      }
      // A package is in the scope of its own dependencies, which can have it as a peer
      return scope.name === name && resolveKey(name, reference.version) === scope.key ? "agrees" : "absent";
    }

    const dependency = this.projects
      .get(referrer.project)
      ?.find((projectDependency) => projectDependency.alias === name);
    if (dependency?.version === undefined) {
      return "absent";
    }
    return isSameTarget(name, dependency.version, reference.version) ? "agrees" : "disagrees";
  }

  /** The first referrer of every snapshot, in a walk from the projects in order */
  private getParents(): (Referrer | undefined)[] {
    const parents: (Referrer | undefined)[] = new Array(this.snapshots.length).fill(undefined);
    const visited: boolean[] = new Array(this.snapshots.length).fill(false);
    const queue: number[] = [];
    const reach = (snapshot: number, referrer: Referrer) => {
      parents[snapshot] ??= referrer;
      queue.push(snapshot);
    };
    const drain = () => {
      for (let snapshot = queue.pop(); snapshot !== undefined; snapshot = queue.pop()) {
        if (visited[snapshot]) {
          continue;
        }
        visited[snapshot] = true;
        for (const child of this.children[snapshot]) {
          !visited[child.snapshot] && reach(child.snapshot, { snapshot });
        }
      }
    };

    for (const projectPath of [...this.projectChildren.keys()].sort(compareStrings)) {
      for (const child of this.projectChildren.get(projectPath) ?? []) {
        reach(child.snapshot, { project: projectPath });
      }
      drain();
    }

    // A snapshot that no project reaches starts a walk of its own, in key order
    const unreached = this.snapshots
      .map((snapshot, index) => ({ key: snapshot.key, index }))
      .filter(({ index }) => !parents[index])
      .sort((left, right) => compareStrings(left.key, right.key) || left.index - right.index);
    for (const { index } of unreached) {
      queue.push(index);
      drain();
    }

    return parents;
  }

  /** The provider that snapshot `index` binds its peer `name` to */
  private getProvider(index: number, name: string, reference: Reference): Provider {
    if (reference.version.startsWith("link:")) {
      return { link: reference.version.slice("link:".length) };
    }
    const key = resolveKey(name, reference.version) ?? reference.version;
    const range = this.packageRanges.get(key);
    if (!range) {
      return { missing: key };
    }
    if (range.count === 1) {
      return { snapshot: range.start };
    }
    const snapshot =
      (reference.with && this.getSnapshotWithBindings(range, reference.with)) ??
      this.getLinkedAbove(index, name, range) ??
      this.getSnapshotInScope(range, { snapshot: index });
    return { snapshot };
  }

  /** The snapshot in `range` linked as `name` in the scope snapshot `index` was reached in, or above it */
  private getLinkedAbove(index: number, name: string, range: { start: number; count: number }): number | undefined {
    const isCandidate = (snapshot: number) => snapshot >= range.start && snapshot < range.start + range.count;
    let referrer = this.parents[index];
    for (let steps = 0; referrer && steps <= this.snapshots.length; steps++) {
      let linked: number | undefined;
      if ("snapshot" in referrer) {
        linked = this.children[referrer.snapshot].find((child) => child.alias === name)?.snapshot;
        if (linked === undefined && this.snapshots[referrer.snapshot].name === name) {
          linked = referrer.snapshot;
        }
      } else {
        linked = this.projectChildren.get(referrer.project)?.find((child) => child.alias === name)?.snapshot;
      }
      if (linked !== undefined && isCandidate(linked)) {
        return linked;
      }
      referrer = "snapshot" in referrer ? this.parents[referrer.snapshot] : undefined;
    }
    return undefined;
  }

  /**
   * Each snapshot's key, rebuilt from its providers with the rules pnpm uses for the lockfileVersion 9.0 peer suffix:
   * `name@version` plus the patch group, then each provider's key in parentheses. A provider is written as
   * `name@version` under `dedupePeers` and inside a peer cycle.
   */
  private getKeys(): string[] {
    const settings = this.lockFile.settings ?? {};
    const maxLength = settings.peersSuffixMaxLength ?? defaultPeersSuffixMaxLength;
    const patchGroups = getPatchGroups(settings.patchedDependencies ?? {});
    const getBaseKey = (index: number) => {
      const { key, name } = this.snapshots[index];
      const version = this.lockFile.packages?.[key]?.version ?? key.slice(getVersionSeparatorIndex(key) + 1);
      const patchHash = getPatchHash(patchGroups, name, version);
      return patchHash === undefined ? key : `${key}(patch_hash=${patchHash})`;
    };

    const participates = (index: number) => this.providers[index].length > 0;
    const providerComponents = getStronglyConnectedComponents(this.snapshots.length, participates, (index) =>
      this.providers[index].flatMap(({ provider }) => ("snapshot" in provider ? [provider.snapshot] : []))
    );
    const cyclicPeerNames = this.getCyclicPeerNames();
    const isCollapsed = (index: number, provider: number, name: string) =>
      settings.dedupePeers === true ||
      (providerComponents[index] !== -1 && providerComponents[index] === providerComponents[provider]) ||
      cyclicPeerNames.has(name);

    const keys: (string | undefined)[] = new Array(this.snapshots.length).fill(undefined);
    const getKey = (index: number): string => {
      const existing = keys[index];
      if (existing !== undefined) {
        return existing;
      }
      const providers = this.providers[index];
      const segments = providers.map(({ name, provider }) => {
        if ("link" in provider) {
          return `${name}@${getLinkPeerVersion(provider.link)}`;
        }
        if ("missing" in provider) {
          return provider.missing;
        }
        // Providers in other peer cycles don't depend on this snapshot's key, so this recursion ends
        return isCollapsed(index, provider.snapshot, name)
          ? this.snapshots[provider.snapshot].key
          : getKey(provider.snapshot);
      });
      const key = getBaseKey(index) + (providers.length ? getPeersSuffix(segments, maxLength) : "");
      keys[index] = key;
      return key;
    };

    return this.snapshots.map((_snapshot, index) => getKey(index));
  }

  /** Peer names on a cycle of the graph from a package's name to the names of the peers it binds */
  private getCyclicPeerNames(): Set<string> {
    const names: string[] = [];
    const nameIndexes = new Map<string, number>();
    const edges: Set<number>[] = [];
    const getNameIndex = (name: string) => {
      let index = nameIndexes.get(name);
      if (index === undefined) {
        index = names.push(name) - 1;
        nameIndexes.set(name, index);
        edges.push(new Set());
      }
      return index;
    };
    this.snapshots.forEach((snapshot, index) => {
      if (this.providers[index].length) {
        const from = getNameIndex(snapshot.name);
        this.providers[index].forEach(({ name }) => edges[from].add(getNameIndex(name)));
      }
    });

    const components = getStronglyConnectedComponents(
      names.length,
      () => true,
      (index) => [...edges[index]]
    );
    const sizes = new Map<number, number>();
    components.forEach((component) => sizes.set(component, (sizes.get(component) ?? 0) + 1));
    return new Set(names.filter((_name, index) => (sizes.get(components[index]) ?? 0) > 1 || edges[index].has(index)));
  }
}

function createSnapshot(key: string, raw: PnpmV13Snapshot): Snapshot {
  const snapshot: Snapshot = {
    key,
    name: key.slice(0, Math.max(getVersionSeparatorIndex(key), 0)) || key,
    dependencies: toBindings(raw.dependencies) ?? new Map(),
    optionalDependencies: toBindings(raw.optionalDependencies) ?? new Map(),
    peers: new Map(),
    peersBelow: new Map(),
  };
  for (const [name, peer] of Object.entries(raw.peerDependencies ?? {})) {
    // A string is the declared range alone, with no binding
    const reference = typeof peer === "object" && peer ? toReference(peer) : undefined;
    if (reference && typeof peer === "object") {
      (peer.below ? snapshot.peersBelow : snapshot.peers).set(name, reference);
    }
  }
  return snapshot;
}

/** A snapshot from a package's `snapshots` list, with what all of the package's snapshots share added */
function mergeSnapshots(snapshot: Snapshot, shared: Snapshot): Snapshot {
  return {
    ...snapshot,
    dependencies: new Map([...snapshot.dependencies, ...shared.dependencies]),
    optionalDependencies: new Map([...snapshot.optionalDependencies, ...shared.optionalDependencies]),
    peers: new Map([...snapshot.peers, ...shared.peers]),
    peersBelow: new Map([...snapshot.peersBelow, ...shared.peersBelow]),
  };
}

/** Every peer binding of a snapshot: its own, then those from below */
function getBindings(snapshot: Snapshot): [name: string, reference: Reference][] {
  return [...snapshot.peers, ...snapshot.peersBelow];
}

/** The reference `name` has where the snapshot is linked: a dependency, a bound peer, or a peer bound below it */
function getReferenceInScope(snapshot: Snapshot, name: string): Reference | undefined {
  return (
    snapshot.dependencies.get(name) ??
    snapshot.optionalDependencies.get(name) ??
    snapshot.peers.get(name) ??
    snapshot.peersBelow.get(name)
  );
}

function toReference(raw: PnpmV13Reference | undefined): Reference | undefined {
  if (typeof raw === "string") {
    return { version: raw };
  }
  return raw?.version === undefined ? undefined : { version: raw.version, with: toBindings(raw.with) };
}

function toBindings(raw: { [name: string]: PnpmV13Reference } | undefined): Bindings | undefined {
  if (!raw) {
    return undefined;
  }
  const bindings: Bindings = new Map();
  for (const [name, value] of Object.entries(raw)) {
    const reference = toReference(value);
    reference && bindings.set(name, reference);
  }
  return bindings;
}

/** Whether `binding` has the version and any explicit peer bindings that `wanted` names */
function isNamedBinding(wanted: Reference, binding: Reference): boolean {
  if (wanted.version !== binding.version) {
    return false;
  }
  if (!wanted.with) {
    return true;
  }
  return binding.with ? areBindingsEqual(binding.with, wanted.with) : wanted.with.size === 0;
}

function areBindingsEqual(left: Bindings, right: Bindings): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const [name, leftReference] of left) {
    const rightReference = right.get(name);
    if (
      !rightReference ||
      leftReference.version !== rightReference.version ||
      !leftReference.with !== !rightReference.with ||
      (leftReference.with && rightReference.with && !areBindingsEqual(leftReference.with, rightReference.with))
    ) {
      return false;
    }
  }
  return true;
}

/** Whether two references point to the same link target or the same package */
function isSameTarget(name: string, left: string, right: string): boolean {
  const isLeftLink = left.startsWith("link:");
  if (isLeftLink !== right.startsWith("link:")) {
    return false;
  }
  return isLeftLink ? left === right : resolveKey(name, left) === resolveKey(name, right);
}

/**
 * The `packages` key that a reference names, or `undefined` for a link. A reference is an alias (already a key) when
 * a package name comes before the version: it starts with `@`, or has an `@` before any `(` or `:`.
 */
function resolveKey(alias: string, version: string): string | undefined {
  if (version.startsWith("link:")) {
    return undefined;
  }
  const atIndex = version.indexOf("@");
  const isAlias =
    version.startsWith("@") ||
    (atIndex !== -1 &&
      [version.indexOf("("), version.indexOf(":")].every((otherIndex) => otherIndex === -1 || atIndex < otherIndex));
  return isAlias ? version : `${alias}@${version}`;
}

/** Index of the `@` between the name and version of `name@version` (skipping a scope's leading `@`), or -1 */
function getVersionSeparatorIndex(value: string): number {
  return value.indexOf("@", value.startsWith("@") ? 1 : 0);
}

/** The version a catalog entry's specifier implies: the specifier, or the version of an `npm:name@version` alias */
function getCatalogImpliedVersion(specifier: string): string | undefined {
  if (!specifier.startsWith("npm:")) {
    return specifier;
  }
  const target = specifier.slice("npm:".length);
  const separatorIndex = getVersionSeparatorIndex(target);
  return separatorIndex === -1 ? undefined : target.slice(separatorIndex + 1);
}

/** The path of each injected workspace package (from its `name@file:<path>` key), by name, for unique names */
function getInjectedPaths(keys: Iterable<string>): Map<string, string> {
  const paths = new Map<string, string | undefined>();
  for (const key of keys) {
    const separatorIndex = getVersionSeparatorIndex(key);
    const version = key.slice(separatorIndex + 1);
    if (separatorIndex !== -1 && version.startsWith("file:")) {
      const name = key.slice(0, separatorIndex);
      paths.set(name, paths.has(name) ? undefined : version.slice("file:".length));
    }
  }
  return new Map([...paths].filter((entry): entry is [string, string] => entry[1] !== undefined));
}

/** Each project's path, by the `name` it records, for names and paths that are claimed once */
function getNamedProjects(projects: { [projectPath: string]: PnpmV13Project }): Map<string, string> {
  const claims = new Map<string, string | undefined>();
  for (const [projectPath, project] of Object.entries(projects)) {
    const name = project?.name;
    if (name !== undefined) {
      claims.set(name, claims.has(name) && claims.get(name) !== projectPath ? undefined : projectPath);
    }
  }
  const named = [...claims].filter((entry): entry is [string, string] => entry[1] !== undefined);
  const pathCounts = new Map<string, number>();
  named.forEach(([, projectPath]) => pathCounts.set(projectPath, (pathCounts.get(projectPath) ?? 0) + 1));
  return new Map(named.filter(([, projectPath]) => pathCounts.get(projectPath) === 1));
}

/** The `link:` path from project `from` to project `to` */
function getLinkPath(from: string, to: string): string {
  const getSegments = (projectPath: string) => projectPath.split("/").filter((segment) => segment && segment !== ".");
  const fromSegments = getSegments(from);
  const toSegments = getSegments(to);
  let common = 0;
  while (common < fromSegments.length && common < toSegments.length && fromSegments[common] === toSegments[common]) {
    common++;
  }
  const segments = [...fromSegments.slice(common).map(() => ".."), ...toSegments.slice(common)];
  return segments.length ? segments.join("/") : ".";
}

/** A link target as pnpm writes it as a peer's version in a peer suffix */
function getLinkPeerVersion(linkPath: string): string {
  let result = "";
  let lastWasPlus = true;
  for (const char of linkPath.replace(/^\.+/, "")) {
    // Characters that a directory name can't contain on every platform (including control characters) are replaced
    // with a single `+`
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || '"*+/:<>?\\|'.includes(char)) {
      if (!lastWasPlus) {
        result += "+";
        lastWasPlus = true;
      }
    } else {
      result += char;
      lastWasPlus = false;
    }
  }
  result = result.replace(/[+.]+$/, "");
  return result || (linkPath ? "+" : "");
}

/** The peer suffix for a snapshot's providers: `(a@1.0.0)(b@2.0.0)`, or a hash if it's too long */
function getPeersSuffix(segments: string[], maxLength: number): string {
  const sorted = [...segments].sort(compareStrings);
  const createShortHash = (text: string) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 32);
  if (sorted.some(hasFilePathWithParentheses)) {
    return `(${createShortHash(`\0${sorted.join("\0")}`)})`;
  }
  const body = sorted.join(")(");
  return Buffer.byteLength(body) > maxLength ? `(${createShortHash(body)})` : `(${body})`;
}

function hasFilePathWithParentheses(segment: string): boolean {
  const version = segment.slice(getVersionSeparatorIndex(segment) + 1);
  return version.startsWith("file:") && /[()]/.test(removeSuffix(version));
}

/** A key or version without its trailing peer and patch groups, which pnpm finds by balancing parentheses from the end */
function removeSuffix(value: string): string {
  if (!value.endsWith(")")) {
    return value;
  }
  let open = 1;
  for (let index = value.length - 2; index >= 0; index--) {
    const char = value[index];
    if (char === "(") {
      open--;
    } else if (char === ")") {
      open++;
    } else if (open === 0) {
      return value.slice(0, index + 1);
    }
  }
  return value;
}

/** `patchedDependencies` grouped by package name, as pnpm matches them */
function getPatchGroups(patchedDependencies: { [selector: string]: string }): Map<string, PatchGroup> {
  const groups = new Map<string, PatchGroup>();
  const getGroup = (name: string) => {
    let group = groups.get(name);
    if (!group) {
      group = { exact: new Map(), ranges: [] };
      groups.set(name, group);
    }
    return group;
  };
  for (const [selector, hash] of Object.entries(patchedDependencies)) {
    const separatorIndex = selector.indexOf("@", 1);
    const version = separatorIndex === -1 ? "" : selector.slice(separatorIndex + 1);
    if (!version) {
      getGroup(selector).all = hash;
    } else if (isSemverVersion(version)) {
      getGroup(selector.slice(0, separatorIndex)).exact.set(version, hash);
    } else if (version.trim() === "*") {
      getGroup(selector.slice(0, separatorIndex)).all = hash;
    } else {
      getGroup(selector.slice(0, separatorIndex)).ranges.push(hash);
    }
  }
  return groups;
}

/**
 * The hash of the patch that applies to a package version. pnpm applies the one range selector the version
 * satisfies; without a semver range implementation, every range selector's hash is included instead, so a change
 * to any of them changes the key.
 */
function getPatchHash(groups: Map<string, PatchGroup>, name: string, version: string): string | undefined {
  const group = groups.get(name);
  if (!group) {
    return undefined;
  }
  const exact = group.exact.get(version);
  if (exact !== undefined) {
    return exact;
  }
  if (group.ranges.length && isSemverVersion(version)) {
    return [...group.ranges, ...(group.all === undefined ? [] : [group.all])].sort().join(",");
  }
  return group.all;
}

function isSemverVersion(version: string): boolean {
  return /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(version.trim());
}

/** Order package names as pnpm does: unscoped names first, then by scope and name */
function compareNames(left: string, right: string): number {
  const getParts = (name: string): [string | undefined, string] => {
    const slashIndex = name.startsWith("@") ? name.indexOf("/") : -1;
    return slashIndex === -1 ? [undefined, name] : [name.slice(1, slashIndex), name.slice(slashIndex + 1)];
  };
  const [leftScope, leftName] = getParts(left);
  const [rightScope, rightName] = getParts(right);
  if (leftScope !== rightScope) {
    return leftScope === undefined ? -1 : rightScope === undefined ? 1 : compareStrings(leftScope, rightScope);
  }
  return compareStrings(leftName, rightName);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Strongly connected component index of each node (-1 for nodes that don't participate), with iterative Tarjan */
function getStronglyConnectedComponents(
  count: number,
  participates: (node: number) => boolean,
  getEdges: (node: number) => number[]
): number[] {
  const componentOf: number[] = new Array(count).fill(-1);
  const indexOf: number[] = new Array(count).fill(-1);
  const low: number[] = new Array(count).fill(0);
  const isOnStack: boolean[] = new Array(count).fill(false);
  const stack: number[] = [];
  let nextIndex = 0;
  let componentCount = 0;

  for (let root = 0; root < count; root++) {
    if (!participates(root) || indexOf[root] !== -1) {
      continue;
    }
    const frames: { node: number; edges: number[]; position: number }[] = [];
    const enter = (node: number) => {
      indexOf[node] = low[node] = nextIndex++;
      stack.push(node);
      isOnStack[node] = true;
      frames.push({ node, edges: getEdges(node).filter(participates), position: 0 });
    };
    enter(root);
    while (frames.length) {
      const frame = frames[frames.length - 1];
      if (frame.position < frame.edges.length) {
        const next = frame.edges[frame.position++];
        if (indexOf[next] === -1) {
          enter(next);
        } else if (isOnStack[next]) {
          low[frame.node] = Math.min(low[frame.node], indexOf[next]);
        }
        continue;
      }
      frames.pop();
      const parentFrame = frames[frames.length - 1];
      if (parentFrame) {
        low[parentFrame.node] = Math.min(low[parentFrame.node], low[frame.node]);
      }
      if (low[frame.node] === indexOf[frame.node]) {
        for (let member = stack.pop(); member !== undefined; member = member === frame.node ? undefined : stack.pop()) {
          isOnStack[member] = false;
          componentOf[member] = componentCount;
        }
        componentCount++;
      }
    }
  }

  return componentOf;
}
