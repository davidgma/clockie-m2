/**
 * Clockie m2 — Shared Version Constants, Deployment Metadata & MV3 4-Part Mapper
 *
 * Purpose:
 * - Exposes the single source of truth for APP_VERSION (imported from /version.json),
 *   deployment script metadata (DEPLOY_SCRIPT_VERSION, TARGET_DIRECTORY, ZIP_BASE_NAME),
 *   pure filename builders, and Chrome MV3 4-part numeric version mapping.
 */

import versionConfig from '../../version.json';
import {ValidationError} from './errors';

export const APP_VERSION: string = versionConfig.version;
export const TARGET_DIRECTORY = 'clockie-m2';
export const ZIP_BASE_NAME = 'clockie-m2';
export const DEPLOY_SCRIPT_VERSION = '1.000';

/**
 * Derives Chrome MV3's 4-part numeric manifest version from major.XYZ.
 * Example: "2.047" -> "2.0.4.7".
 */
export function mapVersionToMv3Numeric(versionString: string): string {
  const match = versionString.trim().match(/^(\d+)\.(\d)(\d)(\d)$/);
  if (!match) {
    throw new ValidationError(
      `Invalid version "${versionString}". Expected major.XYZ format (e.g. 2.047).`,
    );
  }
  const [, major, d1, d2, d3] = match;
  return `${Number(major)}.${Number(d1)}.${Number(d2)}.${Number(d3)}`;
}

export const APP_MV3_VERSION: string = mapVersionToMv3Numeric(APP_VERSION);

/**
 * Builds the canonical versioned extension ZIP filename: <zipBaseName>_v<version>.zip.
 */
export function buildExtensionZipFilename(versionString: string = APP_VERSION): string {
  const normalized = versionString.trim() || APP_VERSION;
  return `${ZIP_BASE_NAME}_v${normalized}.zip`;
}

/**
 * Builds the canonical versioned Bash deploy script filename: deploy-<targetDirectory>_v<scriptVersion>.sh.
 */
export function buildDeployScriptFilename(scriptVersion: string = DEPLOY_SCRIPT_VERSION): string {
  const normalized = scriptVersion.trim() || DEPLOY_SCRIPT_VERSION;
  return `deploy-${TARGET_DIRECTORY}_v${normalized}.sh`;
}
