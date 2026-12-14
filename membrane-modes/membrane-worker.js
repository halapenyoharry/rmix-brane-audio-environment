/**
 * Module Worker entry for the membrane's phone path (see worker-host.js).
 * Loaded by index.js with new Worker(new URL('./membrane-worker.js', import.meta.url), { type: 'module' }).
 */

import { createWorkerHost } from './worker-host.js';

const scope = /** @type {any} */ (globalThis);

const host = createWorkerHost(
  (message, transfer) => {
    scope.postMessage(message, { transfer: transfer ?? [] });
  },
  () => {
    scope.close();
  },
);

scope.onmessage = (/** @type {MessageEvent} */ ev) => {
  host.handleMessage(ev.data);
};
