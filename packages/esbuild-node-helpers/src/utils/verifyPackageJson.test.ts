import { describe, expect, it } from '@jest/globals';
import { verifyPackageJson, type VerifyPackageJsonOptions } from './verifyPackageJson.ts';

describe('verifyPackageJson', () => {
  function verifyPackageJsonWrapper(
    params: Partial<VerifyPackageJsonOptions> & { exports?: unknown; files?: string[] | false },
  ) {
    const { exports, files, ...opts } = params;
    return verifyPackageJson(
      {
        entryPoints: { index: 'src/index.ts' },
        outDir: 'dist',
        ...opts,
      },
      {
        name: 'test',
        version: '1.0.0',
        exports,
        files: files === false ? undefined : files || ['NOTICE.txt', 'dist'],
      },
    );
  }

  it('throws if files is missing', () => {
    expect(() => verifyPackageJsonWrapper({ files: false })).toThrowErrorMatchingInlineSnapshot(
      `"package.json is missing "files" field"`,
    );
  });

  it('throws if files is missing NOTICE.txt', () => {
    expect(() => verifyPackageJsonWrapper({ files: ['dist'] })).toThrowErrorMatchingInlineSnapshot(
      `"package.json "files" must include "NOTICE.txt""`,
    );
  });

  it('throws if files is missing outDir', () => {
    expect(() => verifyPackageJsonWrapper({ files: ['NOTICE.txt', 'other'] })).toThrowErrorMatchingInlineSnapshot(
      `"package.json "files" must include "dist""`,
    );
  });

  it('succeeds if files includes outDir', () => {
    verifyPackageJsonWrapper({});
  });

  it('succeeds if files includes outDir as a prefix', () => {
    verifyPackageJsonWrapper({ files: ['NOTICE.txt', 'dist/**'] });
  });

  it('succeeds if verifyTypesInFiles is true and output glob is included in files', () => {
    verifyPackageJsonWrapper({
      verifyTypesInFiles: true,
      files: ['NOTICE.txt', 'dist', 'lib/**/*.d.ts'],
    });
  });

  it('succeeds if verifyTypesInFiles is a string and that string is included in files', () => {
    verifyPackageJsonWrapper({
      verifyTypesInFiles: 'types/**/*.d.ts',
      files: ['NOTICE.txt', 'dist', 'types/**/*.d.ts'],
    });
  });

  it('fails if verifyTypesInFiles is true but output glob is missing', () => {
    expect(() => verifyPackageJsonWrapper({ verifyTypesInFiles: true })).toThrowErrorMatchingInlineSnapshot(
      `"package.json "files" must include "lib/**/*.d.ts""`,
    );
  });

  it('fails if verifyTypesInFiles is a string but that string is missing from files', () => {
    expect(() =>
      verifyPackageJsonWrapper({ verifyTypesInFiles: 'types/**/*.d.ts' }),
    ).toThrowErrorMatchingInlineSnapshot(`"package.json "files" must include "types/**/*.d.ts""`);
  });

  describe('verifyFiles', () => {
    it('skips NOTICE.txt and outDir checks when verifyFiles is false', () => {
      verifyPackageJsonWrapper({ verifyFiles: false, files: ['other'] });
    });

    it('succeeds when files is missing entirely and verifyFiles is false', () => {
      verifyPackageJsonWrapper({ verifyFiles: false, files: false });
    });

    it('still checks verifyTypesInFiles when verifyFiles is false', () => {
      expect(() =>
        verifyPackageJsonWrapper({ verifyFiles: false, verifyTypesInFiles: true, files: ['other'] }),
      ).toThrowErrorMatchingInlineSnapshot(`"package.json "files" must include "lib/**/*.d.ts""`);
    });
  });

  describe('noticeDir', () => {
    it('succeeds when files includes the noticeDir-prefixed NOTICE.txt', () => {
      verifyPackageJsonWrapper({ noticeDir: 'notices', files: ['notices/NOTICE.txt', 'dist'] });
    });

    it('throws if files is missing the noticeDir-prefixed NOTICE.txt', () => {
      expect(() =>
        verifyPackageJsonWrapper({ noticeDir: 'notices', files: ['NOTICE.txt', 'dist'] }),
      ).toThrowErrorMatchingInlineSnapshot(`"package.json "files" must include "notices/NOTICE.txt""`);
    });
  });

  describe('verifyExportPaths', () => {
    it('succeeds for a single entry with a condition-mapped export', () => {
      verifyPackageJsonWrapper({
        verifyExportPaths: { index: { key: '.', condition: 'import' } },
        exports: { '.': { import: './dist/index.js' } },
      });
    });

    it('succeeds for a default condition with a string export value', () => {
      verifyPackageJsonWrapper({
        verifyExportPaths: { index: { key: '.', condition: 'default' } },
        exports: { '.': './dist/index.js' },
      });
    });

    it('succeeds for multiple entries', () => {
      verifyPackageJsonWrapper({
        verifyExportPaths: {
          index: { key: '.', condition: 'import' },
          helper: { key: './helper', condition: 'foo' },
        },
        entryPoints: { index: 'src/index.ts', helper: 'src/helper.ts' },
        exports: { '.': { import: './dist/index.js' }, './helper': { foo: './dist/helper.js' } },
      });
    });

    it('throws when exports is absent', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"package.json "exports" must be an object when verifyExportPaths option is enabled (current: undefined)"`,
      );
    });

    it('throws when exports is a string', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
          exports: './dist/index.js',
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"package.json "exports" must be an object when verifyExportPaths option is enabled (current: "./dist/index.js")"`,
      );
    });

    it('throws when verifyExportPaths references a key not in entryPoints', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { nonexistent: { key: '.', condition: 'import' } },
          exports: { '.': { import: './dist/nonexistent.js' } },
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"verifyExportPaths includes a key "nonexistent" that is missing from entryPoints"`,
      );
    });

    it('throws when the export condition value does not match the expected output path', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
          exports: { '.': { import: './dist/wrong.js' } },
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"package.json exports["."] must include { "import": "./dist/index.js" } (current: {"import":"./dist/wrong.js"})"`,
      );
    });

    it('throws when the condition key is absent from the exports object', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
          exports: { '.': { require: './dist/index.cjs' } },
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"package.json exports["."] must include { "import": "./dist/index.js" } (current: {"require":"./dist/index.cjs"})"`,
      );
    });

    it('throws when a non-default condition is used against a string export value', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
          exports: { '.': './dist/index.js' }, // string, not an object with 'import'
        }),
      ).toThrowErrorMatchingInlineSnapshot(
        `"package.json exports["."] must include { "import": "./dist/index.js" } (current: "./dist/index.js")"`,
      );
    });

    it('throws when not all entryPoints are covered by verifyExportPaths', () => {
      expect(() =>
        verifyPackageJsonWrapper({
          verifyExportPaths: { index: { key: '.', condition: 'import' } },
          entryPoints: { index: 'src/index.ts', helper: 'src/helper.ts' }, // 'helper' not in verifyExportPaths
          exports: { '.': { import: './dist/index.js' } },
        }),
      ).toThrowErrorMatchingInlineSnapshot(`"verifyExportPaths did not reference the following entry points: helper"`);
    });
  });
});
