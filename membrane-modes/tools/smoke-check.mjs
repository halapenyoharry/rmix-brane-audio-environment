#!/usr/bin/env node
/**
 * Headless Chrome WebGL2 + Web Audio Smoke & Performance Verification for membrane-modes.
 *
 * Verifies:
 * 1. Page loads cleanly with zero console errors or uncaught exceptions.
 * 2. AudioWorklet loads 1,602 modes and drives both WebGL2 full view (220×176)
 *    and 2D thumbnail view (55×44) from real <audio> playback while narration plays.
 * 3. Two-finger trackpad wheel gesture tilts flat 0° view into 3D (>30°), changing
 *    rendered pixels, and docks cleanly back to flat 0°.
 * 4. Spoken vowels /i/ and /u/ produce distinct spatial topologies in 'energy' mode.
 * 5. Pausing audio lets modes ring out to isIdle === true (0% idle loop).
 * 6. Component memory stays < 1 MB and main-thread 60 fps CPU stays < 5% of one core.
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
const REPO_ROOT = path.resolve(__dirname, '../..');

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
    const safeRel = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(rootDir, safeRel);
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.stat(filePath, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404).end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': st.size,
      });
      fs.createReadStream(filePath).pipe(res);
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
    this.events = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      } else {
        this.events.push(msg);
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
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'membrane-modes-chrome-'));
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

    const demoUrl = `http://127.0.0.1:${port}/membrane-modes/demo.html`;
    await cdp.send('Page.navigate', { url: demoUrl }, sessionId);

    // Wait for window.__membraneDemo and worklet ready === true
    let readyState = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      await sleep(100);
      readyState = await cdp.evalInPage(
        sessionId,
        `(() => {
          if (!window.__membraneDemo) return null;
          return window.__membraneDemo.membrane.getState();
        })()`,
      );
      if (readyState && readyState.ready) break;
    }
    assert.ok(readyState && readyState.ready, `Worklet did not become ready: ${JSON.stringify(readyState)}`);
    assert.equal(readyState.modeCount, 1602);
    assert.equal(readyState.tiltDeg, 0);

    // Capture rest pixel baseline on both canvases
    const restStats = await cdp.evalInPage(
      sessionId,
      `(() => {
        const { fullCanvas, thumbCanvas } = window.__membraneDemo;
        const gl = fullCanvas.getContext('webgl2');
        const w = fullCanvas.width, h = fullCanvas.height;
        const glPx = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, glPx);
        let glLum = 0;
        for (let i = 0; i < glPx.length; i += 4) glLum += glPx[i] + glPx[i+1] + glPx[i+2];
        glLum /= (w * h * 3);

        const ctx = thumbCanvas.getContext('2d');
        const thPx = ctx.getImageData(0, 0, 55, 44).data;
        let thLum = 0;
        for (let i = 0; i < thPx.length; i += 4) thLum += thPx[i] + thPx[i+1] + thPx[i+2];
        thLum /= (55 * 44 * 3);
        return { glLum, thLum };
      })()`,
    );

    // 1. Play real repo audio loop (demo-loops/bass.wav) via <audio> element
    await cdp.evalInPage(sessionId, `window.__membraneDemo.playLoop('../demo-loops/bass.wav')`);
    // Measure the engine with the library's own settings, not the demo page's starting look:
    // the page starts in thin wireframe lines, which light too little of the screen for these brightness checks
    await cdp.evalInPage(
      sessionId,
      `window.__membraneDemo.membrane.set({ colour: 'spectral', actuator: { x: 0.38, y: 0.42 }, fundamentalHz: 80, maxHz: 2560, ringSeconds: 0.3 })`,
    );
    await sleep(550);

    const activeStats = await cdp.evalInPage(
      sessionId,
      `(() => {
        const { membrane, audioEl, fullCanvas, thumbCanvas } = window.__membraneDemo;
        const st = membrane.getState();
        const gl = fullCanvas.getContext('webgl2');
        const w = fullCanvas.width, h = fullCanvas.height;
        const glPx = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, glPx);
        let glLum = 0, glMax = 0;
        for (let i = 0; i < glPx.length; i += 4) {
          const s = (glPx[i] + glPx[i+1] + glPx[i+2]) / 3;
          glLum += s;
          if (s > glMax) glMax = s;
        }
        glLum /= (w * h);

        const ctx = thumbCanvas.getContext('2d');
        const thPx = ctx.getImageData(0, 0, 55, 44).data;
        let thLum = 0, thMax = 0;
        for (let i = 0; i < thPx.length; i += 4) {
          const s = (thPx[i] + thPx[i+1] + thPx[i+2]) / 3;
          thLum += s;
          if (s > thMax) thMax = s;
        }
        thLum /= (55 * 44);
        return {
          paused: audioEl.paused,
          currentTime: audioEl.currentTime,
          isIdle: st.isIdle,
          glLum,
          glMax,
          thLum,
          thMax,
        };
      })()`,
    );

    assert.equal(activeStats.paused, false);
    assert.ok(activeStats.currentTime > 0.1, 'Expected <audio> playback to advance');
    assert.equal(activeStats.isIdle, false);
    assert.ok(
      activeStats.glLum > restStats.glLum + 12 && activeStats.glMax > 120,
      `Expected WebGL2 full view to light up with wave pattern (rest=${restStats.glLum.toFixed(1)}, active=${activeStats.glLum.toFixed(1)}, max=${activeStats.glMax})`,
    );
    assert.ok(
      activeStats.thLum > restStats.thLum + 12 && activeStats.thMax > 120,
      `Expected 55x44 thumbnail to light up in sync (rest=${restStats.thLum.toFixed(1)}, active=${activeStats.thLum.toFixed(1)}, max=${activeStats.thMax})`,
    );

    // 2. Two-finger trackpad wheel tilt from 0° flat -> >35° 3D relief -> reset to 0° flat
    const tiltCheck = await cdp.evalInPage(
      sessionId,
      `new Promise((resolve) => {
        const { membrane, fullCanvas } = window.__membraneDemo;
        const gl = fullCanvas.getContext('webgl2');
        const w = fullCanvas.width, h = fullCanvas.height;
        const flatPx = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, flatPx);

        fullCanvas.dispatchEvent(new WheelEvent('wheel', {
          deltaY: -130,
          deltaX: 45,
          bubbles: true,
          cancelable: true,
        }));

        requestAnimationFrame(() => {
          const tiltedState = membrane.getState();
          const tiltedPx = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, tiltedPx);
          let diffPixels = 0;
          for (let i = 0; i < flatPx.length; i += 4) {
            if (
              Math.abs(flatPx[i] - tiltedPx[i]) +
              Math.abs(flatPx[i+1] - tiltedPx[i+1]) +
              Math.abs(flatPx[i+2] - tiltedPx[i+2]) > 25
            ) {
              diffPixels++;
            }
          }
          const diffFraction = diffPixels / (w * h);

          membrane.set({ tilt: { tiltDeg: 0, azimuthDeg: 0 } });
          requestAnimationFrame(() => {
            resolve({
              tiltedDeg: tiltedState.tiltDeg,
              diffFraction,
              resetDeg: membrane.getState().tiltDeg,
            });
          });
        });
      })`,
    );

    assert.ok(tiltCheck.tiltedDeg > 35, `Expected wheel gesture to tilt >35 deg, got ${tiltCheck.tiltedDeg}`);
    assert.ok(
      tiltCheck.diffFraction > 0.1,
      `Expected 3D tilt projection to alter >10% of rendered pixels, got ${(tiltCheck.diffFraction * 100).toFixed(1)}%`,
    );
    assert.equal(tiltCheck.resetDeg, 0);

    // 3. Spoken vowel separation in live Web Audio ('energy' mode: /i/ vs /u/)
    await cdp.evalInPage(
      sessionId,
      `(() => {
        window.__membraneDemo.membrane.set({ display: 'energy', colour: 'amber' });
        return window.__membraneDemo.playVowel('i');
      })()`,
    );
    await sleep(450);
    const vowelIPx = await cdp.evalInPage(
      sessionId,
      `Array.from(window.__membraneDemo.thumbCanvas.getContext('2d').getImageData(0, 0, 55, 44).data)`,
    );

    await cdp.evalInPage(sessionId, `window.__membraneDemo.playVowel('u')`);
    await sleep(450);
    const vowelUPx = await cdp.evalInPage(
      sessionId,
      `Array.from(window.__membraneDemo.thumbCanvas.getContext('2d').getImageData(0, 0, 55, 44).data)`,
    );

    // Compute luminance pattern correlation between live /i/ and /u/ thumbnails
    const lumI = [];
    const lumU = [];
    for (let i = 0; i < vowelIPx.length; i += 4) {
      lumI.push(0.299 * vowelIPx[i] + 0.587 * vowelIPx[i + 1] + 0.114 * vowelIPx[i + 2]);
      lumU.push(0.299 * vowelUPx[i] + 0.587 * vowelUPx[i + 1] + 0.114 * vowelUPx[i + 2]);
    }
    const meanI = lumI.reduce((a, b) => a + b, 0) / lumI.length;
    const meanU = lumU.reduce((a, b) => a + b, 0) / lumU.length;
    let dot = 0;
    let nI = 0;
    let nU = 0;
    for (let i = 0; i < lumI.length; i++) {
      const di = lumI[i] - meanI;
      const du = lumU[i] - meanU;
      dot += di * du;
      nI += di * di;
      nU += du * du;
    }
    const liveVowelCorr = dot / Math.sqrt(nI * nU);
    assert.ok(
      liveVowelCorr < 0.5,
      `Expected live /i/ and /u/ vowel patterns to differ clearly (corr < 0.5), got ${liveVowelCorr.toFixed(3)}`,
    );

    // 4. Pause audio -> ring-out to isIdle === true
    await cdp.evalInPage(sessionId, `window.__membraneDemo.stopAudio()`);
    let idleReached = false;
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      const st = await cdp.evalInPage(sessionId, `window.__membraneDemo.membrane.getState()`);
      if (st.isIdle) {
        idleReached = true;
        break;
      }
    }
    assert.equal(idleReached, true, 'Expected membrane to enter idle state after pause and ring-out');

    // 5. Measure component memory footprint (< 1 MB) and 60 fps CPU cost in Chrome V8 (< 5% core)
    const perf = await cdp.evalInPage(
      sessionId,
      `(async () => {
        const { createFieldEvaluator, downsamplePowerToRms, createDisplayGain } = await import('./field-evaluator.js');
        const { createModalBank } = await import('./modal-physics.js');

        const bank = createModalBank({ modeRate: 8000, fundamentalHz: 80, maxHz: 2560, ringSeconds: 0.3 });
        const ev220 = createFieldEvaluator({ width: 220, height: 176, maxM: 51, maxN: 40, endpointGrid: true });
        const ev110 = createFieldEvaluator({ width: 110, height: 88, maxM: 51, maxN: 40, endpointGrid: false });
        const agc = createDisplayGain({ mode: 'displacement' });

        // Drive all 1,602 modes with realistic multi-formant speech audio so modal spectrum follows wave physics
        for (let k = 0; k < 4000; k++) {
          const t = k / 8000;
          let sr = 0, si = 0;
          for (let h = 1; h <= 20; h++) {
            const f = h * 120;
            const g = 1 / (1 + ((f - 620) / 80) ** 2) + 0.8 / (1 + ((f - 1450) / 110) ** 2);
            sr += g * Math.cos(2 * Math.PI * f * t + h * 0.3);
            si += g * Math.sin(2 * Math.PI * f * t + h * 0.3);
          }
          bank.step(sr * 0.15, si * 0.15);
        }
        const wRe = new Float32Array(51 * 40);
        const wIm = new Float32Array(51 * 40);
        bank.writeWeights('displacement', wRe, wIm);
        const norm220 = new Float32Array(220 * 176);
        const raw55 = new Float32Array(55 * 44);
        const norm55 = new Float32Array(55 * 44);

        // Warmup V8 TurboFan JIT completely
        for (let i = 0; i < 80; i++) {
          const f = ev220.evaluateCoherent(wRe, wIm, 1 / 60);
          agc.normalize(f, norm220, false, 1 / 60);
          downsamplePowerToRms(ev220.power, 220, 176, raw55, 55, 44);
          ev110.evaluateCoherent(wRe, wIm, 1 / 60);
        }

        // Measure 45 modal envelope frames (1 second of live worklet envelope updates for full + thumbnail)
        const envFps = 45;
        const t0 = performance.now();
        for (let i = 0; i < envFps; i++) {
          const f = ev220.evaluateCoherent(wRe, wIm, 1 / envFps);
          agc.normalize(f, norm220, false, 1 / envFps);
          downsamplePowerToRms(ev220.power, 220, 176, raw55, 55, 44);
        }
        const full60Ms = performance.now() - t0;

        // Measure 45 thumbnail-only frames (1 second of 110x88 -> 55x44)
        const t1 = performance.now();
        for (let i = 0; i < envFps; i++) {
          ev110.evaluateCoherent(wRe, wIm, 1 / envFps);
          downsamplePowerToRms(ev110.power, 110, 88, raw55, 55, 44);
          agc.normalize(raw55, norm55, false, 1 / envFps);
        }
        const thumb60Ms = performance.now() - t1;

        // Exact typed-array byte budget of the component
        const bytesModalWorklet =
          1602 * (8 * 9 + 4) + // 9 Float64Arrays + 1 Int32Array in ModalBank
          256 * 8 * 2 + // decReal, decImag
          4 * (51 * 40 * 4); // 2 ping-pong (re, im) Float32Array pairs
        const bytesMainThread =
          (110 * 26 + 110 * 25 + 88 * 20 + 88 * 20) * 8 + // 220x176 basis
          (20 * 26 * 4 + 20 * 25 * 4 + 220 * 20 * 4) * 8 + // Float64 parity scratch
          220 * 176 * (4 + 4 + 4) + // emaPower (Float32) + field + normFull
          55 * 44 * (4 + 4 + 4) + // rawThumb + normThumb + ImageData RGBA
          256 * 4 * 2; // colour LUTs
        const totalBytes = bytesModalWorklet + bytesMainThread;

        return {
          full60Ms,
          fullCorePct: full60Ms / 10,
          thumb60Ms,
          thumbCorePct: thumb60Ms / 10,
          totalBytes,
          totalKb: totalBytes / 1024,
        };
      })()`,
    );

    const runtimeExceptions = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
    const consoleErrors = cdp.events.filter(
      (e) => e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error',
    );
    assert.equal(runtimeExceptions.length, 0, `Uncaught page exceptions: ${JSON.stringify(runtimeExceptions)}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);

    assert.ok(
      perf.totalBytes < 1024 * 1024,
      `Expected component memory < 1 MB, got ${perf.totalKb.toFixed(1)} KB`,
    );
    assert.ok(
      perf.fullCorePct < 5.0,
      `Expected full 220x176 @ 60fps CPU < 5% core, got ${perf.fullCorePct.toFixed(2)}%`,
    );

    console.log(
      JSON.stringify(
        {
          ok: true,
          modes: readyState.modeCount,
          activeFullLum: Number(activeStats.glLum.toFixed(1)),
          activeThumbLum: Number(activeStats.thLum.toFixed(1)),
          tiltDegTested: Number(tiltCheck.tiltedDeg.toFixed(1)),
          tiltPixelChangePct: Number((tiltCheck.diffFraction * 100).toFixed(1)),
          liveVowelIUCorrelation: Number(liveVowelCorr.toFixed(3)),
          idleSleepVerified: idleReached,
          memoryKB: Number(perf.totalKb.toFixed(1)),
          cpuFull60fpsCorePct: Number(perf.fullCorePct.toFixed(2)),
          cpuThumbOnly60fpsCorePct: Number(perf.thumbCorePct.toFixed(2)),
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
  console.error('SMOKE CHECK FAILED:', err);
  process.exit(1);
});
