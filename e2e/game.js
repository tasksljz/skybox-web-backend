// 端到端测试：后端 + 真实 SkyboxServer。用法: GAME_DIR=./game npm run test:game
// 在临时副本里运行，不会改动 GAME_DIR 里的配置和存档。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { GameProcess } from '../src/game-process.js';
import { ORIGIN, backend, until } from '../test/helpers.js';

const source = process.env.GAME_DIR;
if (!source) throw new Error('请用 GAME_DIR 指定 SkyboxServer 所在目录');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skybox-game-'));
let game, app, port;

async function freePort() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const p = s.address().port;
  s.close();
  await once(s, 'close');
  return p;
}
const listening = () => new Promise(resolve => {
  const s = net.connect(port, '127.0.0.1', () => { s.destroy(); resolve(true); }).on('error', () => resolve(false));
});
async function waitListening() {
  for (let i = 0; i < 300; ++i) { if (await listening()) return; await new Promise(r => setTimeout(r, 100)); }
  throw new Error('游戏服务端未能启动');
}

/** 用 Node 自带的 WebSocket 客户端进入世界，按协议拆出文本行和二进制块。 */
async function join(name) {
  if (!app.accounts.has(name)) await app.accounts.create(name, 'correct horse');
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/play`, { headers: { Origin: ORIGIN, Cookie: `skybox_session=${app.accounts.issue(name).token}` } });
  ws.binaryType = 'arraybuffer';
  const p = { ws, lines: [], blobs: [], code: 0, seq: 0, send: (...f) => ws.send(f.join(' ') + '\n'), find: k => p.lines.findLast(f => f[0] === k) };
  let data = Buffer.alloc(0), expect = null;
  ws.onopen = () => p.send('HELLO', 13, 'Op'); // 故意冒名，网关应改成登录身份
  ws.onclose = e => { p.code = e.code; };
  ws.onmessage = e => {
    data = Buffer.concat([data, Buffer.from(e.data)]);
    for (;;) {
      if (expect) {
        if (data.length < expect.size) return;
        p.blobs.push({ ...expect, bytes: data.subarray(0, expect.size) });
        data = data.subarray(expect.size);
        expect = null;
      }
      const end = data.indexOf(10);
      if (end < 0) return;
      const f = data.subarray(0, end).toString().trimEnd().split(' ');
      data = data.subarray(end + 1);
      p.lines.push(f);
      if (f[0] === 'ICON') expect = { kind: 'icon', slot: f[1], size: +f[2] };
      if (f[0] === 'CHUNK') expect = { kind: 'chunk', slot: f[1], offset: +f[2], size: +f[3] };
    }
  };
  await until(() => p.find('READY') || p.code, 15000);
  assert.ok(p.find('READY'), `未能进入世界，关闭码 ${p.code}`);
  return p;
}

before(async () => {
  fs.cpSync(source, dir, { recursive: true, filter: f => path.relative(source, f).split(path.sep)[0] !== 'worlds' });
  port = await freePort();
  const yaml = path.join(dir, 'world.yaml'), set = { world_name: '"CI"', port, bind: '127.0.0.1' };
  fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace(/^(world_name|port|bind):.*$/gm, (_, k) => `${k}: ${set[k]}`));
  fs.writeFileSync(path.join(dir, 'admins.yaml'), 'admins: ["Op"]\n');
  game = new GameProcess(dir);
  app = await backend({ GAME_PORT: String(port) });
  await waitListening();
});
after(async () => {
  await app?.stop();
  await game?.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('两个玩家互相可见，移动和聊天同步，管理员身份来自登录', async () => {
  const op = await join('Op');
  op.send('SETSPAWN');
  await until(() => op.find('SPAWN_OK'));
  const a = await join('Ann'), b = await join('Bob');
  const admin = p => { const w = p.find('WORLD'); return w[w.indexOf('FLY') + 1]; };
  assert.deepEqual([op, a, b].map(admin), ['1', '0', '0']);
  const seen = await until(() => a.lines.findLast(f => f[0] === 'VISITOR' && f[9] === 'Bob'));
  for (let i = 0; i < 60; ++i) { b.send('MOVE', ++b.seq, 0, 1, 0, 1, 0, 0, 0); await new Promise(r => setTimeout(r, 16)); }
  await until(() => {
    const now = a.lines.findLast(f => f[0] === 'VISITOR' && f[9] === 'Bob');
    return Math.hypot(...[2, 3, 4].map(i => now[i] - seen[i])) > 2;
  });
  b.send('CHAT', '你好');
  assert.deepEqual((await until(() => a.find('CHAT'))).slice(0, 3), ['CHAT', 'Bob', '你好']);
  for (const p of [op, a, b]) p.ws.close();
});

test('图标和模型经网关后内容完整', async () => {
  const p = await join('Ann');
  p.send('PREVIEWS');
  await until(() => p.find('PREVIEWS_OK'), 15000);
  const icons = p.blobs.filter(b => b.kind === 'icon' && b.size);
  assert.ok(icons.length > 100 && icons.every(b => b.bytes.toString('latin1', 1, 4) === 'PNG'));
  const assets = p.lines.filter(f => f[0] === 'ASSET').map(f => ({ slot: f[1], digest: f.find(x => /^[0-9a-f]{64}$/.test(x)) })).filter(a => a.digest).slice(0, 40);
  assert.equal(assets.length, 40);
  for (const { slot, digest } of assets) p.send('FETCH', slot, digest);
  await until(() => assets.every(({ slot, digest }) =>
    createHash('sha256').update(Buffer.concat(p.blobs.filter(b => b.kind === 'chunk' && b.slot === slot).map(b => b.bytes))).digest('hex') === digest), 20000);
  p.ws.close();
});

test('同账号重新登录可立即顶替，不会遇到 BUSY', async () => {
  const first = await join('Ann'), second = await join('Ann');
  await until(() => first.code === 4001);
  assert.ok(!second.find('BUSY'));
  second.ws.close();
});

test('游戏服务端崩溃后自动重启，玩家可重新进入', async () => {
  const p = await join('Ann');
  game.child.kill('SIGKILL');
  await until(() => p.code === 4000);
  await new Promise(r => setTimeout(r, 500));
  await waitListening();
  (await join('Ann')).ws.close();
});
