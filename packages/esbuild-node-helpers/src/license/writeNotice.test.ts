import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { Dependency } from './types.ts';
import path from 'path';

const writeFileSyncMock = jest.fn();
jest.unstable_mockModule('fs', () => ({
  default: { mkdirSync: jest.fn(), writeFileSync: writeFileSyncMock },
}));

const { writeNotice } = await import('./writeNotice.ts');

describe('writeNotice', () => {
  const outDir = path.resolve('/fake/output');

  function dep(overrides: Partial<Dependency> & Pick<Dependency, 'name' | 'version' | 'license'>): Dependency {
    return {
      author: undefined,
      maintainers: undefined,
      contributors: undefined,
      url: undefined,
      licenseText: undefined,
      noticeText: undefined,
      ...overrides,
    };
  }

  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('does nothing when there are no dependencies', () => {
    writeNotice([], outDir);
    expect(writeFileSyncMock).not.toHaveBeenCalled();
  });

  it('writes a minimal notice for a single dependency', () => {
    writeNotice([dep({ name: 'my-lib', version: '1.0.0', license: 'MIT' })], outDir);
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      my-lib 1.0.0 - MIT"
    `);
  });

  it('does not include SEE LICENSE "license" short text', () => {
    writeNotice(
      [
        dep({
          name: 'my-lib',
          version: '1.0.0',
          license: 'SEE LICENSE IN LICENSE.txt',
          licenseText: 'full license text',
        }),
      ],
      outDir,
    );
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      my-lib 1.0.0

      full license text"
    `);
  });

  it('includes url when present', () => {
    writeNotice(
      [dep({ name: 'my-lib', version: '1.0.0', license: 'MIT', url: 'https://github.com/example/my-lib' })],
      outDir,
    );
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      my-lib 1.0.0 - MIT
      https://github.com/example/my-lib"
    `);
  });

  it('includes all optional fields', () => {
    writeNotice(
      [
        dep({
          name: 'my-lib',
          version: '1.0.0',
          license: 'MIT',
          url: 'https://example.com',
          author: 'Jane Doe',
          maintainers: 'Maintainer One\nMaintainer Two',
          contributors: 'Contributor One',
          licenseText: 'MIT License\nCopyright (c) ...',
          noticeText: 'Additional notice',
        }),
      ],
      outDir,
    );
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      my-lib 1.0.0 - MIT
      https://example.com

      Author: Jane Doe

      Maintainers:
      Maintainer One
      Maintainer Two

      Contributors:
      Contributor One

      MIT License
      Copyright (c) ...

      NOTICES:

      Additional notice"
    `);
  });

  it('falls back to "unknown license" when license is null', () => {
    writeNotice([dep({ name: 'my-lib', version: '1.0.0', license: null })], outDir);
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      my-lib 1.0.0 - unknown license"
    `);
  });

  it('writes multiple dependencies separated by a divider', () => {
    writeNotice(
      [
        dep({ name: 'alpha', version: '1.0.0', license: 'MIT' }),
        dep({ name: 'beta', version: '2.0.0', license: 'Apache-2.0' }),
      ],
      outDir,
    );
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    expect(writeFileSyncMock.mock.calls[0][1]).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      alpha 1.0.0 - MIT

      ----

      beta 2.0.0 - Apache-2.0"
    `);
  });

  it('respects excludeFromNotice', () => {
    writeNotice(
      [
        dep({ name: 'alpha', version: '1.0.0', license: 'MIT' }),
        dep({ name: 'beta', version: '2.0.0', license: 'Apache-2.0' }),
      ],
      outDir,
      (d) => d.name === 'beta',
    );
    expect(writeFileSyncMock).toHaveBeenCalledTimes(1);
    const contents = writeFileSyncMock.mock.calls[0][1];
    expect(contents).toContain('alpha');
    expect(contents).not.toContain('beta');
  });
});
