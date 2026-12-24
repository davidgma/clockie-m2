/**
 * Clockie m2 — Versioned Bash Deploy Script Download Service (Infrastructure Layer)
 *
 * Purpose:
 * - Bundles scripts/deploy-clockie-m2.sh via Vite's raw import, validates that its embedded
 *   scriptVersion, targetDirectory, zipBaseName, and Unix LF line endings match src/shared/version.ts,
 *   and handles browser Blob downloads with dispose() cleanup.
 */

import rawDeployScript from '../../scripts/deploy-clockie-m2.sh?raw';
import {ValidationError} from '../shared/errors';
import {
  buildDeployScriptFilename,
  DEPLOY_SCRIPT_VERSION,
  TARGET_DIRECTORY,
  ZIP_BASE_NAME,
} from '../shared/version';

export interface DeployScriptDescriptor {
  scriptVersion: string;
  targetDirectory: string;
  zipBaseName: string;
  filename: string;
}

export interface IDeployScriptService {
  getDescriptor(): DeployScriptDescriptor;
  downloadDeployScript(): void;
  dispose(): void;
}

/**
 * Extracts and validates the deploy script's embedded metadata constants against src/shared/version.ts.
 */
export function validateDeployScriptSource(
  sourceText: string,
  expected: {
    scriptVersion: string;
    targetDirectory: string;
    zipBaseName: string;
  } = {
    scriptVersion: DEPLOY_SCRIPT_VERSION,
    targetDirectory: TARGET_DIRECTORY,
    zipBaseName: ZIP_BASE_NAME,
  },
): DeployScriptDescriptor {
  if (sourceText.includes('\r')) {
    throw new ValidationError('Deploy script must use Unix LF line endings (no CRLF).');
  }

  const versionMatch = sourceText.match(/^DEPLOY_SCRIPT_VERSION="([^"]+)"$/m);
  const targetDirMatch = sourceText.match(/^targetDirectory="\$\{1:-([^}]+)\}"$/m);
  const zipBaseMatch = sourceText.match(/^zipBaseName="([^"]+)"$/m);

  const scriptVersion = versionMatch?.[1] ?? '';
  const targetDirectory = targetDirMatch?.[1] ?? '';
  const zipBaseName = zipBaseMatch?.[1] ?? '';

  if (scriptVersion !== expected.scriptVersion) {
    throw new ValidationError(
      `Deploy script version mismatch: expected "${expected.scriptVersion}", found "${scriptVersion || 'missing'}".`,
    );
  }
  if (targetDirectory !== expected.targetDirectory) {
    throw new ValidationError(
      `Deploy script targetDirectory mismatch: expected "${expected.targetDirectory}", found "${targetDirectory || 'missing'}".`,
    );
  }
  if (zipBaseName !== expected.zipBaseName) {
    throw new ValidationError(
      `Deploy script zipBaseName mismatch: expected "${expected.zipBaseName}", found "${zipBaseName || 'missing'}".`,
    );
  }

  return {
    scriptVersion,
    targetDirectory,
    zipBaseName,
    filename: buildDeployScriptFilename(scriptVersion),
  };
}

export class DeployScriptService implements IDeployScriptService {
  private readonly scriptSource: string;
  private readonly descriptor: DeployScriptDescriptor;
  private readonly activeRevokeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(scriptSource: string = rawDeployScript) {
    this.scriptSource = scriptSource;
    this.descriptor = validateDeployScriptSource(scriptSource);
  }

  getDescriptor(): DeployScriptDescriptor {
    return {...this.descriptor};
  }

  downloadDeployScript(): void {
    // Re-validate before download so invariants hold even if a custom source was supplied.
    const verified = validateDeployScriptSource(this.scriptSource);
    const blob = new Blob([this.scriptSource], {type: 'text/x-shellscript;charset=utf-8'});
    const objectUrl = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = verified.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    const timerId = setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      this.activeRevokeTimers.delete(objectUrl);
    }, 1000);
    this.activeRevokeTimers.set(objectUrl, timerId);
  }

  dispose(): void {
    for (const [objectUrl, timerId] of this.activeRevokeTimers.entries()) {
      clearTimeout(timerId);
      URL.revokeObjectURL(objectUrl);
    }
    this.activeRevokeTimers.clear();
  }
}
