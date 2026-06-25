import type { PackageJson } from '../types.ts';
import { BundleError } from './BundleError.ts';
import { noticeFilename } from '../license/writeNotice.ts';

export interface VerifyPackageJsonOptions {
  /**
   * Mapping from path under `outDir` to original file path. Original paths are usually relative to
   * the package root (with forward slashes) but could also be files in other packages.
   */
  entryPoints: Record<string, string>;

  /** Relative directory for output files with forward slashes */
  outDir: string;

  /** Relative directory to write the NOTICE.txt file (default package root) */
  noticeDir?: string;

  /**
   * If set, verify that the output file is correctly referenced in package.json `exports`.
   * Top-level keys match `entry`. Next level keys match package.json `exports` keys.
   * Value is the condition for that export key (use `'default'` to allow paths with no condition).
   */
  verifyExportPaths?: { [entryKey: string]: { key: string; condition: string } };

  /**
   * Verify contents of package.json `files` field
   * @default true
   */
  verifyFiles?: boolean;

  /**
   * If true, verify `lib/** /*.d.ts` (without the space) is included in package.json `files`.
   * If a string, verify it's included in `files`.
   */
  verifyTypesInFiles?: true | string;
}

export function verifyPackageJson(options: VerifyPackageJsonOptions, packageJson: PackageJson): void {
  const { entryPoints, outDir, verifyExportPaths, verifyTypesInFiles, verifyFiles = true, noticeDir = '' } = options;

  if (verifyFiles && !packageJson.files) {
    throw new BundleError('package.json is missing "files" field');
  }

  if (verifyTypesInFiles) {
    const typesGlob = typeof verifyTypesInFiles === 'string' ? verifyTypesInFiles : 'lib/**/*.d.ts';
    if (!packageJson.files?.includes(typesGlob)) {
      throw new BundleError(`package.json "files" must include "${typesGlob}"`);
    }
  }

  const noticePath = `${noticeDir ? `${noticeDir}/` : ''}${noticeFilename}`;
  if (verifyFiles && !packageJson.files?.includes(noticePath)) {
    throw new BundleError(`package.json "files" must include "${noticePath}"`);
  }

  if (
    verifyFiles &&
    !packageJson.files?.includes(outDir) &&
    !packageJson.files?.some((f) => f.startsWith(`${outDir}/`))
  ) {
    throw new BundleError(`package.json "files" must include "${outDir}"`);
  }

  if (verifyExportPaths) {
    // Verify the package.json exports map and published files are set up properly
    const exports = packageJson.exports as string | Record<string, string | Record<string, string>> | undefined;
    if (!exports || typeof exports === 'string') {
      throw new BundleError(
        `package.json "exports" must be an object when verifyExportPaths option is enabled (current: ${exports && JSON.stringify(exports)})`,
      );
    }

    const entryKeys = new Set(Object.keys(entryPoints));

    for (const [entryKey, { key, condition }] of Object.entries(verifyExportPaths)) {
      if (!entryKeys.delete(entryKey)) {
        throw new BundleError(`verifyExportPaths includes a key "${entryKey}" that is missing from entryPoints`);
      }

      const outFile = `${outDir}/${entryKey}.js`;
      const exportsValue = exports[key];

      const exportsFile =
        typeof exportsValue === 'string'
          ? condition === 'default'
            ? exportsValue
            : undefined
          : exportsValue?.[condition];
      if (exportsFile !== `./${outFile}`) {
        throw new BundleError(
          `package.json exports["${key}"] must include { "${condition}": "./${outFile}" } (current: ${exportsValue && JSON.stringify(exportsValue)})`,
        );
      }
    }

    if (entryKeys.size) {
      throw new BundleError(
        `verifyExportPaths did not reference the following entry points: ${[...entryKeys].join(', ')}`,
      );
    }
  }
}
