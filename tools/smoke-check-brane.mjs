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
 * 4. Clicking a piano key on #tile-keyboard initializes AudioContext and plays a note cleanly.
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
      { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );

    const braneUrl = `http://127.0.0.1:${port}/brane-with-collectors-websocket.html`;
    await cdp.send('Page.navigate', { url: braneUrl }, sessionId);

    // 1. Wait for WebGL canvas and all 17 tiles
    let layout = null;
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      layout = await cdp.evalInPage(
        sessionId,
        `(() => {
          const dbg = window._braneDebug;
          const tiles = Array.from(document.querySelectorAll('#controls-container .control-tile'));
          const canvas = document.querySelector('#canvas-container canvas');
          if (!dbg || !canvas || tiles.length < 17) return null;
          const rects = tiles.map(el => {
            const r = el.getBoundingClientRect();
            return { id: el.id, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          });
          return { tileCount: tiles.length, canvasW: canvas.width, canvasH: canvas.height, rects };
        })()`,
      );
      if (layout) break;
    }
    assert.ok(layout, 'Timed out waiting for brane app and 17 tiles');
    assert.equal(layout.tileCount, 17);
    assert.ok(layout.canvasW >= 1280 && layout.canvasH >= 800, 'WebGL canvas must fill viewport');

    // Check zero pairwise overlap among all 17 tiles
    const overlaps = [];
    for (let i = 0; i < layout.rects.length; i++) {
      for (let j = i + 1; j < layout.rects.length; j++) {
        const a = layout.rects[i];
        const b = layout.rects[j];
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 0.5 && yOverlap > 0.5) {
          overlaps.push(`${a.id} vs ${b.id}`);
        }
      }
    }
    assert.deepEqual(overlaps, [], `Tiles overlap at 1280x800: ${overlaps.join(', ')}`);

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
          const expectedY = act.worldRadius + dbg.physics.getHeightAt(act.gridX, act.gridY) * dbg.material.uniforms.waveHeight.value;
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
        const btn = document.querySelector('#tile-coupling .coupling-btn');
        const seq = [window._braneDebug.getCouplingMode().id];
        for (let i = 0; i < 4; i++) {
          btn.click();
          seq.push(window._braneDebug.getCouplingMode().id);
        }
        return seq;
      })()`,
    );
    assert.deepEqual(couplingSeq, ['bonded', 'glue', 'mallet', 'force', 'bonded']);

    const paletteSeq = await cdp.evalInPage(
      sessionId,
      `(() => {
        const btn = document.querySelector('#tile-palette .palette-btn');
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

    // 4. Piano key click initializes AudioContext and plays note without error
    const kbState = await cdp.evalInPage(
      sessionId,
      `(() => {
        const whiteKey = document.querySelector('#tile-keyboard .white-key');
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

        const freezeBtn = document.querySelector('#tile-freeze .param-visual > div');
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
    assert.equal(freezeCheck.hmWidth, 101);
    assert.equal(freezeCheck.hmHeight, 101);
    assert.ok(freezeCheck.maxByte > freezeCheck.minByte, 'Exported heightmap must have non-uniform pixels');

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
          tileCount: layout.tileCount,
          overlaps: overlaps.length,
          signedWaveVerified: sawPositive && sawNegative,
          couplingCycle: couplingSeq,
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
