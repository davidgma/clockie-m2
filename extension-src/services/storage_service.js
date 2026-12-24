/**
 * Clockie m2 — Extension Storage Service (Infrastructure Layer)
 *
 * Purpose:
 * - Single OOP gateway around chrome.storage.local for snippetConfig, digitColor, and UI preferences.
 * - Handles legacy v2.02 migration, boundary validation, typed StorageError/ExtensionContextInvalidatedError,
 *   and disposable storage change subscriptions.
 */

import {
  DEFAULT_DIGIT_COLOR,
  STORAGE_KEY_CONFIG,
  STORAGE_KEY_DIGIT_COLOR,
  STORAGE_KEY_LEGACY_SHORTCUT,
} from '../shared/constants.js';
import {
  ExtensionContextInvalidatedError,
  isContextInvalidatedError,
  StorageError,
} from '../shared/errors.js';
import { normalizeDigitColor, normalizeSnippetConfig } from '../shared/snippet_model.js';

export class SnippetStorageService {
  constructor(storageApi = typeof chrome !== 'undefined' ? chrome.storage : null) {
    this._storage = storageApi;
    this._listeners = new Set();
    this._boundOnChanged = (changes, areaName) => {
      if (areaName !== 'local') return;
      for (const listener of this._listeners) {
        try {
          listener(changes);
        } catch (err) {
          console.error('Clockie m2: storage subscriber threw an error:', err);
        }
      }
    };
    this._attached = false;
  }

  _requireLocal() {
    if (!this._storage || !this._storage.local) {
      throw new StorageError('chrome.storage.local is unavailable in this context.');
    }
    return this._storage.local;
  }

  _wrapError(err, fallbackMessage) {
    if (isContextInvalidatedError(err)) {
      return new ExtensionContextInvalidatedError();
    }
    return new StorageError(
      err && err.message ? `${fallbackMessage}: ${err.message}` : fallbackMessage,
      err,
    );
  }

  /**
   * Loads snippetConfig from chrome.storage.local, migrating seamlessly from legacy timestampShortcut if needed.
   */
  async loadConfig() {
    try {
      const local = this._requireLocal();
      const stored = await local.get([STORAGE_KEY_CONFIG, STORAGE_KEY_LEGACY_SHORTCUT]);
      if (stored[STORAGE_KEY_CONFIG]) {
        return normalizeSnippetConfig(stored[STORAGE_KEY_CONFIG], stored[STORAGE_KEY_LEGACY_SHORTCUT]);
      }
      const migrated = normalizeSnippetConfig(null, stored[STORAGE_KEY_LEGACY_SHORTCUT]);
      await this.saveConfig(migrated);
      return migrated;
    } catch (err) {
      throw this._wrapError(err, 'Failed to load snippet configuration');
    }
  }

  /**
   * Validates and persists snippetConfig immediately, keeping legacy timestampShortcut synced.
   */
  async saveConfig(config) {
    try {
      const local = this._requireLocal();
      const normalized = normalizeSnippetConfig(config);
      await local.set({
        [STORAGE_KEY_CONFIG]: normalized,
        [STORAGE_KEY_LEGACY_SHORTCUT]: normalized.trigger,
      });
      return normalized;
    } catch (err) {
      throw this._wrapError(err, 'Failed to save snippet configuration');
    }
  }

  async getDigitColor() {
    try {
      const local = this._requireLocal();
      const stored = await local.get({ [STORAGE_KEY_DIGIT_COLOR]: DEFAULT_DIGIT_COLOR });
      return normalizeDigitColor(stored[STORAGE_KEY_DIGIT_COLOR]);
    } catch (err) {
      throw this._wrapError(err, 'Failed to load digit colour');
    }
  }

  async setDigitColor(hexColor) {
    try {
      const local = this._requireLocal();
      const normalized = normalizeDigitColor(hexColor);
      await local.set({ [STORAGE_KEY_DIGIT_COLOR]: normalized });
      return normalized;
    } catch (err) {
      throw this._wrapError(err, 'Failed to save digit colour');
    }
  }

  async getValue(key, defaultValue) {
    try {
      const local = this._requireLocal();
      const stored = await local.get({ [key]: defaultValue });
      return stored[key];
    } catch (err) {
      throw this._wrapError(err, `Failed to read storage key "${key}"`);
    }
  }

  async setValue(key, value) {
    try {
      const local = this._requireLocal();
      await local.set({ [key]: value });
    } catch (err) {
      throw this._wrapError(err, `Failed to write storage key "${key}"`);
    }
  }

  /**
   * Subscribes to chrome.storage.local change events and returns an unsubscribe function.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new StorageError('Storage subscriber must be a function.');
    }
    this._listeners.add(listener);
    if (!this._attached && this._storage && this._storage.onChanged) {
      this._storage.onChanged.addListener(this._boundOnChanged);
      this._attached = true;
    }
    return () => {
      this._listeners.delete(listener);
      if (this._listeners.size === 0 && this._attached && this._storage && this._storage.onChanged) {
        this._storage.onChanged.removeListener(this._boundOnChanged);
        this._attached = false;
      }
    };
  }

  dispose() {
    this._listeners.clear();
    if (this._attached && this._storage && this._storage.onChanged) {
      this._storage.onChanged.removeListener(this._boundOnChanged);
      this._attached = false;
    }
  }
}
