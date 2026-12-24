#!/usr/bin/env bash
#
# Clockie m2 — Chrome Extension Deployment & pCloud Sync Script
# Copyright (C) 2026 David Ma
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Purpose:
# - Selects the highest-versioned Clockie m2 ZIP archive in pCloud downloads (tie-breaking duplicate
#   downloads by newest modification time), verifies archive integrity, unpacks via an isolated
#   temporary staging folder, and syncs cleanly into both local Chrome setup and pCloud without
#   moving, deleting, or copying the original .zip file.

# Exit immediately on command errors (-e), unset variables (-u), or failed pipeline stages (-o pipefail).
set -euo pipefail

# Expand non-matching globs to an empty array instead of a literal "*" string.
shopt -s nullglob

# Single-source deployment metadata (validated by DeployScriptService against src/shared/version.ts).
DEPLOY_SCRIPT_VERSION="1.000"
targetDirectory="${1:-clockie-m2}"
zipBaseName="clockie-m2"

# Base directories (joined with / below).
targetBaseDirectory="$HOME/local/setup/chrome"
sourceDirectory="$HOME/pCloudDrive/2026/downloads"
pcloudBaseDirectory="$HOME/pCloudDrive/2026/subjects/computers/setup/chrome"

if [[ -z "$targetDirectory" || "$targetDirectory" == *"/"* || "$targetDirectory" == "." || "$targetDirectory" == ".." ]]; then
  echo "Error: targetDirectory must be a single non-empty folder name." >&2
  exit 1
fi

targetDir="${targetBaseDirectory}/${targetDirectory}"
pcloudDir="${pcloudBaseDirectory}/${targetDirectory}"

# Verify required tools before modifying any files.
if ! command -v unzip >/dev/null 2>&1; then
  echo "Error: required tool 'unzip' is not installed or not in PATH." >&2
  exit 1
fi

# Verify that pCloud source and destination parent directories are mounted and accessible.
if [[ ! -d "$sourceDirectory" ]]; then
  echo "Error: source directory not found (is pCloud mounted?): $sourceDirectory" >&2
  exit 1
fi

if [[ ! -d "$pcloudBaseDirectory" ]]; then
  echo "Error: pCloud destination base directory not found (is pCloud mounted?): $pcloudBaseDirectory" >&2
  exit 1
fi

# Cross-platform modification-time helper (GNU stat on Linux, BSD stat on macOS).
get_mtime_epoch() {
  local filePath="$1"
  if stat -c '%Y' "$filePath" >/dev/null 2>&1; then
    stat -c '%Y' "$filePath"
  else
    stat -f '%m' "$filePath"
  fi
}

# Collect matching <zipBaseName>_v*.zip files, including Chrome duplicate suffixes like " (1).zip".
rawMatches=("${sourceDirectory}/${zipBaseName}_v"*.zip)
candidateRecords=()

for candidatePath in "${rawMatches[@]}"; do
  baseName="$(basename "$candidatePath")"
  suffix="${baseName#"${zipBaseName}_v"}"
  if [[ "$suffix" =~ ^([0-9]+(\.[0-9]+)*)(\ \([0-9]+\))?\.zip$ ]]; then
    parsedVersion="${BASH_REMATCH[1]}"
    mtimeEpoch="$(get_mtime_epoch "$candidatePath")"
    candidateRecords+=("${parsedVersion}"$'\t'"${mtimeEpoch}"$'\t'"${candidatePath}")
  fi
done

if (( ${#candidateRecords[@]} == 0 )); then
  echo "Error: no matching versioned zip files found for pattern: ${sourceDirectory}/${zipBaseName}_v*.zip" >&2
  exit 1
fi

# Sort by parsed version descending (sort -V), then tie-break duplicate versions by newest mtime.
sortedCandidates="$(printf '%s\n' "${candidateRecords[@]}" | sort -t $'\t' -k1,1Vr -k2,2nr)"
IFS=$'\t' read -r selectedVersion selectedMtime selectedZip <<< "$sortedCandidates"
zipFileName="$(basename "$selectedZip")"

echo "Clockie m2 deploy script v${DEPLOY_SCRIPT_VERSION}"
echo "Selected archive: ${zipFileName} (version ${selectedVersion}, from ${#candidateRecords[@]} candidate(s))"
echo "Source archive left untouched at: ${selectedZip}"

# Verify archive integrity before touching any destination folders.
if ! unzip -tq "$selectedZip" >/dev/null; then
  echo "Error: archive failed integrity check; existing files were left untouched: $selectedZip" >&2
  exit 1
fi

# Extract into a temporary staging folder and guarantee cleanup on exit.
stagingDir="$(mktemp -d "${TMPDIR:-/tmp}/${targetDirectory}-deploy.XXXXXX")"
cleanup() {
  if [[ -n "${stagingDir:-}" && -d "$stagingDir" ]]; then
    rm -rf "$stagingDir"
  fi
}
trap cleanup EXIT

unzip -oq "$selectedZip" -d "$stagingDir"

# Sync unpacked files cleanly into both destinations (preferring rsync, with a safe cp fallback).
sync_directory() {
  local srcDir="$1"
  local destDir="$2"
  mkdir -p "$destDir"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "${srcDir}/" "${destDir}/"
  else
    find "$destDir" -mindepth 1 -delete
    cp -a "${srcDir}/." "${destDir}/"
  fi
}

sync_directory "$stagingDir" "$targetDir"
sync_directory "$stagingDir" "$pcloudDir"

echo "Local destination:  ${targetDir}"
echo "pCloud destination: ${pcloudDir}"
echo "Unpacked files in ${targetDir}:"
ls -la "$targetDir"
