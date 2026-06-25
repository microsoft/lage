import { describe, it, expect, beforeAll, jest, afterEach } from '@jest/globals';
import path from 'path';

jest.unstable_mockModule('@ms-cloudpack/environment', () => ({
  // ensure consistent formatting
  environmentInfo: { isJest: true, isCI: false },
}));

let fileMocks: Record<string, string> = {};
const readFileSync = jest.fn((filePath: string) => {
  if (fileMocks[filePath]) {
    return fileMocks[filePath];
  }
  throw new Error(`File not found: ${filePath}`);
});
jest.unstable_mockModule('fs', () => ({ default: { readFileSync } }));

const { checkForDuplicateDeps } = await import('./checkForDuplicateDeps.ts');

const repoRoot = path.resolve('/fake');
const packageRoot = path.join(repoRoot, 'project');

/** Add a file mock for a pnpm store package's package.json and return the relative store path */
function mockStorePkg(folderName: string, name: string, version: string) {
  const packageJsonPath = path.resolve(repoRoot, 'node_modules/.store', folderName, 'package/package.json');
  fileMocks[packageJsonPath] = JSON.stringify({ name, version });
  return `../node_modules/.store/${folderName}/package`;
}

/** Add a file mock for a regular node_modules package.json and return the relative path */
function mockRegularPkg(name: string, version: string) {
  fileMocks[path.resolve(repoRoot, 'node_modules', name, 'package.json')] = JSON.stringify({ name, version });
  return `../node_modules/${name}/package`;
}

describe('checkForDuplicateDeps', () => {
  const emptyResult = { errorDupeDeps: [], warnDupeDeps: [], sameVersionDupes: [] };

  const mockLog = jest.fn((_method: 'log' | 'warn' | 'error', ..._args: unknown[]) => {});

  function getAllLogs() {
    return (
      mockLog.mock.calls
        // join lines in a way that avoids trailing whitespace
        .map(([method, ...args]) => `[${method}]${(args[0] as string)[0] === '\n' ? '' : ' '}${args.join(' ')}`)
        .join('\n')
    );
  }

  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation((...args) => mockLog('log', ...args));
    jest.spyOn(console, 'warn').mockImplementation((...args) => mockLog('warn', ...args));
    jest.spyOn(console, 'error').mockImplementation((...args) => mockLog('error', ...args));
  });

  afterEach(() => {
    jest.clearAllMocks();
    fileMocks = {};
  });

  it('returns empty results for non-dependency paths', () => {
    const result = checkForDuplicateDeps(packageRoot, ['../foo/src/index.js', 'src/components/App.tsx'], undefined);
    expect(result).toEqual(emptyResult);
  });

  it('handles regular node_modules paths', () => {
    const reactPath = mockRegularPkg('react', '18.0.0');
    const azurePath = mockRegularPkg('@azure/core-client', '1.0.0');
    const result = checkForDuplicateDeps(
      packageRoot,
      [`${reactPath}/index.js`, `${reactPath}/jsx-runtime.js`, `${azurePath}/dist/index.js`],
      undefined,
    );
    expect(result).toEqual(emptyResult);
    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log] Included external dependencies:
        - ../node_modules/@azure/core-client
        - ../node_modules/react
      "
    `);
  });

  it('returns empty results for unique deps and logs included deps', () => {
    const reactPath = mockStorePkg('react-npm-18.0.0-abc', 'react', '18.0.0');
    const picomatchPath = mockStorePkg('picomatch-npm-2.3.2-4d85543a37', 'picomatch', '2.3.2');
    const result = checkForDuplicateDeps(packageRoot, [reactPath, picomatchPath], undefined);
    expect(result).toEqual(emptyResult);
    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log] Included external dependencies:
        - ../node_modules/.store/picomatch-npm-2.3.2-4d85543a37/package
        - ../node_modules/.store/react-npm-18.0.0-abc/package
      "
    `);
  });

  it('deduplicates multiple files from the same dep package', () => {
    const reactPath = mockStorePkg('react-npm-18.0.0-abc', 'react', '18.0.0');
    const result = checkForDuplicateDeps(
      packageRoot,
      [`${reactPath}/index.js`, `${reactPath}/jsx-runtime.js`],
      [/nope/],
    );
    expect(result).toEqual(emptyResult);
    // Only one unique dep path, so package.json should only be read once
    expect(readFileSync).toHaveBeenCalledTimes(1);
  });

  it('warns about multiple versions of the same dep', () => {
    const picomatchV232 = mockStorePkg('picomatch-npm-2.3.2-4d85543a37', 'picomatch', '2.3.2');
    const picomatchV404 = mockStorePkg('picomatch-npm-4.0.4-e82d450244', 'picomatch', '4.0.4');
    const result = checkForDuplicateDeps(packageRoot, [picomatchV232, picomatchV404], [/nope/]);
    expect(result).toMatchObject({
      ...emptyResult,
      warnDupeDeps: [['picomatch', [[`2.3.2 ${picomatchV232}`, `4.0.4 ${picomatchV404}`]]]],
    });
    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log] Included external dependencies:
        - ../node_modules/.store/picomatch-npm-2.3.2-4d85543a37/package
        - ../node_modules/.store/picomatch-npm-4.0.4-e82d450244/package

      [warn] Warning: Found multiple versions of the following dependencies in the bundle (this is not ideal but may be unavoidable if deps in the tree use incompatible semver specs):
      [warn]   - picomatch
            - 2.3.2 ../node_modules/.store/picomatch-npm-2.3.2-4d85543a37/package
            - 4.0.4 ../node_modules/.store/picomatch-npm-4.0.4-e82d450244/package
      "
    `);
  });

  it('returns errorDupeDeps for packages matching errorDupePackages regex', () => {
    const picomatchV232 = mockStorePkg('picomatch-npm-2.3.2-4d85543a37', 'picomatch', '2.3.2');
    const picomatchV404 = mockStorePkg('picomatch-npm-4.0.4-e82d450244', 'picomatch', '4.0.4');
    const result = checkForDuplicateDeps(packageRoot, [picomatchV232, picomatchV404], [/^picomatch$/]);
    expect(result).toEqual({
      ...emptyResult,
      errorDupeDeps: [['picomatch', [[`2.3.2 ${picomatchV232}`, `4.0.4 ${picomatchV404}`]]]],
    });
    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log] Included external dependencies:
        - ../node_modules/.store/picomatch-npm-2.3.2-4d85543a37/package
        - ../node_modules/.store/picomatch-npm-4.0.4-e82d450244/package

      [error] ERROR: Found multiple versions of the following critical dependencies:
      [error]   - picomatch
            - 2.3.2 ../node_modules/.store/picomatch-npm-2.3.2-4d85543a37/package
            - 4.0.4 ../node_modules/.store/picomatch-npm-4.0.4-e82d450244/package
      [error]
      Please attempt to remove these dupes using "yarn set resolution", strategic dep upgrades, or possibly package.json resolutions.
      "
    `);
  });

  it('errors on same version dep with multiple physical copies', () => {
    const msVirtualAbc = mockStorePkg('ms-virtual-abc', 'ms', '2.1.3');
    const msVirtualXyz = mockStorePkg('ms-virtual-xyz', 'ms', '2.1.3');
    const result = checkForDuplicateDeps(packageRoot, [msVirtualAbc, msVirtualXyz], undefined);
    expect(result.sameVersionDupes).toEqual([['ms', [['2.1.3', [msVirtualAbc, msVirtualXyz]]]]]);
    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log] Included external dependencies:
        - ../node_modules/.store/ms-virtual-abc/package
        - ../node_modules/.store/ms-virtual-xyz/package

      [warn] Warning: Found multiple versions of the following dependencies in the bundle (this is not ideal but may be unavoidable if deps in the tree use incompatible semver specs):
      [warn]   - ms
            - 2.1.3 ../node_modules/.store/ms-virtual-abc/package
            - 2.1.3 ../node_modules/.store/ms-virtual-xyz/package

      [error] ERROR: Found multiple copies of the same dependency version:
      [error]   - ms
            - 2.1.3
              - ../node_modules/.store/ms-virtual-abc/package
              - ../node_modules/.store/ms-virtual-xyz/package
      [error]
      This may be caused by the yarn pnpm linker making multiple "virtual" folders for the same package version when different permutations of peer deps and/or resolutions are present.

      Possible fix: look in yarn.lock to see if the duplicated package has any peer deps, and use yarnrc.yml packageExtensions to add the peer as a dependency.
      "
    `);
  });
});
