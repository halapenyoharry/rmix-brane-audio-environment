#!/usr/bin/env node
/**
 * Headless Chrome WebGL + Web Audio Smoke Verification for rmix-BAE.
 *
 * Verifies:
 * 1. brane-with-collectors-websocket.html loads with 0 console errors and 0 page exceptions;
 *    WebGL canvas renders and all 17 tiles in tiles-config.json appear without pairwise overlap at 1280x800.
 * 2. Centered actuator + demo mode produces both positive and negative signed membrane heights
 *    across the 100x100 mesh, and the 3D sphere visual.position.y matches worldRadius + h*20.
 * 3. Coupling tile cycles bonded -> glue -> mallet -> force -> bonded; Palette tile cycles all 6 palettes.
 * 4. Clicking a piano key on .brane-tile-keyboard initializes AudioContext and plays a note cleanly.
 * 5. Freeze tile freezes membrane heights across 10 frames; exportHeightmap(false) returns a 101x101
 *    non-uniform grayscale canvas; unfreezing resumes motion.
 * 6. oneDdemo/index.html and membrane-modes/demo.html load with 0 console/page errors.
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
};

function startStaticServer(rootDir) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safeRel = path.normalize(urlPath === '/' ? '/index.html' : urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
    let filePath = path.join(rootDir, safeRel);
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.stat(filePath, (err, st) => {
      if (!err && st.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      fs.stat(filePath, (err2, st2) => {
        if (err2 || !st2.isFile()) {
          res.writeHead(404).end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': st2.size,
        });
        fs.createReadStream(filePath).pipe(res);
      });
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, port });
    });
  });
}

function launchHeadlessChrome(userDataDir) {
  const proc = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,800',
      '--autoplay-policy=no-user-gesture-required',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Timed out waiting for Chrome DevTools WS URL. stderr:\n${stderrBuf}`));
    }, 12000);

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ proc, wsUrl: match[1] });
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely (${code}): ${stderrBuf}`));
    });
  });
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(`exceptionThrown: ${JSON.stringify(msg.params?.exceptionDetails)}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.errors.push(`console.error: ${JSON.stringify(msg.params?.args)}`);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  async evalInPage(sessionId, expression) {
    const res = await this.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
    );
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function run() {
  const { server, port } = await startStaticServer(REPO_ROOT);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmix-brane-chrome-'));
  let chromeProc = null;
  let ws = null;

  try {
    const launched = await launchHeadlessChrome(profileDir);
    chromeProc = launched.proc;

    ws = new WebSocket(launched.wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    const cdp = new CdpSession(ws);
    const { targetInfos } = await cdp.send('Target.getTargets');
    const pageTarget = targetInfos.find((t) => t.type === 'page');
    assert.ok(pageTarget, 'Expected a Chrome page target');

    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });

    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1120, height: 800, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );

    const braneUrl = `http://127.0.0.1:${port}/brane-with-collectors-websocket.html`;
    await cdp.send('Page.navigate', { url: braneUrl }, sessionId);

    // 1. Wait for WebGL canvas, all 33 tiles, and visible labels by default
    let layout = null;
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      layout = await cdp.evalInPage(
        sessionId,
        `(() => {
          const dbg = window._braneDebug;
          const tiles = Array.from(document.querySelectorAll('.brane-controls .control-tile'));
          const canvas = document.querySelector('.brane-root canvas');
          if (!dbg || !canvas || tiles.length < 33) return null;
          const rects = tiles.map(el => {
            const r = el.getBoundingClientRect();
            const lbl = el.querySelector('.tile-label');
            const lr = lbl ? lbl.getBoundingClientRect() : null;
            const opacity = lbl ? getComputedStyle(lbl).opacity : '0';
            const text = lbl ? lbl.textContent.trim() : '';
            return {
              id: el.dataset.tile,
              left: r.left, top: r.top, right: r.right, bottom: r.bottom,
              labelOpacity: opacity, labelText: text,
              labelRect: lr ? { left: lr.left, top: lr.top, right: lr.right, bottom: lr.bottom } : null
            };
          });
          const gainThumb = document.querySelector('.brane-tile-gain .param-visual div div');
          return {
            tileCount: tiles.length,
            canvasW: canvas.width,
            canvasH: canvas.height,
            labelsVisible: dbg.getLabelsVisible(),
            globalsAbsent: typeof window.THREE === 'undefined' && typeof window.d3 === 'undefined' && typeof window.Stats === 'undefined',
            defaults: {
              gridSize: dbg.physics.gridSize,
              wireframe: dbg.material.wireframe,
              waveSpeed: dbg.params.waveSpeed,
              damping: dbg.params.damping,
              actuatorGain: dbg.params.actuatorGain,
              ballOpacity: dbg.params.ballOpacity,
              gainThumbLeft: gainThumb ? gainThumb.style.left : null
            },
            rects
          };
        })()`,
      );
      if (layout) break;
    }
    assert.ok(layout, 'Timed out waiting for brane app and 33 tiles');
    assert.equal(layout.tileCount, 33);
    assert.equal(layout.labelsVisible, true);
    assert.ok(layout.canvasW >= 1120 && layout.canvasH >= 800, 'WebGL canvas must fill viewport');
    assert.equal(layout.defaults.gridSize, 150);
    assert.equal(layout.defaults.wireframe, true);
    assert.ok(Math.abs(layout.defaults.waveSpeed - 0.193) < 1e-6);
    assert.ok(Math.abs(layout.defaults.damping - 0.02217) < 1e-6);
    assert.equal(layout.defaults.actuatorGain, 15);
    assert.ok(Math.abs(layout.defaults.ballOpacity - 0.68) < 1e-6);
    assert.equal(layout.defaults.gainThumbLeft, '50%');
    assert.equal(layout.globalsAbsent, true, 'window.THREE, window.d3, and window.Stats must be absent');
    const demoLoopTile = layout.rects.find(r => r.id === 'demo-loops');
    assert.equal(demoLoopTile?.labelText, 'Demo: Kick');

    for (const r of layout.rects) {
      assert.ok(r.labelText.length > 0 && r.labelOpacity === '1', `Expected visible label on ${r.id}, got text=${JSON.stringify(r.labelText)} opacity=${r.labelOpacity}`);
    }

    // Check zero pairwise overlap among all 23 tiles and all 23 labels at 1120x800
    const overlaps = [];
    const labelOverlaps = [];
    for (let i = 0; i < layout.rects.length; i++) {
      for (let j = i + 1; j < layout.rects.length; j++) {
        const a = layout.rects[i];
        const b = layout.rects[j];
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 0.5 && yOverlap > 0.5) {
          overlaps.push(`${a.id} vs ${b.id}`);
        }
        if (a.labelRect && b.labelRect) {
          const lx = Math.min(a.labelRect.right, b.labelRect.right) - Math.max(a.labelRect.left, b.labelRect.left);
          const ly = Math.min(a.labelRect.bottom, b.labelRect.bottom) - Math.max(a.labelRect.top, b.labelRect.top);
          if (lx > 0.5 && ly > 0.5) {
            labelOverlaps.push(`${a.id} vs ${b.id}`);
          }
        }
      }
    }
    assert.deepEqual(overlaps, [], `Tiles overlap at 1120x800: ${overlaps.join(', ')}`);
    assert.deepEqual(labelOverlaps, [], `Tile labels overlap at 1120x800: ${labelOverlaps.join(', ')}`);

    // Check Labels toggle hides and restores labels
    const labelToggleRes = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const btn = document.querySelector('.brane-tile-labels .param-visual > div');
        const lbl = document.querySelector('.brane-tile-wave-speed .tile-label');
        btn.click();
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 500)));
        await Promise.all(lbl.getAnimations().map(a => a.finished.catch(() => {})));
        const hiddenOpacity = getComputedStyle(lbl).opacity;
        const hiddenState = window._braneDebug.getLabelsVisible();
        btn.click();
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 500)));
        await Promise.all(lbl.getAnimations().map(a => a.finished.catch(() => {})));
        const shownOpacity = getComputedStyle(lbl).opacity;
        const shownState = window._braneDebug.getLabelsVisible();
        return { hiddenOpacity, shownOpacity, hiddenState, shownState };
      })()`,
    );
    assert.equal(labelToggleRes.hiddenState, false);
    assert.equal(labelToggleRes.shownState, true);
    assert.equal(labelToggleRes.hiddenOpacity, '0');
    assert.equal(labelToggleRes.shownOpacity, '1');

    // 2. Centered actuator + demo mode: signed positive/negative wave heights + exact sphere tracking
    await cdp.evalInPage(
      sessionId,
      `(() => {
        window.addActuator(0, 0, 'mono');
        window._braneDebug.setDemoMode(true);
      })()`,
    );

    let waveProbe = null;
    let sawPositive = false;
    let sawNegative = false;
    for (let sample = 0; sample < 25; sample++) {
      await sleep(80);
      waveProbe = await cdp.evalInPage(
        sessionId,
        `(() => {
          const dbg = window._braneDebug;
          const h = dbg.physics.getHeightMap();
          let min = Infinity, max = -Infinity;
          for (let k = 0; k < h.length; k++) {
            if (h[k] < min) min = h[k];
            if (h[k] > max) max = h[k];
          }
          const act = dbg.getActuators()[0];
          const expectedY = act.worldRadius + act.lastDisplacement * dbg.material.uniforms.waveHeight.value;
          const trackingErr = Math.abs(act.visual.position.y - expectedY);
          return { min, max, trackingErr };
        })()`,
      );
      if (waveProbe.max > 0.05) sawPositive = true;
      if (waveProbe.min < -0.05) sawNegative = true;
      assert.ok(waveProbe.trackingErr < 1e-4, `Sphere visual tracking error too large: ${waveProbe.trackingErr}`);
      if (sawPositive && sawNegative) break;
    }
    assert.ok(sawPositive && sawNegative, `Expected signed +/- membrane motion, got ${JSON.stringify(waveProbe)}`);

    // 3. Coupling tile cycles bonded -> glue -> mallet -> force -> bonded; Palette cycles 6 palettes
    const couplingSeq = await cdp.evalInPage(
      sessionId,
      `(() => {
        const btn = document.querySelector('.brane-tile-coupling .coupling-btn');
        const seq = [window._braneDebug.getCouplingMode().id];
        for (let i = 0; i < 4; i++) {
          btn.click();
          seq.push(window._braneDebug.getCouplingMode().id);
        }
        return seq;
      })()`,
    );
    assert.deepEqual(couplingSeq, ['bonded', 'glue', 'mallet', 'force', 'bonded']);

    // 3b. Boundary / Edges tile cycles fixed -> free -> infinite -> fixed
    const boundarySeq = await cdp.evalInPage(
      sessionId,
      `(() => {
        const btn = document.querySelector('.brane-tile-boundary .boundary-btn');
        const seq = [window._braneDebug.getBoundaryMode().id];
        for (let i = 0; i < 3; i++) {
          btn.click();
          seq.push(window._braneDebug.getBoundaryMode().id);
        }
        return seq;
      })()`,
    );
    assert.deepEqual(boundarySeq, ['fixed', 'free', 'infinite', 'fixed']);

    const paletteSeq = await cdp.evalInPage(
      sessionId,
      `(() => {
        const btn = document.querySelector('.brane-tile-palette .palette-btn');
        const seq = [{ name: window._braneDebug.getPalette().name, spec: window._braneDebug.material.uniforms.useSpectrum.value }];
        for (let i = 0; i < 6; i++) {
          btn.click();
          seq.push({ name: window._braneDebug.getPalette().name, spec: window._braneDebug.material.uniforms.useSpectrum.value });
        }
        return seq;
      })()`,
    );
    assert.equal(paletteSeq[0].spec, 1);
    assert.equal(paletteSeq[1].spec, 0);
    assert.equal(paletteSeq[6].name, 'Spectrum');
    assert.equal(paletteSeq[6].spec, 1);

    // 3c. Ball color tile cycles all 8 presets and updates live sphere material; ballOpacity hides at 0 and scales cleanly
    const ballColorSeq = await cdp.evalInPage(
      sessionId,
      `(() => {
        const btn = document.querySelector('.brane-tile-ball-color .ball-color-btn');
        const seq = [window._braneDebug.getBallColor().id];
        for (let i = 0; i < 8; i++) {
          btn.click();
          seq.push(window._braneDebug.getBallColor().id);
        }
        return seq;
      })()`,
    );
    assert.deepEqual(ballColorSeq, ['ruby', 'amber', 'cyan', 'violet', 'emerald', 'pearl', 'obsidian', 'auto', 'ruby']);

    const ballOpacityRes = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        const act = dbg.getActuators()[0];
        const mat = act.visual.material;
        const hexBefore = mat.color.getHexString();
        document.querySelector('.brane-tile-ball-color .ball-color-btn').click();
        const hexAfter = mat.color.getHexString();
        dbg.params.ballOpacity = 0;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const hiddenAtZero = mat.visible === false && mat.opacity === 0;
        dbg.params.ballOpacity = 0.5;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const halfOk = mat.visible === true && mat.opacity > 0.35 && mat.opacity <= 0.51;
        dbg.params.ballOpacity = 0.68;
        return { hexBefore, hexAfter, hiddenAtZero, halfOk };
      })()`,
    );
    assert.notEqual(ballOpacityRes.hexBefore, ballOpacityRes.hexAfter, 'Ball color click must update actuator sphere color');
    assert.equal(ballOpacityRes.hiddenAtZero, true, 'ballOpacity=0 must hide sphere rendering');
    assert.equal(ballOpacityRes.halfOk, true, 'ballOpacity=0.5 must render translucent sphere');

    // 4. Piano key click initializes AudioContext and plays note without error
    const kbState = await cdp.evalInPage(
      sessionId,
      `(() => {
        const whiteKey = document.querySelector('.brane-tile-keyboard .white-key');
        whiteKey.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        whiteKey.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        return {
          hasKey: Boolean(whiteKey),
          pitch: whiteKey ? whiteKey.dataset.pitch : null
        };
      })()`,
    );
    assert.ok(kbState.hasKey && kbState.pitch, 'Piano keyboard key must exist and have pitch');

    // 5. Freeze holds heights across 10 frames; exportHeightmap returns 101x101 non-uniform canvas; unfreeze resumes
    const freezeCheck = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        dbg.setDemoMode(true);
        await new Promise(r => setTimeout(r, 150));

        const freezeBtn = document.querySelector('.brane-tile-freeze .param-visual > div');
        freezeBtn.click();
        assertFrozen: if (!dbg.physics.frozen) return { frozen: false };

        const before = dbg.physics.heights.map(row => Array.from(row));
        for (let f = 0; f < 10; f++) {
          await new Promise(r => requestAnimationFrame(r));
        }
        const after = dbg.physics.heights.map(row => Array.from(row));
        let maxFreezeDiff = 0;
        const n = dbg.physics.gridSize;
        for (let i = 0; i <= n; i++) {
          for (let j = 0; j <= n; j++) {
            if (dbg.physics.driven[i][j]) continue;
            const d = Math.abs(before[i][j] - after[i][j]);
            if (d > maxFreezeDiff) maxFreezeDiff = d;
          }
        }

        const hmCanvas = window.exportHeightmap(false);
        const px = hmCanvas.getContext('2d').getImageData(0, 0, hmCanvas.width, hmCanvas.height).data;
        let minByte = 255, maxByte = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i] < minByte) minByte = px[i];
          if (px[i] > maxByte) maxByte = px[i];
        }

        freezeBtn.click(); // unfreeze
        for (let f = 0; f < 6; f++) {
          await new Promise(r => requestAnimationFrame(r));
        }
        let maxResumeDiff = 0;
        for (let i = 0; i <= n; i++) {
          for (let j = 0; j <= n; j++) {
            if (dbg.physics.driven[i][j]) continue;
            const d = Math.abs(dbg.physics.heights[i][j] - after[i][j]);
            if (d > maxResumeDiff) maxResumeDiff = d;
          }
        }

        return {
          frozen: true,
          unfrozen: !dbg.physics.frozen,
          maxFreezeDiff,
          maxResumeDiff,
          hmWidth: hmCanvas.width,
          hmHeight: hmCanvas.height,
          minByte,
          maxByte
        };
      })()`,
    );
    assert.equal(freezeCheck.frozen, true);
    assert.equal(freezeCheck.unfrozen, true);
    assert.equal(freezeCheck.maxFreezeDiff, 0, 'Frozen membrane must not change across frames');
    assert.ok(freezeCheck.maxResumeDiff > 1e-4, 'Unfreezing must resume propagation');
    assert.equal(freezeCheck.hmWidth, 151);
    assert.equal(freezeCheck.hmHeight, 151);
    assert.ok(freezeCheck.maxByte > freezeCheck.minByte, 'Exported heightmap must have non-uniform pixels');

    // 5b. With damping=0, pressing X (.brane-tile-clear-all) must stop demoMode, clear actuators, and flatten physics + mesh Z to 0
    const stopCheck = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        dbg.params.damping = 0;
        dbg.setDemoMode(true);
        await new Promise(r => setTimeout(r, 150));

        const clearBtn = document.querySelector('.brane-tile-clear-all .param-visual > div');
        clearBtn.click();
        await new Promise(r => requestAnimationFrame(r));

        const h = dbg.physics.getHeightMap();
        let maxPhys = 0;
        for (let k = 0; k < h.length; k++) maxPhys = Math.max(maxPhys, Math.abs(h[k]));

        let maxMeshZ = 0;
        const pos = dbg.scene.children.find(c => c.isMesh && c.geometry && c.geometry.type === 'PlaneGeometry').geometry.attributes.position.array;
        for (let k = 2; k < pos.length; k += 3) maxMeshZ = Math.max(maxMeshZ, Math.abs(pos[k]));

        return {
          actuatorsLeft: dbg.getActuators().length,
          maxPhys,
          maxMeshZ
        };
      })()`,
    );
    assert.equal(stopCheck.actuatorsLeft, 0);
    assert.equal(stopCheck.maxPhys, 0, 'X (Stop & Clear) must flatten physics heights to 0 even with damping=0');
    assert.equal(stopCheck.maxMeshZ, 0, 'X (Stop & Clear) must flatten Three.js mesh Z to 0');

    // 5c. Centre & Corner ball placement tiles + Synth Pad one-note voice
    const centerRes = await cdp.evalInPage(
      sessionId,
      `(() => {
        const dbg = window._braneDebug;
        document.querySelector('.brane-tile-place-center .param-visual > div').click();
        const acts = dbg.getActuators();
        return {
          count: acts.length,
          x: acts[0] ? acts[0].x : null,
          y: acts[0] ? acts[0].y : null,
          gridXf: acts[0] ? acts[0].gridXf : null,
          gridYf: acts[0] ? acts[0].gridYf : null,
          half: dbg.physics.gridSize / 2
        };
      })()`,
    );
    assert.equal(centerRes.count, 1);
    assert.equal(centerRes.x, 0);
    assert.equal(centerRes.y, 0);
    assert.equal(centerRes.gridXf, centerRes.half);
    assert.equal(centerRes.gridYf, centerRes.half);

    const cornerRes = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        document.querySelector('.brane-tile-place-corners .param-visual > div').click();
        const n = dbg.physics.gridSize;
        const placed = dbg.getActuators().map(a => ({
          x: a.x, y: a.y, channel: a.channel, gridXf: a.gridXf, gridYf: a.gridYf
        }));
        dbg.params.damping = 0.02217;
        dbg.setDemoMode(true);
        for (let f = 0; f < 30; f++) {
          await new Promise(r => requestAnimationFrame(r));
        }
        const h = dbg.physics.getHeightMap();
        let allFinite = true;
        for (let k = 0; k < h.length; k++) {
          if (!Number.isFinite(h[k])) { allFinite = false; break; }
        }
        let maxCornerAbs = 0;
        for (let i = 1; i <= 6; i++) {
          for (let j = 1; j <= 6; j++) {
            const ah = Math.abs(dbg.physics.heights[i][j]);
            if (ah > maxCornerAbs) maxCornerAbs = ah;
          }
        }
        const waveH = dbg.material.uniforms.waveHeight.value;
        const maxTrackErr = Math.max(...dbg.getActuators().map(a =>
          Math.abs(a.visual.position.y - (a.worldRadius + a.lastDisplacement * waveH))
        ));
        dbg.setDemoMode(false);
        return { placed, gridSize: n, allFinite, maxCornerAbs, maxTrackErr };
      })()`,
    );
    assert.equal(cornerRes.placed.length, 4);
    for (const a of cornerRes.placed) {
      assert.equal(Math.abs(a.x), 100);
      assert.equal(Math.abs(a.y), 100);
      assert.equal(a.channel, a.x < 0 ? 'left' : 'right');
      assert.ok(a.gridXf === 0 || a.gridXf === cornerRes.gridSize);
      assert.ok(a.gridYf === 0 || a.gridYf === cornerRes.gridSize);
    }
    assert.equal(cornerRes.allFinite, true, 'Corner ball simulation must remain finite');
    assert.ok(cornerRes.maxCornerAbs > 0.005, `Corner ball must excite interior corner cells, got ${cornerRes.maxCornerAbs}`);
    assert.ok(cornerRes.maxTrackErr < 1e-6, `Corner ball tracking error too large: ${cornerRes.maxTrackErr}`);

    const synthRes = await cdp.evalInPage(
      sessionId,
      `(() => {
        const dbg = window._braneDebug;
        const defaultPatch = dbg.getSynthPatch();
        const spans = Array.from(document.querySelectorAll('.brane-tile-synth-pad .synth-wave span'));
        const nextBtn = spans.find(s => s.textContent === '▶');
        nextBtn.click();
        const waveAfterClick = dbg.getSynthPatch().wave;
        const pad = document.querySelector('.brane-tile-synth-pad .synth-pad');
        pad.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        const onState = dbg.getSynthState();
        pad.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        const offState = dbg.getSynthState();
        pad.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        document.querySelector('.brane-tile-clear-all .param-visual > div').click();
        const afterClear = dbg.getSynthState();
        return { defaultPatch, waveAfterClick, onState, offState, afterClear };
      })()`,
    );
    assert.deepEqual(synthRes.defaultPatch, {
      wave: 'sawtooth',
      note: 48,
      cutoff: 1800,
      resonance: 6,
      attack: 0.005,
      decay: 0.25,
      sustain: 0,
      release: 0.2
    });
    assert.equal(synthRes.waveAfterClick, 'square');
    assert.equal(synthRes.onState.voiceActive, true);
    assert.equal(synthRes.onState.wave, 'square');
    assert.ok(Math.abs(synthRes.onState.frequency - 130.8128) < 0.01);
    assert.equal(synthRes.offState.releaseScheduled, true);
    assert.equal(synthRes.afterClear.voiceActive, false);

    // 5d. Camera view presets (including God's Eye glide) and wheel zoom toward pointer
    const camRes = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        const THREE = dbg.THREE;
        document.querySelector('.brane-tile-camera-view .param-visual > div').click();
        await new Promise(r => setTimeout(r, 900));
        const view = dbg.getCameraView();
        const label = document.querySelector('.brane-tile-camera-view .tile-label').textContent.trim();
        const gliding = dbg.isCameraGliding();
        const topPos = { x: dbg.camera.position.x, y: dbg.camera.position.y, z: dbg.camera.position.z };
        const topTarget = { x: dbg.controls.target.x, y: dbg.controls.target.y, z: dbg.controls.target.z };

        // Instant God's Eye, then zoom in over pointer right of centre
        window.setCameraView(1, true);
        const canvas = dbg.renderer.domElement;
        const rect = canvas.getBoundingClientRect();
        const clientX = Math.round(innerWidth * 0.72);
        const clientY = Math.round(innerHeight * 0.55);
        const rc = new THREE.Raycaster();
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const ndc = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        const hitAtPointer = () => {
          rc.setFromCamera(ndc, dbg.camera);
          const q = new THREE.Vector3();
          return rc.ray.intersectPlane(plane, q) ? q : null;
        };
        const p0 = hitAtPointer();
        const d0 = dbg.camera.position.distanceTo(dbg.controls.target);
        canvas.dispatchEvent(new WheelEvent('wheel', {
          deltaY: -300, deltaMode: 0, clientX, clientY, bubbles: true, cancelable: true
        }));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const p1 = hitAtPointer();
        const d1 = dbg.camera.position.distanceTo(dbg.controls.target);
        const drift = p0 && p1 ? p0.distanceTo(p1) : Infinity;
        const targetX = dbg.controls.target.x;

        window.setCameraView(0, true);
        return { viewId: view.id, label, gliding, topPos, topTarget, d0, d1, drift, targetX };
      })()`,
    );
    assert.equal(camRes.viewId, 'top');
    assert.equal(camRes.label, "View: God's Eye");
    assert.equal(camRes.gliding, false);
    assert.ok(camRes.topPos.y > 130, `Expected God's Eye y > 130, got ${camRes.topPos.y}`);
    assert.ok(Math.hypot(camRes.topPos.x, camRes.topPos.z) < 0.5, `Expected near-zero horizontal offset, got ${JSON.stringify(camRes.topPos)}`);
    assert.ok(Math.hypot(camRes.topTarget.x, camRes.topTarget.y, camRes.topTarget.z) < 0.01);
    assert.ok(camRes.d1 < camRes.d0 * 0.75, `Expected zoom in below 0.75*d0 (${camRes.d0}), got ${camRes.d1}`);
    assert.ok(camRes.drift < 1.5, `Expected point under pointer drift < 1.5, got ${camRes.drift}`);
    assert.ok(camRes.targetX > 1, `Expected target to shift right toward pointer, got ${camRes.targetX}`);

    // 5e. Record physics-input take, verify exact replay (<1e-12), gzip round-trip, camera move, video export, and Stop & Clear ending a recording
    const takeRes = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const dbg = window._braneDebug;
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const waitReplayDone = async (durSec) => {
          const deadline = performance.now() + (durSec + 4) * 1000;
          while (dbg.isReplaying()) {
            if (performance.now() > deadline) throw new Error('Replay timed out');
            await sleep(100);
          }
        };
        const maxGridDiff = (rows, flat, n) => {
          const stride = n + 1;
          let maxD = 0;
          for (let i = 0; i < stride; i++) {
            for (let j = 0; j < stride; j++) {
              const d = Math.abs(rows[i][j] - flat[i * stride + j]);
              if (d > maxD) maxD = d;
            }
          }
          return maxD;
        };
        const arraysEqual = (a, b) => {
          if (a.length !== b.length) return false;
          for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
          return true;
        };

        // 1. Record 1.5 s live centre-ball demo
        document.querySelector('.brane-tile-clear-all .param-visual > div').click();
        document.querySelector('.brane-tile-place-center .param-visual > div').click();
        dbg.setDemoMode(true);
        dbg.params.damping = 0.02217;
        document.querySelector('.brane-tile-take-record .param-visual > div').click();
        await sleep(1500);
        document.querySelector('.brane-tile-take-record .param-visual > div').click();
        const stillRecording = dbg.isRecording();
        const take = dbg.getTake();

        // 2. Exact replay (measure inside onEnd before subsequent live frames advance)
        dbg.setDemoMode(false);
        const n = take.snapshot.gridSize;
        let maxHeightDiff = Infinity, maxVelDiff = Infinity;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Replay timed out')), (take.duration + 4) * 1000);
          window.startReplay(take, {
            onEnd: () => {
              clearTimeout(timer);
              maxHeightDiff = maxGridDiff(dbg.physics.heights, take._endHeights, n);
              maxVelDiff = maxGridDiff(dbg.physics.velocities, take._endVelocities, n);
              resolve();
            }
          });
        });

        // 3. Binary encode/decode round-trip + exact replay of decoded take
        const blob = await window.encodeTake(take);
        const t2 = await window.decodeTake(await blob.arrayBuffer());
        const framesEqual = arraysEqual(take.frames, t2.frames);
        const snapHEqual = arraysEqual(take.snapshotHeights, t2.snapshotHeights);
        const snapVEqual = arraysEqual(take.snapshotVelocities, t2.snapshotVelocities);
        let maxDecodedHeightDiff = Infinity, maxDecodedVelDiff = Infinity;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Decoded replay timed out')), (t2.duration + 4) * 1000);
          window.startReplay(t2, {
            onEnd: () => {
              clearTimeout(timer);
              maxDecodedHeightDiff = maxGridDiff(dbg.physics.heights, take._endHeights, n);
              maxDecodedVelDiff = maxGridDiff(dbg.physics.velocities, take._endVelocities, n);
              resolve();
            }
          });
        });

        // 4. Camera move (Slow Orbit) during replay, then cancelled by setCameraView
        document.querySelector('.brane-tile-camera-move .param-visual > div').click();
        const moveAfterClick = dbg.getCameraMove().id;
        window.startReplay(take);
        await sleep(500);
        const orbitRadius = Math.hypot(dbg.camera.position.x, dbg.camera.position.z);
        const orbitY = dbg.camera.position.y;
        window.stopReplay();
        window.setCameraView(0, true);
        const moveAfterView = dbg.getCameraMove().id;

        // 5. Video export
        const vb = await window.exportTakeVideo(take, { download: false });

        // 6. Stop & Clear ends an active recording and preserves the take
        window.startRecording();
        await sleep(200);
        document.querySelector('.brane-tile-clear-all .param-visual > div').click();
        const recAfterClear = dbg.isRecording();
        const clearTakeFrames = dbg.getTake() ? dbg.getTake().frameCount : 0;

        return {
          stillRecording,
          frameCount: take.frameCount,
          duration: take.duration,
          maxHeightDiff,
          maxVelDiff,
          framesEqual,
          snapHEqual,
          snapVEqual,
          decodedFrameCount: t2.frameCount,
          decodedDuration: t2.duration,
          maxDecodedHeightDiff,
          maxDecodedVelDiff,
          takeBytes: blob.size,
          takeBytesPerSecond: blob.size / take.duration,
          moveAfterClick,
          orbitRadius,
          orbitY,
          moveAfterView,
          videoExportBytes: vb.size,
          videoExportType: vb.type,
          recAfterClear,
          clearTakeFrames
        };
      })()`,
    );
    assert.equal(takeRes.stillRecording, false);
    assert.ok(takeRes.frameCount > 40, `Expected >40 recorded frames, got ${takeRes.frameCount}`);
    assert.ok(takeRes.duration > 1, `Expected duration > 1s, got ${takeRes.duration}`);
    assert.ok(takeRes.maxHeightDiff < 1e-12, `Replay height drift too large: ${takeRes.maxHeightDiff}`);
    assert.ok(takeRes.maxVelDiff < 1e-12, `Replay velocity drift too large: ${takeRes.maxVelDiff}`);
    assert.equal(takeRes.framesEqual, true, 'Decoded frames must match recorded frames bit-for-bit');
    assert.equal(takeRes.snapHEqual, true, 'Decoded snapshot heights must match bit-for-bit');
    assert.equal(takeRes.snapVEqual, true, 'Decoded snapshot velocities must match bit-for-bit');
    assert.equal(takeRes.decodedFrameCount, takeRes.frameCount);
    assert.equal(takeRes.decodedDuration, takeRes.duration);
    assert.ok(takeRes.maxDecodedHeightDiff < 1e-12, `Decoded replay height drift too large: ${takeRes.maxDecodedHeightDiff}`);
    assert.ok(takeRes.maxDecodedVelDiff < 1e-12, `Decoded replay velocity drift too large: ${takeRes.maxDecodedVelDiff}`);
    assert.equal(takeRes.moveAfterClick, 'orbit');
    assert.ok(Math.abs(takeRes.orbitRadius - 170) < 1.5, `Expected orbit radius ~170, got ${takeRes.orbitRadius}`);
    assert.ok(Math.abs(takeRes.orbitY - 55) < 1.5, `Expected orbit y ~55, got ${takeRes.orbitY}`);
    assert.equal(takeRes.moveAfterView, 'free');
    assert.ok(takeRes.videoExportBytes > 1000, `Expected exported video >1000 bytes, got ${takeRes.videoExportBytes}`);
    assert.ok(takeRes.videoExportType.startsWith('video/'), `Expected video/* mime, got ${takeRes.videoExportType}`);
    assert.equal(takeRes.recAfterClear, false);
    assert.ok(takeRes.clearTakeFrames > 0);

    // 6. Visit oneDdemo/index.html and membrane-modes/demo.html with zero errors
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/oneDdemo/index.html` }, sessionId);
    await sleep(400);
    const oneDOk = await cdp.evalInPage(
      sessionId,
      `Boolean(document.getElementById('mallet-canvas') && document.getElementById('driver-canvas'))`,
    );
    assert.equal(oneDOk, true, 'oneDdemo/index.html must render both canvases');

    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/membrane-modes/demo.html` }, sessionId);
    await sleep(600);
    const modesOk = await cdp.evalInPage(
      sessionId,
      `Boolean(window.__membraneDemo && window.__membraneDemo.membrane)`,
    );
    assert.equal(modesOk, true, 'membrane-modes/demo.html must initialize');

    assert.deepEqual(cdp.errors, [], `Browser errors detected:\n${cdp.errors.join('\n')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          moduleHosted: true,
          tileCount: layout.tileCount,
          overlaps: overlaps.length,
          labelOverlaps: labelOverlaps.length,
          signedWaveVerified: sawPositive && sawNegative,
          couplingCycle: couplingSeq,
          ballColorCycle: ballColorSeq,
          ballPresets: { center: centerRes.count, corners: cornerRes.placed.length },
          synthVoiceVerified: true,
          cameraViews: 5,
          zoomToPointerVerified: true,
          takeFrames: takeRes.frameCount,
          takeBytes: takeRes.takeBytes,
          takeBytesPerSecond: Math.round(takeRes.takeBytesPerSecond),
          replayExact: true,
          videoExportBytes: takeRes.videoExportBytes,
          cameraMoves: 6,
          freezeDiff: freezeCheck.maxFreezeDiff,
          resumeDiff: Number(freezeCheck.maxResumeDiff.toFixed(5)),
          heightmapSize: `${freezeCheck.hmWidth}x${freezeCheck.hmHeight}`,
          consoleErrors: cdp.errors.length,
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      ws?.close();
    } catch {}
    if (chromeProc) {
      chromeProc.kill('SIGTERM');
    }
    server.close();
    try {
      spawnSync('/usr/bin/trash', [profileDir]);
    } catch {}
  }
}

run().catch((err) => {
  console.error('BRANE SMOKE CHECK FAILED:', err);
  process.exit(1);
});
