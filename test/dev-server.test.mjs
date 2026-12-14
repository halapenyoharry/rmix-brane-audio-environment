import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDevServer, parseRange } from '../tools/dev-server.mjs';

function startServer(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rmix-dev-server-'));
  fs.writeFileSync(path.join(root, 'loop.wav'), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  fs.mkdirSync(path.join(root, 'page'));
  fs.writeFileSync(path.join(root, 'page', 'index.html'), '<!doctype html><p>hi</p>');
  fs.writeFileSync(path.join(os.tmpdir(), 'rmix-dev-server-outside.txt'), 'secret');
  const server = createDevServer({ root });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
      t.after(() => {
        server.close();
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(path.join(os.tmpdir(), 'rmix-dev-server-outside.txt'), { force: true });
      });
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

test('parseRange handles open, closed, suffix and unsatisfiable ranges', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=990-5000', 1000), { start: 990, end: 999 });
  assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(parseRange('bytes=0-1,5-9', 1000), null);
  assert.equal(parseRange('items=0-1', 1000), null);
});

test('dev server answers byte ranges with 206 and the exact bytes', async (t) => {
  const base = await startServer(t);
  const res = await fetch(`${base}/loop.wav`, { headers: { Range: 'bytes=10-19' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 10-19/1000');
  assert.equal(res.headers.get('content-type'), 'audio/wav');
  const body = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...body], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
});

test('dev server sends whole files with accept-ranges and no-cache, and 416 past the end', async (t) => {
  const base = await startServer(t);
  const whole = await fetch(`${base}/loop.wav`);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('cache-control'), 'no-cache');
  assert.equal((await whole.arrayBuffer()).byteLength, 1000);

  const past = await fetch(`${base}/loop.wav`, { headers: { Range: 'bytes=2000-' } });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), 'bytes */1000');
});

test('dev server serves folder index pages and refuses paths outside its folder', async (t) => {
  const base = await startServer(t);
  const page = await fetch(`${base}/page/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /hi/);

  const outside = await fetch(`${base}/..%2Frmix-dev-server-outside.txt`);
  assert.ok(outside.status === 403 || outside.status === 404, `got ${outside.status}`);
});
