#!/usr/bin/env node
/**
 * Static dev server for rmix-brane-audio-environment.
 *
 * Replaces `python3 -m http.server` for looking at the folder from a phone:
 * - answers byte-range requests (206 Partial Content), which browsers need to
 *   seek inside audio and which Safari on iPhone relies on to play media;
 * - sends Cache-Control: no-cache, so a phone revalidates and always gets the
 *   latest dev files instead of copies it saved earlier.
 *
 * Usage: node tools/dev-server.mjs [--host 0.0.0.0] [--port 48001] [--root <folder>]
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.sf2': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Parse a single `bytes=` range against a file size.
 *
 * @param {string} header
 * @param {number} size
 * @returns {{ start: number, end: number } | 'unsatisfiable' | null} null when the header should be ignored
 */
export function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return null;
  let start;
  let end;
  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

/**
 * @param {{ root: string }} options
 * @returns {http.Server}
 */
export function createDevServer({ root }) {
  const resolvedRoot = path.resolve(root);

  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }

    let filePath = path.resolve(resolvedRoot, '.' + pathname);
    if (filePath !== resolvedRoot && !filePath.startsWith(resolvedRoot + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }

    let stat;
    try {
      stat = await fsp.stat(filePath);
      if (stat.isDirectory()) {
        if (!pathname.endsWith('/')) {
          res.writeHead(301, { Location: pathname + '/' });
          res.end();
          return;
        }
        filePath = path.join(filePath, 'index.html');
        stat = await fsp.stat(filePath);
      }
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end('Not found\n');
      return;
    }
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }

    const size = stat.size;
    const baseHeaders = {
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      'Last-Modified': stat.mtime.toUTCString(),
    };

    const rangeHeader = req.headers.range;
    const range = typeof rangeHeader === 'string' ? parseRange(rangeHeader, size) : null;

    if (range === 'unsatisfiable') {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }

    /** @type {{ start: number, end: number }} */
    let span = { start: 0, end: size - 1 };
    if (range) {
      span = range;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${span.start}-${span.end}/${size}`,
        'Content-Length': String(span.end - span.start + 1),
      });
    } else {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': String(size) });
    }

    if (method === 'HEAD' || size === 0) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath, { start: span.start, end: span.end });
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
}

function parseArgs(argv) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const opts = { host: '0.0.0.0', port: 48001, root: repoRoot };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--host' && next) {
      opts.host = next;
      i++;
    } else if (arg === '--port' && next) {
      opts.port = Number(next);
      i++;
    } else if (arg === '--root' && next) {
      opts.root = path.resolve(next);
      i++;
    }
  }
  return opts;
}

function listenUrls(host, port) {
  if (host !== '0.0.0.0') return [`http://${host}:${port}/`];
  const urls = [`http://localhost:${port}/`];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) urls.push(`http://${addr.address}:${port}/`);
    }
  }
  return urls;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { host, port, root } = parseArgs(process.argv.slice(2));
  const server = createDevServer({ root });
  server.listen(port, host, () => {
    console.log(`rmix dev server serving ${root}`);
    for (const url of listenUrls(host, port)) console.log(`  ${url}`);
  });
}
