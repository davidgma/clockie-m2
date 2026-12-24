/**
 * Clockie m2 — Typed Custom Error Subclasses (Downloader SPA)
 *
 * Purpose:
 * - Provides distinct, typed error classes for validation failures, HTTP fetch failures, and ZIP packaging errors.
 */

export class ValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NetworkError extends Error {
  readonly code = 'NETWORK_ERROR';
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'NetworkError';
    this.status = status;
  }
}

export class ArchiveBuildError extends Error {
  readonly code = 'ARCHIVE_BUILD_ERROR';
  readonly failedPaths: string[];

  constructor(message: string, failedPaths: string[] = []) {
    super(message);
    this.name = 'ArchiveBuildError';
    this.failedPaths = failedPaths;
  }
}
