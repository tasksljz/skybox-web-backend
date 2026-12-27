import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { startApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

export const ORIGIN = 'http://skybox.test';

/** 假游戏服务端：记录每条连接收到的字节，可主动下发。 */
export async function fakeGame() {
  const sockets = [];
  const server = net.createServer(s => { s.received = ''; s.on('data', d => { s.received += d.toString('latin1'); }); s.on('error', () => {}); sockets.push(s); });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return { sockets, port: server.address().port, close() { for (const s of sockets) s.destroy(); server.close(); } };
}
export async function backend(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skybox-'));
  const app = await startApp(loadConfig({ PORT: '0', PUBLIC_ORIGINS: ORIGIN, DATA_DIR: dir, INVITE_CODE: 'letmein', ...env }));
  const base = `http://127.0.0.1:${app.port}`;
  const post = (route, body, headers = {}) => fetch(base + route, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers } });
  return {
    ...app, base, post,
    async user(name) {
      await app.accounts.create(name, 'correct horse');
      return 'skybox_session=' + app.accounts.issue(name).token;
    },
    async stop() { await app.close(); fs.rmSync(dir, { recursive: true }); },
  };
}

/** 手写的裸 WebSocket 客户端，能发出浏览器不会发的畸形帧。 */
export async function rawClient(port, { cookie, origin = ORIGIN, headers = {}, first = Buffer.alloc(0), route = '/play' } = {}) {
  const socket = net.connect(port, '127.0.0.1');
  await once(socket, 'connect');
  const h = { Host: 'x', Upgrade: 'websocket', Connection: 'keep-alive, Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...(origin && { Origin: origin }), ...(cookie && { Cookie: cookie }), ...headers };
  socket.write(Buffer.concat([Buffer.from(`GET ${route} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`), first]));
  const c = { socket, frames: [], buffer: Buffer.alloc(0), data: Buffer.alloc(0), status: 0, ended: false,
    send: (data, opts) => socket.write(frame(data, opts)) };
  socket.on('error', () => {});
  socket.on('close', () => { c.ended = true; });
  socket.on('data', d => {
    c.buffer = Buffer.concat([c.buffer, d]);
    if (!c.status) {
      const end = c.buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      c.head = c.buffer.subarray(0, end).toString();
      c.status = Number(c.head.split(' ')[1]);
      c.buffer = c.buffer.subarray(end + 4);
    }
    while (c.status === 101 && c.buffer.length >= 2) {
      let n = c.buffer[1], at = 2;
      if (n === 126) { if (c.buffer.length < 4) return; n = c.buffer.readUInt16BE(2); at = 4; }
      else if (n === 127) { if (c.buffer.length < 10) return; n = Number(c.buffer.readBigUInt64BE(2)); at = 10; }
      if (c.buffer.length < at + n) return;
      const f = { opcode: c.buffer[0] & 15, data: Buffer.from(c.buffer.subarray(at, at + n)) };
      c.buffer = c.buffer.subarray(at + n);
      if (f.opcode === 2) c.data = Buffer.concat([c.data, f.data]);
      if (f.opcode === 8) c.closeCode = f.data.readUInt16BE(0);
      c.frames.push(f);
    }
  });
  await until(() => c.status || c.ended);
  return c;
}
export function frame(data, { opcode = 2, fin = true, mask = true, rsv = 0, length } = {}) {
  data = Buffer.from(data);
  const n = length ?? data.length, key = randomBytes(4);
  const head = n < 126 ? Buffer.from([0, n]) : n < 65536 ? Buffer.from([0, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0, 127]), (b => (b.writeBigUInt64BE(BigInt(n)), b))(Buffer.alloc(8))]);
  head[0] = (fin ? 128 : 0) | rsv | opcode;
  if (!mask) return Buffer.concat([head, data]);
  head[1] |= 128;
  return Buffer.concat([head, key, data.map((b, i) => b ^ key[i & 3])]);
}
export async function until(check, ms = 5000) {
  for (const end = Date.now() + ms; ;) {
    const value = check();
    if (value) return value;
    if (Date.now() > end) throw new Error('等待超时: ' + check);
    await new Promise(r => setTimeout(r, 5));
  }
}
