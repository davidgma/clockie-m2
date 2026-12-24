/**
 * Clockie m2 — ToolbarIconController Unit Tests (node:test)
 *
 * Purpose:
 * - Guards against the three minute-icon update regressions:
 *   1. Concurrent wake + alarm updateIcon() calls must coalesce instead of cancelling each other.
 *   2. Offscreen ES-module startup races ("Receiving end does not exist") must retry and succeed.
 *   3. Two-stage early-wake scheduling (:55 alarm + precision :00.030 rollover timer) must re-align
 *      on every tick and update right at the minute boundary.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MINUTE_ALARM_NAME,
  ToolbarIconController,
  getNextWholeMinuteMs,
} from '../extension-src/services/toolbar_icon_controller.js';

function createIconFixtures({ initialNowMs, busSendImpl } = {}) {
  let currentNowMs = initialNowMs ?? Date.UTC(2026, 11, 21, 18, 45, 0, 50);
  const setIconCalls = [];
  const createdAlarms = [];
  let activeAlarm = null;
  let offscreenExists = false;
  let createDocCount = 0;

  const sampleIcons = {
    16: new Array(16 * 16 * 4).fill(255),
    32: new Array(32 * 32 * 4).fill(255),
  };

  const chromeApi = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      getContexts: async () => (offscreenExists ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
    },
    offscreen: {
      createDocument: async () => {
        createDocCount++;
        offscreenExists = true;
      },
      closeDocument: async () => {
        offscreenExists = false;
      },
    },
    action: {
      setIcon: async (payload) => {
        setIconCalls.push(payload);
      },
    },
    alarms: {
      clear: async () => {
        activeAlarm = null;
      },
      create: async (name, info) => {
        activeAlarm = { name, scheduledTime: info.when, periodInMinutes: info.periodInMinutes };
        createdAlarms.push(activeAlarm);
      },
      get: async (name) => (activeAlarm && activeAlarm.name === name ? activeAlarm : undefined),
    },
  };

  const storageService = {
    getDigitColor: async () => '#2563EB',
  };

  const messageBus = {
    send:
      busSendImpl ||
      (async () => ({
        ok: true,
        icons: sampleIcons,
      })),
  };

  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () => '<svg><path fill="#FF0000" d="M0 0"/></svg>',
  });

  const controller = new ToolbarIconController({
    storageService,
    messageBus,
    chromeApi,
    fetchImpl,
    nowFn: () => currentNowMs,
    retryBaseDelayMs: 5,
  });

  return {
    controller,
    setIconCalls,
    createdAlarms,
    sampleIcons,
    getCreateDocCount: () => createDocCount,
    setNowMs: (ms) => {
      currentNowMs = ms;
    },
    getActiveAlarm: () => activeAlarm,
  };
}

test('concurrent updateIcon() calls for the same digit and colour coalesce instead of cancelling each other', async () => {
  let resolveRasterize;
  let sendCount = 0;

  const { controller, setIconCalls, sampleIcons } = createIconFixtures({
    busSendImpl: () => {
      sendCount++;
      return new Promise((resolve) => {
        resolveRasterize = () => resolve({ ok: true, icons: sampleIcons });
      });
    },
  });

  // Simulate top-level worker wake + immediate onAlarm firing for the same minute digit.
  const firstCall = controller.updateIcon();
  await new Promise((r) => setTimeout(r, 10));
  const secondCall = controller.updateIcon();

  resolveRasterize();
  await Promise.all([firstCall, secondCall]);

  assert.equal(sendCount, 1, 'identical concurrent renders should coalesce to one offscreen call');
  assert.equal(setIconCalls.length, 1, 'chrome.action.setIcon must still be called once');
  controller.dispose();
});

test('updateIcon() supersedes an older in-flight colour render when a newer colour arrives', async () => {
  const pendingResolvers = [];
  const sentColors = [];

  const { controller, setIconCalls, sampleIcons } = createIconFixtures({
    busSendImpl: (_target, _type, payload) => {
      sentColors.push(payload.svgText);
      return new Promise((resolve) => {
        pendingResolvers.push(() => resolve({ ok: true, icons: sampleIcons }));
      });
    },
  });

  const oldCall = controller.updateIcon('#2563EB');
  await new Promise((r) => setTimeout(r, 10));
  const newCall = controller.updateIcon('#DC2626');
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(pendingResolvers.length, 2);
  // Resolve newer first, then older — older must NOT overwrite newer.
  pendingResolvers[1]();
  await newCall;
  pendingResolvers[0]();
  await oldCall;

  assert.equal(setIconCalls.length, 1, 'stale first render must not call setIcon after superseding render');
  assert.ok(sentColors[1].includes('#DC2626'));
  controller.dispose();
});

test('updateIcon() retries when offscreen ES module is still initializing (Receiving end does not exist)', async () => {
  let attempts = 0;
  const { controller, setIconCalls, sampleIcons } = createIconFixtures({
    busSendImpl: async () => {
      attempts++;
      if (attempts < 3) {
        throw new Error('Could not establish connection. Receiving end does not exist.');
      }
      return { ok: true, icons: sampleIcons };
    },
  });

  await controller.updateIcon();

  assert.equal(attempts, 3, 'should retry until offscreen listener is ready');
  assert.equal(setIconCalls.length, 1, 'icon should be applied after retry succeeds');
  controller.dispose();
});

test('two-stage early-wake scheduling alarms at :55 and flips icon precisely after :00', async () => {
  const startMs = Date.UTC(2026, 11, 21, 18, 45, 0, 100);
  const { controller, setIconCalls, setNowMs, getActiveAlarm } = createIconFixtures({
    initialNowMs: startMs,
  });

  await controller.scheduleMinuteAlarms();
  const initialAlarm = getActiveAlarm();
  assert.equal(initialAlarm.name, MINUTE_ALARM_NAME);
  assert.equal(initialAlarm.scheduledTime, Date.UTC(2026, 11, 21, 18, 45, 55, 0));
  assert.equal(initialAlarm.periodInMinutes, 1);

  // Simulate Chrome delivering the :55 alarm slightly delayed at 18:45:59.940 (60ms before rollover).
  const lateEarlyWakeMs = Date.UTC(2026, 11, 21, 18, 45, 59, 940);
  setNowMs(lateEarlyWakeMs);
  assert.equal(getNextWholeMinuteMs(lateEarlyWakeMs), Date.UTC(2026, 11, 21, 18, 46, 0, 0));

  await controller.handleMinuteAlarm();
  // Next alarm should already be shifted forward to 18:46:55.000.
  assert.equal(getActiveAlarm().scheduledTime, Date.UTC(2026, 11, 21, 18, 46, 55, 0));

  // Advance simulated clock past 18:46:00.030 and let the precision timer fire.
  setNowMs(Date.UTC(2026, 11, 21, 18, 46, 0, 50));
  await new Promise((r) => setTimeout(r, 140));

  assert.ok(setIconCalls.length >= 1, 'precision rollover timer must update icon after :00');
  controller.dispose();
});
