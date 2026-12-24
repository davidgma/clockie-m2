/**
 * Clockie m2 — Content Script Configuration Store (OOP Class)
 *
 * Purpose:
 * - Hydrates snippetConfig from chrome.storage.local inside webpage frames and keeps it live-synced
 *   via chrome.storage.onChanged, with graceful ExtensionContextInvalidatedError handling and dispose().
 */

import {
  STORAGE_KEY_CONFIG,
  STORAGE_KEY_LEGACY_SHORTCUT,
} from '../shared/constants.js';
import { isContextInvalidatedError } from '../shared/errors.js';
import { normalizeSnippetConfig } from '../shared/snippet_model.js';
import { normalizeTrigger } from '../shared/trigger.js';

export class SnippetConfigStore {
  constructor(storageApi = typeof chrome !== 'undefined' ? chrome.storage : null) {
    this._storage = storageApi;
    this._config = normalizeSnippetConfig(null);
    this._attached = false;
    this._boundOnChanged = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEY_CONFIG]) {
        this._config = normalizeSnippetConfig(changes[STORAGE_KEY_CONFIG].newValue);
      } else if (changes[STORAGE_KEY_LEGACY_SHORTCUT]) {
        this._config = {
          ...this._config,
          trigger: normalizeTrigger(changes[STORAGE_KEY_LEGACY_SHORTCUT].newValue),
        };
      }
    };
  }

  getConfig() {
    return this._config;
  }

  start() {
    if (!this._storage || !this._storage.local) return;

    try {
      this._storage.local.get(
        [STORAGE_KEY_CONFIG, STORAGE_KEY_LEGACY_SHORTCUT],
        (stored) => {
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
            const rtErr = chrome.runtime.lastError;
            if (!isContextInvalidatedError(rtErr)) {
              console.warn('Clockie m2: failed to load snippetConfig in content script:', rtErr.message);
            }
            return;
          }
          this._config = normalizeSnippetConfig(
            stored ? stored[STORAGE_KEY_CONFIG] : null,
            stored ? stored[STORAGE_KEY_LEGACY_SHORTCUT] : null,
          );
        },
      );

      if (!this._attached && this._storage.onChanged) {
        this._storage.onChanged.addListener(this._boundOnChanged);
        this._attached = true;
      }
    } catch (err) {
      if (!isContextInvalidatedError(err)) {
        console.warn('Clockie m2: content script storage initialization error:', err);
      }
    }
  }

  dispose() {
    if (this._attached && this._storage && this._storage.onChanged) {
      try {
        this._storage.onChanged.removeListener(this._boundOnChanged);
      } catch (err) {
        if (!isContextInvalidatedError(err)) {
          console.warn('Clockie m2: error removing content script storage listener:', err);
        }
      }
      this._attached = false;
    }
  }
}
