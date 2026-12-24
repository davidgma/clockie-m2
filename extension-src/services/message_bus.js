/**
 * Clockie m2 — Typed Internal Runtime MessageBus (Infrastructure Layer)
 *
 * Purpose:
 * - Wraps chrome.runtime.sendMessage and chrome.runtime.onMessage in a single OOP bus with
 *   explicit target/type validation, structured error responses, and clean dispose() teardown.
 */

import {
  ExtensionContextInvalidatedError,
  isContextInvalidatedError,
  ValidationError,
} from '../shared/errors.js';

export const MESSAGE_TARGETS = Object.freeze({
  BACKGROUND: 'background',
  OFFSCREEN: 'offscreen',
});

export const MESSAGE_TYPES = Object.freeze({
  UPDATE_ICON_COLOR: 'UPDATE_ICON_COLOR',
  RASTERIZE_SVG: 'RASTERIZE_SVG',
});

export class MessageBus {
  constructor(runtimeApi = typeof chrome !== 'undefined' ? chrome.runtime : null) {
    this._runtime = runtimeApi;
    this._handlers = new Map();
    this._attached = false;
    this._boundListener = (message, sender, sendResponse) => {
      if (!message || typeof message !== 'object') {
        return false;
      }
      const key = `${String(message.target || '')}::${String(message.type || '')}`;
      const handler = this._handlers.get(key);
      if (!handler) {
        return false;
      }

      Promise.resolve()
        .then(() => handler(message, sender))
        .then((result) => sendResponse(result ?? { ok: true }))
        .catch((err) => {
          console.error(`Clockie m2 MessageBus handler failed for ${key}:`, err);
          sendResponse({
            ok: false,
            error: err && err.message ? err.message : 'Message handler failed.',
            code: err && err.code ? err.code : 'MESSAGE_HANDLER_ERROR',
          });
        });

      // Keep the Chrome message channel open until the async handler resolves.
      return true;
    };
  }

  /**
   * Registers an async/sync handler for a specific (target, type) route and returns an unsubscribe callback.
   */
  registerHandler(target, type, handler) {
    if (!target || !type || typeof handler !== 'function') {
      throw new ValidationError('MessageBus.registerHandler requires target, type, and handler function.');
    }
    const key = `${target}::${type}`;
    this._handlers.set(key, handler);

    if (!this._attached && this._runtime && this._runtime.onMessage) {
      this._runtime.onMessage.addListener(this._boundListener);
      this._attached = true;
    }

    return () => {
      if (this._handlers.get(key) === handler) {
        this._handlers.delete(key);
      }
      if (this._handlers.size === 0 && this._attached && this._runtime && this._runtime.onMessage) {
        this._runtime.onMessage.removeListener(this._boundListener);
        this._attached = false;
      }
    };
  }

  /**
   * Sends a validated message to another extension context (e.g. popup -> background or background -> offscreen).
   */
  async send(target, type, payload = {}) {
    if (!target || !type) {
      throw new ValidationError('MessageBus.send requires both target and type.');
    }
    if (!this._runtime || typeof this._runtime.sendMessage !== 'function') {
      throw new ExtensionContextInvalidatedError('chrome.runtime.sendMessage is unavailable.');
    }
    try {
      return await this._runtime.sendMessage({
        target,
        type,
        ...payload,
      });
    } catch (err) {
      if (isContextInvalidatedError(err)) {
        throw new ExtensionContextInvalidatedError();
      }
      throw err;
    }
  }

  dispose() {
    this._handlers.clear();
    if (this._attached && this._runtime && this._runtime.onMessage) {
      this._runtime.onMessage.removeListener(this._boundListener);
      this._attached = false;
    }
  }
}
