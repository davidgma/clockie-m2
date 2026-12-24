/**
 * Clockie m2 — Offscreen Rasterizer Entry Point
 *
 * Purpose:
 * - Composes MessageBus and OffscreenSvgRenderer inside offscreen.html and disposes listeners on pagehide.
 */

import { MessageBus } from './services/message_bus.js';
import { OffscreenSvgRenderer } from './services/offscreen_renderer.js';

function createOffscreenServices() {
  const messageBus = new MessageBus();
  const renderer = new OffscreenSvgRenderer({ messageBus });
  return { messageBus, renderer };
}

const { messageBus, renderer } = createOffscreenServices();
renderer.start();

window.addEventListener('pagehide', () => {
  renderer.dispose();
  messageBus.dispose();
});
