/**
 * Clockie m2 — Toolbar Minute-Digit Icon Controller (Background Service Worker Infrastructure)
 *
 * Purpose:
 * - Drives the MV3 toolbar icon displaying the second digit (0-9) of the current minute.
 * - Uses two-stage early-wake scheduling (:55 alarm + precision setTimeout to :00.030) to absorb Chrome
 *   alarm coalescing and drift, coalesces concurrent icon updates without mutual cancellation, and
 *   retries offscreen ES-module startup races cleanly with dispose() teardown.
 */

import { RasterizeError } from '../shared/errors.js';
import { normalizeDigitColor } from '../shared/snippet_model.js';
import { MESSAGE_TARGETS, MESSAGE_TYPES } from './message_bus.js';

export const MINUTE_ALARM_NAME = 'clockie-minute-tick';
const OFFSCREEN_DOCUMENT_PATH = 'offscreen.html';
const OFFSCREEN_IDLE_CLOSE_MS = 15000;
const ICON_SIZES = [16, 32];

// Wake 5s early via chrome.alarms, then wait precisely until :00.030 using setTimeout.
const EARLY_WAKE_LEAD_MS = 5000;
const IMMEDIATE_PRECISION_WINDOW_MS = 10000;
const ROLLOVER_OFFSET_MS = 30;
const OFFSCREEN_SEND_MAX_ATTEMPTS = 6;
const OFFSCREEN_RETRY_BASE_DELAY_MS = 40;

/**
 * Replaces the fill="..." attribute inside an Nx.svg source string without touching fill-rule="evenodd".
 */
export function applyFillColorToSvg(svgText, hexColor) {
  const safeColor = normalizeDigitColor(hexColor);
  return svgText.replace(/\sfill="[^"]*"/g, ` fill="${safeColor}"`);
}

/**
 * Computes the timestamp (ms) of the next whole-minute boundary strictly after nowMs.
 */
export function getNextWholeMinuteMs(nowMs) {
  return Math.floor(nowMs / 60000) * 60000 + 60000;
}

export class ToolbarIconController {
  constructor({
    storageService,
    messageBus,
    chromeApi = typeof chrome !== 'undefined' ? chrome : null,
    fetchImpl = typeof fetch !== 'undefined' ? (...args) => fetch(...args) : null,
    nowFn = () => Date.now(),
    retryBaseDelayMs = OFFSCREEN_RETRY_BASE_DELAY_MS,
  }) {
    this._storage = storageService;
    this._bus = messageBus;
    this._chrome = chromeApi;
    this._fetch = fetchImpl;
    this._now = nowFn;
    this._retryBaseDelayMs = retryBaseDelayMs;

    this._creatingOffscreenPromise = null;
    this._offscreenCloseTimer = null;
    this._rolloverTimer = null;
    this._rolloverTargetMs = null;
    this._activeRasterizations = 0;
    this._iconRequestSeq = 0;
    this._lastRenderedDigit = null;
    this._lastRenderedColor = null;
    this._inFlightKey = null;
    this._inFlightPromise = null;
  }

  _delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  _cancelScheduledOffscreenClose() {
    if (this._offscreenCloseTimer !== null) {
      clearTimeout(this._offscreenCloseTimer);
      this._offscreenCloseTimer = null;
    }
  }

  _cancelRolloverTimer() {
    if (this._rolloverTimer !== null) {
      clearTimeout(this._rolloverTimer);
      this._rolloverTimer = null;
      this._rolloverTargetMs = null;
    }
  }

  /**
   * Closes the hidden offscreen document once idle for 15 seconds to free renderer memory between minute ticks.
   */
  _scheduleOffscreenClose() {
    this._cancelScheduledOffscreenClose();
    this._offscreenCloseTimer = setTimeout(async () => {
      this._offscreenCloseTimer = null;
      if (this._activeRasterizations > 0 || this._creatingOffscreenPromise || this._rolloverTimer !== null) {
        return;
      }
      try {
        if (typeof this._chrome?.runtime?.getContexts === 'function') {
          const offscreenUrl = this._chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);
          const existing = await this._chrome.runtime.getContexts({
            contextTypes: ['OFFSCREEN_DOCUMENT'],
            documentUrls: [offscreenUrl],
          });
          if (existing.length === 0) return;
        }
        await this._chrome?.offscreen?.closeDocument();
      } catch (err) {
        console.warn('Clockie m2: benign offscreen close notice:', err && err.message ? err.message : err);
      }
    }, OFFSCREEN_IDLE_CLOSE_MS);
  }

  async _ensureOffscreenDocument() {
    this._cancelScheduledOffscreenClose();
    const offscreenUrl = this._chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);

    if (typeof this._chrome?.runtime?.getContexts === 'function') {
      const existing = await this._chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl],
      });
      if (existing.length > 0) return;
    }

    if (this._creatingOffscreenPromise) {
      await this._creatingOffscreenPromise;
      return;
    }

    this._creatingOffscreenPromise = this._chrome.offscreen
      .createDocument({
        url: OFFSCREEN_DOCUMENT_PATH,
        reasons: ['DOM_PARSER'],
        justification:
          'Rasterize dynamically recoloured Nx.svg digits onto an HTML5 canvas for chrome.action.setIcon.',
      })
      .catch((err) => {
        if (!String(err?.message || err).includes('Only a single offscreen document')) {
          throw err;
        }
      })
      .finally(() => {
        this._creatingOffscreenPromise = null;
      });

    await this._creatingOffscreenPromise;
  }

  /**
   * Sends the SVG markup to the offscreen rasterizer with bounded retries to cover the brief window
   * while offscreen.html's deferred ES module loads and registers its runtime.onMessage listener.
   */
  async _rasterizeViaOffscreen(svgText, sizes) {
    let lastError = null;
    for (let attempt = 0; attempt < OFFSCREEN_SEND_MAX_ATTEMPTS; attempt++) {
      await this._ensureOffscreenDocument();
      try {
        const result = await this._bus.send(
          MESSAGE_TARGETS.OFFSCREEN,
          MESSAGE_TYPES.RASTERIZE_SVG,
          { svgText, sizes },
        );
        if (result && result.icons) {
          return result;
        }
        if (result && result.error) {
          throw new RasterizeError(result.error);
        }
        lastError = new RasterizeError('Offscreen rasterizer returned an empty response.');
      } catch (err) {
        if (err instanceof RasterizeError) {
          throw err;
        }
        const msg = String(err && err.message ? err.message : err);
        const isStartupRace =
          msg.includes('Receiving end does not exist') ||
          msg.includes('message port closed') ||
          msg.includes('Could not establish connection');
        if (!isStartupRace || attempt === OFFSCREEN_SEND_MAX_ATTEMPTS - 1) {
          throw err;
        }
        lastError = err;
      }

      if (this._retryBaseDelayMs > 0) {
        await this._delay(this._retryBaseDelayMs * (attempt + 1));
      }
    }
    throw lastError || new RasterizeError('Offscreen rasterizer did not respond.');
  }

  async _renderAndApplyIcon(secondDigit, activeColor, requestSeq) {
    this._activeRasterizations++;
    try {
      const svgUrl = this._chrome.runtime.getURL(`N${secondDigit}.svg`);
      const response = await this._fetch(svgUrl);
      if (!response.ok) {
        throw new RasterizeError(`Failed to fetch N${secondDigit}.svg (HTTP ${response.status}).`);
      }
      const rawSvgText = await response.text();
      const recolouredSvg = applyFillColorToSvg(rawSvgText, activeColor);

      const result = await this._rasterizeViaOffscreen(recolouredSvg, ICON_SIZES);
      if (requestSeq !== this._iconRequestSeq) return;

      const imageDataMap = {};
      for (const size of ICON_SIZES) {
        const rgbaArray = result.icons[size];
        if (Array.isArray(rgbaArray) && rgbaArray.length === size * size * 4) {
          imageDataMap[size] =
            typeof ImageData !== 'undefined'
              ? new ImageData(new Uint8ClampedArray(rgbaArray), size, size)
              : { data: new Uint8ClampedArray(rgbaArray), width: size, height: size };
        }
      }

      if (Object.keys(imageDataMap).length === 0) {
        throw new RasterizeError('Offscreen rasterizer returned no valid ImageData frames.');
      }

      await this._chrome.action.setIcon({ imageData: imageDataMap });
      if (requestSeq === this._iconRequestSeq) {
        this._lastRenderedDigit = secondDigit;
        this._lastRenderedColor = activeColor;
      }
    } finally {
      this._activeRasterizations = Math.max(0, this._activeRasterizations - 1);
      if (this._activeRasterizations === 0 && this._rolloverTimer === null) {
        this._scheduleOffscreenClose();
      }
    }
  }

  /**
   * Updates the toolbar icon to the current minute's second digit in the active digit colour.
   * Deduplicates identical in-flight renders BEFORE incrementing _iconRequestSeq so concurrent
   * wake + alarm triggers coalesce cleanly instead of cancelling each other.
   */
  async updateIcon(overrideColor, { force = false } = {}) {
    try {
      const secondDigit = String(new Date(this._now()).getMinutes() % 10);
      const activeColor = overrideColor
        ? normalizeDigitColor(overrideColor)
        : await this._storage.getDigitColor();

      const renderKey = `${secondDigit}:${activeColor}`;
      if (!force) {
        if (secondDigit === this._lastRenderedDigit && activeColor === this._lastRenderedColor) {
          return;
        }
        if (this._inFlightKey === renderKey && this._inFlightPromise) {
          await this._inFlightPromise;
          return;
        }
      }

      const requestSeq = ++this._iconRequestSeq;
      const renderPromise = this._renderAndApplyIcon(secondDigit, activeColor, requestSeq);
      this._inFlightKey = renderKey;
      this._inFlightPromise = renderPromise;

      try {
        await renderPromise;
      } finally {
        if (this._inFlightPromise === renderPromise) {
          this._inFlightPromise = null;
          this._inFlightKey = null;
        }
      }
    } catch (error) {
      console.error('Clockie m2 failed to update SVG icon:', error);
    }
  }

  /**
   * Arms a short, accurate setTimeout to flip the toolbar icon right after a minute boundary.
   * Safe in MV3 because it is only used within ~10 seconds of the rollover while the worker is awake.
   */
  _armPrecisionRolloverTimer(targetMinuteBoundaryMs) {
    if (this._rolloverTimer !== null && this._rolloverTargetMs === targetMinuteBoundaryMs) {
      return;
    }
    this._cancelRolloverTimer();
    this._rolloverTargetMs = targetMinuteBoundaryMs;

    const delayMs = Math.max(0, targetMinuteBoundaryMs - this._now() + ROLLOVER_OFFSET_MS);
    this._rolloverTimer = setTimeout(async () => {
      this._rolloverTimer = null;
      this._rolloverTargetMs = null;

      // Guard against rare early timer wakeups so Date.getMinutes() always reflects the new minute.
      const remainingMs = targetMinuteBoundaryMs - this._now();
      if (remainingMs > 0) {
        await this._delay(remainingMs + ROLLOVER_OFFSET_MS);
      }

      await this.updateIcon();
      await this.scheduleMinuteAlarms();
    }, delayMs);
  }

  /**
   * Handles the repeating minute wake alarm:
   * - If awake shortly before :00 (normal :55-:59 early wake), pre-warms the offscreen document and
   *   arms a precision setTimeout for :00.030 while scheduling the following minute's :55 alarm.
   * - If awake after :00 (e.g. post-sleep or heavy CPU delay), updates the icon immediately and
   *   re-aligns the next :55 alarm.
   */
  async handleMinuteAlarm() {
    const nowMs = this._now();
    const nextBoundaryMs = getNextWholeMinuteMs(nowMs);
    const msUntilBoundary = nextBoundaryMs - nowMs;

    if (msUntilBoundary <= IMMEDIATE_PRECISION_WINDOW_MS) {
      this._armPrecisionRolloverTimer(nextBoundaryMs);
      await this.scheduleMinuteAlarms({ targetMinuteBoundaryMs: nextBoundaryMs + 60000 });
      // Pre-warm the offscreen document during the final seconds so the :00.030 flip is near-instant.
      this._ensureOffscreenDocument().catch((err) => {
        console.warn('Clockie m2: offscreen pre-warm notice:', err && err.message ? err.message : err);
      });
      if (this._lastRenderedDigit === null) {
        await this.updateIcon();
      }
      return;
    }

    await this.updateIcon();
    await this.scheduleMinuteAlarms();
  }

  /**
   * Schedules the next minute alarm 5 seconds before the target whole-minute boundary (:55.000)
   * with a 1-minute repeating safety fallback in case system sleep interrupts an active timer.
   */
  async scheduleMinuteAlarms({ targetMinuteBoundaryMs } = {}) {
    const nowMs = this._now();
    const nextBoundaryMs = getNextWholeMinuteMs(nowMs);
    const msUntilNext = nextBoundaryMs - nowMs;

    let boundaryForAlarm = targetMinuteBoundaryMs;
    if (typeof boundaryForAlarm !== 'number') {
      if (msUntilNext <= IMMEDIATE_PRECISION_WINDOW_MS) {
        // Already close to the rollover: handle this rollover via setTimeout and arm alarm for the next minute.
        this._armPrecisionRolloverTimer(nextBoundaryMs);
        boundaryForAlarm = nextBoundaryMs + 60000;
      } else {
        boundaryForAlarm = nextBoundaryMs;
      }
    }

    const alarmWhenMs = Math.max(nowMs + 1000, boundaryForAlarm - EARLY_WAKE_LEAD_MS);
    await this._chrome.alarms.clear(MINUTE_ALARM_NAME);
    await this._chrome.alarms.create(MINUTE_ALARM_NAME, {
      when: alarmWhenMs,
      periodInMinutes: 1,
    });
  }

  /**
   * Verifies on worker wake that the early-wake (:55) alarm exists and has not drifted,
   * and arms the precision rollover timer if waking inside the final 10 seconds of a minute.
   */
  async ensureMinuteAlarmAligned() {
    try {
      const nowMs = this._now();
      const nextBoundaryMs = getNextWholeMinuteMs(nowMs);
      if (nextBoundaryMs - nowMs <= IMMEDIATE_PRECISION_WINDOW_MS) {
        this._armPrecisionRolloverTimer(nextBoundaryMs);
      }

      const existing = await this._chrome.alarms.get(MINUTE_ALARM_NAME);
      if (!existing) {
        await this.scheduleMinuteAlarms();
        return;
      }

      const scheduledSec = new Date(existing.scheduledTime).getSeconds();
      const isStale = existing.scheduledTime < nowMs - 2000;
      const isTooFar = existing.scheduledTime > nowMs + 70000;
      const isAlignedToEarlyWake = scheduledSec >= 54 && scheduledSec <= 56;
      if (isStale || isTooFar || !isAlignedToEarlyWake) {
        await this.scheduleMinuteAlarms();
      }
    } catch (err) {
      console.warn('Clockie m2: alarm alignment check failed, rescheduling:', err);
      await this.scheduleMinuteAlarms();
    }
  }

  dispose() {
    this._cancelScheduledOffscreenClose();
    this._cancelRolloverTimer();
  }
}
