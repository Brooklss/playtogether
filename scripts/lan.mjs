/**
 * Same-Wi-Fi play: serves the built game from this computer and passes the
 * players' messages between them, so nothing goes over the internet.
 *
 *   npm run lan            builds the game, then starts this server
 *   node scripts/lan.mjs   starts it on an existing build (dist/)
 *
 * Everyone on the same Wi-Fi opens the address it prints. Pages served from here
 * get `window.__LAN__` and use LanTransport (src/platform/net/lanTransport.ts)
 * instead of the public relays. No dependencies: the WebSocket part is small
 * enough to write by hand.
 *
 * Options: PORT=8080 (environment) or --port 8080; --dist <folder>.
 */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.hdr': 'application/octet-stream', '.wasm': 'application/wasm', '.woff2': 'font/woff2',
  '.ktx2': 'image/ktx2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};
/** Peer ids are this long on the wire (see LanTransport). */
const ID = 10;
const MAX_FRAME = 4 * 1024 * 1024;

/** This computer's address on the local network, as other devices see it. */
export function lanAddress() {
  const found = [];
  for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) found.push(a.address);
  const home = (a) => a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : a.startsWith('169.254.') ? 9 : 5;
  return found.sort((a, b) => home(a) - home(b))[0] ?? 'localhost';
}

/** One WebSocket frame to send (server frames are not masked). */
function frame(opcode, payload) {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, payload]);
}

/**
 * Starts the server. Returns { port, url, close }.
 * `dist` is the folder with the built game; `quiet` leaves the console alone (tests).
 */
export async function startLan({ port = 8080, dist = 'dist', quiet = false } = {}) {
  const root = resolve(dist);
  /** room code -> (peer id -> socket) */
  const rooms = new Map();

  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      // Short addresses to type on a television's remote and on a phone.
      if (/^\/tv\/?$/.test(path)) { res.writeHead(302, { location: '/?tv=1' }).end(); return; }
      if (/^\/pad\/?$/.test(path)) { res.writeHead(302, { location: '/pad.html' }).end(); return; }
      let file = normalize(join(root, path));
      if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      let info = await stat(file).catch(() => null);
      if (info?.isDirectory()) { file = join(file, 'index.html'); info = await stat(file).catch(() => null); }
      if (!info) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
      let body = await readFile(file);
      const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
      if (file.endsWith('.html')) {
        // Tell the page it is being served on the local network, and which address friends should open.
        const host = req.headers.host ?? '';
        const base = /^(localhost|127\.|\[::1\])/.test(host) || !host ? `http://${lanAddress()}:${server.address().port}/` : `http://${host}/`;
        body = Buffer.from(body.toString('utf8').replace('</head>', `<script>window.__LAN__=${JSON.stringify({ url: base })}</script></head>`));
      }
      res.writeHead(200, { 'content-type': type, 'content-length': body.length, 'cache-control': file.endsWith('.html') ? 'no-store' : 'public, max-age=3600' }).end(body);
    } catch {
      res.writeHead(500).end();
    }
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/lan' || typeof key !== 'string') { socket.destroy(); return; }
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);

    let room = null, id = null, buffer = Buffer.alloc(0), parts = [], partOp = 0;
    const text = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
    const others = () => [...(rooms.get(room) ?? [])].filter(([k]) => k !== id);
    const quit = () => {
      if (room === null) return;
      const r = rooms.get(room);
      if (r?.get(id) === socket) {
        r.delete(id);
        for (const [, s] of r) if (!s.destroyed) s.write(frame(1, Buffer.from(JSON.stringify({ t: 'leave', id }))));
        if (!r.size) rooms.delete(room);
      }
      room = null;
    };

    const onMessage = (op, data) => {
      if (op === 1) {
        let m; try { m = JSON.parse(data.toString('utf8')); } catch { return; }
        if (m?.t === 'ping') text({ t: 'pong', n: m.n });
        else if (m?.t === 'join' && typeof m.room === 'string' && typeof m.id === 'string' && m.id.length === ID && m.room.length <= 64) {
          quit();
          room = m.room; id = m.id;
          if (!rooms.has(room)) rooms.set(room, new Map());
          rooms.get(room).get(id)?.destroy(); // the same player again (a reload): the old connection goes
          rooms.get(room).set(id, socket);
          text({ t: 'peers', ids: others().map(([k]) => k) });
          for (const [, s] of others()) if (!s.destroyed) s.write(frame(1, Buffer.from(JSON.stringify({ t: 'join', id }))));
        } else if (m?.t === 'leave') quit();
      } else if (op === 2 && room !== null && data.length >= 3) {
        // [channel][kind][number of targets][targets…][payload] in, [channel][kind][from][payload] out.
        const count = data[2], at = 3 + count * ID;
        if (data.length < at) return;
        const out = frame(2, Buffer.concat([data.subarray(0, 2), Buffer.from(id, 'latin1'), data.subarray(at)]));
        const r = rooms.get(room);
        if (!r) return;
        if (count === 0) { for (const [k, s] of r) if (k !== id && !s.destroyed) s.write(out); }
        else for (let i = 0; i < count; i++) { const s = r.get(data.toString('latin1', 3 + i * ID, 3 + (i + 1) * ID)); if (s && s !== socket && !s.destroyed) s.write(out); }
      }
    };

    socket.on('data', (chunk) => {
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      for (;;) {
        if (buffer.length < 2) return;
        const fin = (buffer[0] & 0x80) !== 0, op = buffer[0] & 15, masked = (buffer[1] & 0x80) !== 0;
        let len = buffer[1] & 127, at = 2;
        if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); at = 4; }
        else if (len === 127) { if (buffer.length < 10) return; const big = buffer.readBigUInt64BE(2); if (big > BigInt(MAX_FRAME)) { socket.destroy(); return; } len = Number(big); at = 10; }
        if (len > MAX_FRAME || !masked) { socket.destroy(); return; }
        if (buffer.length < at + 4 + len) return;
        const mask = buffer.subarray(at, at + 4), data = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
        for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
        buffer = buffer.subarray(at + 4 + len);
        if (op === 8) { socket.end(frame(8, Buffer.alloc(0))); return; }
        if (op === 9) { socket.write(frame(10, data)); continue; }
        if (op === 10) continue;
        if (op !== 0) { partOp = op; parts = []; }
        parts.push(data);
        if (fin) { onMessage(partOp, parts.length === 1 ? parts[0] : Buffer.concat(parts)); parts = []; }
      }
    });
    socket.on('close', quit);
    socket.on('error', () => socket.destroy());
  });

  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, '0.0.0.0', done); });
  const at = server.address().port, url = `http://${lanAddress()}:${at}/`;
  if (!quiet) {
    console.log('\n  PlayTogether on your Wi-Fi\n');
    console.log(`  Everyone on this Wi-Fi opens:   ${url}`);
    console.log(`  On a television open:           ${url}tv   (phones then scan the code to play)`);
    console.log(`  On this computer you can also use: http://localhost:${at}/\n`);
    console.log('  If a friend cannot open it, allow Node.js through the firewall for private networks.');
    console.log('  Leave this window open while you play. Ctrl+C stops it.\n');
  }
  return { port: at, url, close: () => new Promise((done) => { for (const r of rooms.values()) for (const s of r.values()) s.destroy(); server.close(() => done()); server.closeAllConnections?.(); }) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const port = Number(arg('--port') ?? process.env.PORT ?? 8080), dist = arg('--dist') ?? 'dist';
  if (!(await stat(join(resolve(dist), 'index.html')).catch(() => null))) { console.error(`No built game in ${resolve(dist)}. Run "npm run build" first, or use "npm run lan".`); process.exit(1); }
  startLan({ port, dist }).catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: node scripts/lan.mjs --port ${port + 1}` : e); process.exit(1); });
}
