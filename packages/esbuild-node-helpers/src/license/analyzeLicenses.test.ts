import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createTestFileStructure, removeTempDir } from '@ms-cloudpack/test-utilities';
import path from 'path';

jest.unstable_mockModule('@ms-cloudpack/environment', () => ({
  // ensure consistent formatting
  environmentInfo: { isJest: true, isCI: false },
}));

const { analyzeLicenses } = await import('./analyzeLicenses.ts');

describe('analyzeLicenses', () => {
  let cwd = '';

  afterEach(async () => {
    jest.clearAllMocks();
    cwd && (await removeTempDir(cwd));
    cwd = '';
  });

  function depPath(pkg: string) {
    return path.join(packageRoot, 'node_modules', pkg);
  }
  const packageRoot = path.resolve('/fake');

  function getErrors(result: ReturnType<typeof analyzeLicenses>) {
    expect(result).toHaveProperty('error');
    // This doesn't need to be cleaned for snapshots because the slashes are already normalized
    return (result as { error: string }).error;
  }

  it('returns empty dependencies when no packages are included', () => {
    expect(analyzeLicenses({}, { packageRoot })).toEqual({ dependencies: [] });
  });

  it('returns error for missing license', () => {
    const result = analyzeLicenses({ [depPath('my-lib')]: { name: 'my-lib', version: '1.0.0' } }, { packageRoot });
    expect(getErrors(result)).toMatchInlineSnapshot(`
      "ERROR: Found dependencies with license issues:
        - my-lib@1.0.0 (node_modules/my-lib)
          - Missing "license""
    `);
  });

  it('returns error for invalid license format', () => {
    const result = analyzeLicenses(
      { [depPath('my-lib')]: { name: 'my-lib', version: '1.0.0', license: 'NOPE' } },
      { packageRoot },
    );
    expect(getErrors(result)).toMatchInlineSnapshot(`
      "ERROR: Found dependencies with license issues:
        - my-lib@1.0.0 (node_modules/my-lib)
          - Invalid "license" value "NOPE"
          - license should be a valid SPDX license expression (without "LicenseRef"), "UNLICENSED", or "SEE LICENSE IN <filename>""
    `);
  });

  it('returns error for unacceptable license', () => {
    const result = analyzeLicenses(
      { [depPath('my-lib')]: { name: 'my-lib', version: '1.0.0', license: 'MIT' } },
      { packageRoot, unacceptableLicenseTest: (l) => l === 'MIT' },
    );
    expect(getErrors(result)).toMatchInlineSnapshot(`
      "ERROR: Found dependencies with license issues:
        - my-lib@1.0.0 (node_modules/my-lib)
          - License "MIT" is not allowed (if incorrect, update the unacceptableLicenseTest setting)"
    `);
  });

  it('returns error for "SEE LICENSE IN" when the referenced file does not exist', () => {
    const result = analyzeLicenses(
      { [depPath('my-lib')]: { name: 'my-lib', version: '1.0.0', license: 'SEE LICENSE IN custom-license.txt' } },
      { packageRoot },
    );
    expect(getErrors(result)).toMatchInlineSnapshot(`
      "ERROR: Found dependencies with license issues:
        - my-lib@1.0.0 (node_modules/my-lib)
          - License file "custom-license.txt" (specified by "SEE LICENSE IN") not found"
    `);
  });

  it('returns errors for multiple packages sorted alphabetically', () => {
    const result = analyzeLicenses(
      {
        [depPath('beta-lib')]: { name: 'beta-lib', version: '2.0.0' },
        [depPath('alpha-lib')]: { name: 'alpha-lib', version: '1.0.0' },
      },
      { packageRoot },
    );

    expect(getErrors(result)).toMatchInlineSnapshot(`
      "ERROR: Found dependencies with license issues:
        - alpha-lib@1.0.0 (node_modules/alpha-lib)
          - Missing "license"
        - beta-lib@2.0.0 (node_modules/beta-lib)
          - Missing "license""
    `);
  });

  it('reads license text from a LICENSE file', async () => {
    cwd = await createTestFileStructure({
      // this is not actually read
      'node_modules/my-lib/package.json': {},
      'node_modules/my-lib/LICENSE': 'MIT License text',
    });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      { [depRoot]: { name: 'my-lib', version: '1.0.0', license: 'MIT' } },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [{ name: 'my-lib', version: '1.0.0', license: 'MIT', licenseText: 'MIT License text' }],
    });
  });

  it('has no licenseText when no LICENSE file is present', async () => {
    cwd = await createTestFileStructure({
      'node_modules/my-lib/package.json': {},
    });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      { [depRoot]: { name: 'my-lib', version: '1.0.0', license: 'MIT' } },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [expect.objectContaining({ licenseText: undefined })],
    });
  });

  it('reads "SEE LICENSE IN" file contents', async () => {
    cwd = await createTestFileStructure({
      'node_modules/my-lib/package.json': {},
      'node_modules/my-lib/license.txt': 'Custom license text',
    });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      { [depRoot]: { name: 'my-lib', version: '1.0.0', license: 'SEE LICENSE IN license.txt' } },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [
        expect.objectContaining({ license: 'SEE LICENSE IN license.txt', licenseText: 'Custom license text' }),
      ],
    });
  });

  it('populates url from homepage (preferred over repository)', async () => {
    cwd = await createTestFileStructure({ 'node_modules/my-lib/package.json': {} });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      {
        [depRoot]: {
          name: 'my-lib',
          version: '1.0.0',
          license: 'MIT',
          homepage: 'https://homepage.example.com',
          repository: 'https://repository.example.com',
        },
      },
      { packageRoot: cwd },
    );
    expect(result).toEqual({ dependencies: [expect.objectContaining({ url: 'https://homepage.example.com' })] });
  });

  it('populates url from repository when homepage is not available', async () => {
    cwd = await createTestFileStructure({ 'node_modules/my-lib/package.json': {} });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      {
        [depRoot]: {
          name: 'my-lib',
          version: '1.0.0',
          license: 'MIT',
          repository: { type: 'git', url: 'git+https://github.com/example/my-lib.git' },
        },
      },
      { packageRoot: cwd },
    );
    expect(result).toEqual({ dependencies: [expect.objectContaining({ url: 'https://github.com/example/my-lib' })] });
  });

  it('populates author and contributors from package.json', async () => {
    cwd = await createTestFileStructure({
      'node_modules/my-lib/package.json': {},
    });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      {
        [depRoot]: {
          name: 'my-lib',
          version: '1.0.0',
          license: 'MIT',
          author: { name: 'Jane Doe', email: 'jane@example.com' },
          contributors: [
            { name: 'John Smith', email: 'john@example.com' },
            { name: 'Alice Johnson', email: 'alice@example.com' },
          ],
        },
      },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [
        expect.objectContaining({
          author: 'Jane Doe <jane@example.com>',
          contributors: 'John Smith <john@example.com>\nAlice Johnson <alice@example.com>',
        }),
      ],
    });
  });

  it('populates author and contributors from files', async () => {
    cwd = await createTestFileStructure({
      'node_modules/my-lib/package.json': {},
      'node_modules/my-lib/AUTHORS': 'File Author',
      'node_modules/my-lib/CONTRIBUTORS': 'File Contributor',
    });
    const depRoot = path.join(cwd, 'node_modules/my-lib');
    const result = analyzeLicenses(
      { [depRoot]: { name: 'my-lib', version: '1.0.0', license: 'MIT' } },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [expect.objectContaining({ author: 'File Author', contributors: 'File Contributor' })],
    });
  });

  it('sorts multiple successful dependencies by name and version', async () => {
    cwd = await createTestFileStructure({
      'node_modules/alpha-lib-v2/package.json': { name: 'alpha-lib', version: '2.0.0', license: 'MIT' },
      'node_modules/beta-lib/package.json': { name: 'beta-lib', version: '1.0.0', license: 'MIT' },
      'node_modules/alpha-lib-v1/package.json': { name: 'alpha-lib', version: '1.0.0', license: 'MIT' },
    });
    const result = analyzeLicenses(
      {
        [path.join(cwd, 'node_modules/alpha-lib-v2')]: { name: 'alpha-lib', version: '2.0.0', license: 'MIT' },
        [path.join(cwd, 'node_modules/beta-lib')]: { name: 'beta-lib', version: '1.0.0', license: 'MIT' },
        [path.join(cwd, 'node_modules/alpha-lib-v1')]: { name: 'alpha-lib', version: '1.0.0', license: 'MIT' },
      },
      { packageRoot: cwd },
    );
    expect(result).toEqual({
      dependencies: [
        expect.objectContaining({ name: 'alpha-lib', version: '1.0.0' }),
        expect.objectContaining({ name: 'alpha-lib', version: '2.0.0' }),
        expect.objectContaining({ name: 'beta-lib', version: '1.0.0' }),
      ],
    });
  });
});
