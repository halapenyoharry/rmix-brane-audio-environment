import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleColourRgba,
  buildColourLut,
  computeCameraMatrix,
  projectPoint,
  createTiltController,
} from '../colour-map.js';
import { createThumbnailView } from '../thumbnail-view.js';

test('spectral and amber colour maps keep nodal rest dark in unsigned mode and match BAE cyan rest in signed mode', () => {
  const px = new Uint8Array(4);

  // 1. Unsigned spectral: midnight #0a0e27 at t=0, bright at t=1
  sampleColourRgba(0, 'spectral', false, px, 0);
  assert.deepEqual([...px], [10, 14, 39, 255]);

  sampleColourRgba(1, 'spectral', false, px, 0);
  const lum0Spec = 0.2126 * 10 + 0.7152 * 14 + 0.0722 * 39;
  const lum1Spec = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
  assert.ok(lum1Spec > 180 && lum1Spec > lum0Spec * 8, `expected bright peak luminance, got ${lum1Spec}`);

  // 2. Unsigned amber: spoken-ipod dark #111315 at t=0, warm amber #f59e0b mid-high, bright highlight at t=1
  sampleColourRgba(0, 'amber', false, px, 0);
  assert.deepEqual([...px], [17, 19, 21, 255]);

  sampleColourRgba(0.7, 'amber', false, px, 0);
  assert.ok(px[0] > 200 && px[1] > 110 && px[2] < 80, `expected amber mid-high RGB, got ${[...px]}`);

  // 3. Signed spectral: t=0 rest maps to BAE cyan [0, 255, 255, 255]
  sampleColourRgba(0, 'spectral', true, px, 0);
  assert.ok(px[0] <= 2 && px[1] >= 253 && px[2] >= 253 && px[3] === 255, `expected cyan rest, got ${[...px]}`);

  // 4. 256-entry LUT matches endpoints
  const lut = buildColourLut('amber', false);
  assert.equal(lut.length, 256 * 4);
  assert.deepEqual([...lut.slice(0, 4)], [17, 19, 21, 255]);

  // 5. Wireframe scheme: spoken-ipod #111315 rest at t=0, dark valleys between crisp #e5e7eb / #f59e0b contour rings
  const wfLut = buildColourLut('wireframe', false);
  assert.deepEqual([...wfLut.slice(0, 4)], [17, 19, 21, 255]);
  // Count distinct high-contrast contour ring peaks across t in [0..1]
  let ringCrossings = 0;
  let wasBright = false;
  for (let i = 0; i < 256; i++) {
    const lum = 0.2126 * wfLut[i * 4] + 0.7152 * wfLut[i * 4 + 1] + 0.0722 * wfLut[i * 4 + 2];
    const isBright = lum > 110;
    if (isBright && !wasBright) ringCrossings++;
    wasBright = isBright;
  }
  assert.ok(ringCrossings >= 4, `expected >= 4 distinct contour rings in wireframe LUT, got ${ringCrossings}`);
});

test('computeCameraMatrix has zero gimbal-lock NaN at 0 deg, frames 5:4 flat view edge-to-edge, and lifts 3D relief without clipping', () => {
  const flat = computeCameraMatrix({ tiltDeg: 0, azimuthDeg: 0, aspect: 220 / 176 });
  assert.equal(flat.isFlat, true);
  assert.equal(flat.reliefScale, 0);
  for (let i = 0; i < 16; i++) {
    assert.ok(Number.isFinite(flat.mvp[i]), `mvp[${i}] is not finite`);
  }

  // Corners (±0.5, ±0.4, 0) map to (±1, ±1)
  const tl = projectPoint(flat.mvp, -0.5, 0.4, 0);
  const br = projectPoint(flat.mvp, 0.5, -0.4, 0);
  assert.ok(Math.abs(tl.ndcX - -1) < 1e-6 && Math.abs(tl.ndcY - 1) < 1e-6);
  assert.ok(Math.abs(br.ndcX - 1) < 1e-6 && Math.abs(br.ndcY - -1) < 1e-6);

  // Tilted to 45 deg lifts +Z above z=0 in screen Y
  const tilted = computeCameraMatrix({ tiltDeg: 45, azimuthDeg: 20, aspect: 220 / 176 });
  assert.equal(tilted.isFlat, false);
  assert.ok(tilted.reliefScale > 0.1);
  const baseCenter = projectPoint(tilted.mvp, 0, 0, 0);
  const liftedCenter = projectPoint(tilted.mvp, 0, 0, tilted.reliefScale);
  assert.ok(liftedCenter.ndcY > baseCenter.ndcY + 0.05, 'expected +Z displacement to lift upward in screen Y');

  // Verify no corner clips outside [-1, 1] across tilt 5..75 and azimuth 0..360
  const corners = [
    [-0.5, -0.4],
    [0.5, -0.4],
    [-0.5, 0.4],
    [0.5, 0.4],
  ];
  for (const tiltDeg of [5, 15, 45, 75]) {
    for (const azimuthDeg of [0, 30, 45, 60, 90, 135, 180, 270, 315]) {
      const cam = computeCameraMatrix({ tiltDeg, azimuthDeg, aspect: 220 / 176 });
      for (const [cx, cy] of corners) {
        const p = projectPoint(cam.mvp, cx, cy, 0);
        assert.ok(
          Math.abs(p.ndcX) <= 1.0001 && Math.abs(p.ndcY) <= 1.0001,
          `corner (${cx},${cy}) clipped at tilt=${tiltDeg}, az=${azimuthDeg}: ndc=(${p.ndcX.toFixed(3)}, ${p.ndcY.toFixed(3)})`,
        );
      }
    }
  }

  // Returning to 0 deg even with non-zero azimuth docks cleanly back to flat
  const docked = computeCameraMatrix({ tiltDeg: 0, azimuthDeg: 137, aspect: 220 / 176 });
  assert.equal(docked.isFlat, true);
  const dockedTl = projectPoint(docked.mvp, -0.5, 0.4, 0);
  assert.ok(Math.abs(dockedTl.ndcX - -1) < 1e-6 && Math.abs(dockedTl.ndcY - 1) < 1e-6);
});

test('createTiltController handles 2-finger drag, pointercancel cleanup, wheel, and Arrow vs Escape key propagation', () => {
  /** @type {Map<string, Set<(ev: any) => void>>} */
  const listeners = new Map();
  const fakeEl = {
    style: { touchAction: '' },
    tabIndex: -1,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  function emit(type, ev) {
    for (const fn of listeners.get(type) ?? []) fn(ev);
  }

  let changeCount = 0;
  const ctrl = createTiltController({
    onChange() {
      changeCount++;
    },
  });
  ctrl.attach(/** @type {any} */ (fakeEl));
  assert.equal(fakeEl.style.touchAction, 'none');

  // 1. Single pointer drag does NOT change tilt
  emit('pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
  emit('pointermove', { pointerId: 1, clientX: 140, clientY: 40 });
  assert.equal(ctrl.getState().tiltDeg, 0);
  assert.equal(changeCount, 0);

  // 2. Second pointer joins -> two-finger drag tilts & rotates, clamped to [0, 75]
  emit('pointerdown', { pointerId: 2, clientX: 160, clientY: 100 });
  emit('pointermove', { pointerId: 1, clientX: 160, clientY: 20 });
  emit('pointermove', { pointerId: 2, clientX: 180, clientY: 20 });
  const afterTwoFinger = ctrl.getState();
  assert.ok(afterTwoFinger.tiltDeg > 10 && afterTwoFinger.tiltDeg <= 75);
  assert.notEqual(afterTwoFinger.azimuthDeg, 0);

  // 3. pointercancel on pointer 2 stops two-finger tracking so moving pointer 1 alone no longer drifts tilt
  const snapBeforeCancelMove = ctrl.getState().tiltDeg;
  emit('pointercancel', { pointerId: 2 });
  emit('pointermove', { pointerId: 1, clientX: 50, clientY: 190 });
  assert.equal(ctrl.getState().tiltDeg, snapBeforeCancelMove);
  emit('pointerup', { pointerId: 1 });

  // 4. Trackpad wheel prevents default, stops propagation, and tilts
  let wheelPrevented = false;
  let wheelStopped = false;
  emit('wheel', {
    deltaX: 15,
    deltaY: -30,
    preventDefault() {
      wheelPrevented = true;
    },
    stopPropagation() {
      wheelStopped = true;
    },
  });
  assert.equal(wheelPrevented, true);
  assert.equal(wheelStopped, true);

  // 5. Keyboard: ArrowLeft stops propagation (preventing spoken-ipod MENU exit); Escape does NOT stop propagation
  let arrowStopped = false;
  let arrowPrevented = false;
  emit('keydown', {
    key: 'ArrowLeft',
    preventDefault() {
      arrowPrevented = true;
    },
    stopPropagation() {
      arrowStopped = true;
    },
  });
  assert.equal(arrowPrevented, true);
  assert.equal(arrowStopped, true);

  let escapeStopped = false;
  emit('keydown', {
    key: 'Escape',
    preventDefault() {},
    stopPropagation() {
      escapeStopped = true;
    },
  });
  assert.equal(escapeStopped, false);

  ctrl.dispose();
  assert.equal(listeners.get('wheel')?.size ?? 0, 0);
});

test('createThumbnailView writes 55x44 RGBA LUT pixels and reuses one ImageData allocation across renders', () => {
  let createdCount = 0;
  /** @type {any} */
  let lastPut = null;
  const fakeCtx = {
    createImageData(w, h) {
      createdCount++;
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(img, x, y) {
      lastPut = { img, x, y };
    },
  };
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      assert.equal(kind, '2d');
      return fakeCtx;
    },
  };

  const view = createThumbnailView(/** @type {any} */ (fakeCanvas), { width: 55, height: 44 });
  assert.equal(fakeCanvas.width, 55);
  assert.equal(fakeCanvas.height, 44);
  assert.equal(createdCount, 1);

  const field = new Float32Array(55 * 44);
  field[0] = 0; // dark rest
  field[1] = 1; // peak
  view.render(field, 'amber', false);
  const firstImg = lastPut.img;
  assert.deepEqual([...firstImg.data.slice(0, 4)], [17, 19, 21, 255]);
  assert.ok(firstImg.data[4] > 230 && firstImg.data[5] > 180);

  // Second render reuses exact same ImageData buffer
  view.render(field, 'spectral', false);
  assert.equal(createdCount, 1);
  assert.equal(lastPut.img, firstImg);
  assert.deepEqual([...firstImg.data.slice(0, 4)], [10, 14, 39, 255]);
  view.dispose();
});
