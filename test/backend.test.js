import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { acceptKey } from '../src/websocket.js';
import { Bucket } from '../src/limits.js';
import { ORIGIN, backend, fakeGame, frame, rawClient, until } from './helpers.js';

let game, app, cookie;
before(async () => { game = await fakeGame(); app = await backend({ GAME_PORT: String(game.port), MAX_PER_IP: '100' }); cookie = await app.user('Alice'); });
after(async () => { await app.stop(); game.close(); });
const last = () => game.sockets.at(-1);
/** 登录并完成 HELLO，返回 [客户端, 游戏侧 socket]。 */
async function play(options = {}, name = 'Alice') {
  const n = game.sockets.length;
  const c = await rawClient(app.port, { cookie, ...options });
  c.send('HELLO 13\n');
  await until(() => game.sockets.length > n && last().received.includes('\n'));
  assert.equal(last().received, `HELLO 13 ${name}\n`);
  return [c, last()];
}

describe('WebSocket 协议', () => {
  test('RFC 6455 示例握手', () => assert.equal(acceptKey({ method: 'GET', headers: { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } }), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo='));

  test('下行各种长度的帧都原样送达', async () => {
    const [c, s] = await play();
    const sent = [];
    for (const n of [1, 125, 126, 127, 65535, 65536, 300000]) { const b = randomBytes(n); sent.push(b); s.write(b); await until(() => c.data.length === Buffer.concat(sent).length); }
    assert.deepEqual(c.data, Buffer.concat(sent));
    c.socket.destroy();
  });
  test('逐字节到达、分片、夹带 ping、文本帧', async () => {
    const [c, s] = await play();
    s.received = '';
    for (const b of frame('PING\n')) { c.socket.write(Buffer.from([b])); await new Promise(r => setTimeout(r, 1)); }
    c.send('CHAT ', { fin: false, opcode: 1 });
    c.send('hey', { opcode: 9 });
    c.send('你好\nPI', { fin: false, opcode: 0 });
    c.send('NG\n', { opcode: 0 });
    await until(() => s.received.endsWith('PING\nCHAT ' + Buffer.from('你好').toString('latin1') + '\nPING\n'));
    assert.equal((await until(() => c.frames.find(f => f.opcode === 10))).data.toString(), 'hey');
    c.socket.destroy();
  });
  test('首帧与握手同包到达', async () => {
    const n = game.sockets.length;
    const c = await rawClient(app.port, { cookie, first: frame('HELLO 13\n') });
    await until(() => game.sockets.length > n && last().received === 'HELLO 13 Alice\n');
    c.socket.destroy();
  });
  for (const [title, bytes, code] of [
    ['未加掩码', frame('PING\n', { mask: false }), 1002],
    ['保留位', frame('PING\n', { rsv: 0x40 }), 1002],
    ['未知操作码', frame('', { opcode: 3 }), 1002],
    ['孤立的后续分片', frame('x', { opcode: 0 }), 1002],
    ['分片的控制帧', frame('', { opcode: 9, fin: false }), 1002],
    ['超长控制帧', frame(Buffer.alloc(126), { opcode: 9 }), 1002],
    ['非法 UTF-8 文本', frame([0xc0, 0x80], { opcode: 1 }), 1007],
    ['声明 1TB 长度', frame('', { length: 2 ** 40 }), 1009],
    ['超过上限的消息', frame(Buffer.alloc(65537)), 1009],
    ['1 字节关闭帧', frame('x', { opcode: 8 }), 1002],
  ]) test('拒绝' + title, async () => {
    const [c] = await play();
    c.socket.write(bytes);
    assert.equal(await until(() => c.closeCode), code);
    await until(() => c.ended);
  });
  test('正常关闭握手', async () => {
    const [c, s] = await play();
    c.send([0x03, 0xe8], { opcode: 8 });
    assert.equal(await until(() => c.closeCode), 1000);
    await until(() => c.ended && s.destroyed);
  });
  test('Node 自带 WebSocket 客户端可连接', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/play`, { headers: { Cookie: cookie, Origin: ORIGIN } });
    ws.binaryType = 'arraybuffer';
    const n = game.sockets.length;
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    ws.send('HELLO 13\n');
    await until(() => game.sockets.length > n);
    const got = new Promise(ok => { ws.onmessage = e => ok(Buffer.from(e.data).toString()); });
    last().write('WELCOME\n');
    assert.equal(await got, 'WELCOME\n');
    const closed = new Promise(ok => { ws.onclose = e => ok(e.code); });
    ws.close(1000);
    assert.equal(await closed, 1000);
  });
});

describe('网关', () => {
  test('未登录、跨站、错误路径、缺握手头都被拒', async () => {
    for (const [options, status] of [[{}, 401], [{ cookie: 'skybox_session=bad' }, 401], [{ cookie, origin: 'https://evil.test' }, 403], [{ cookie, origin: null }, 403], [{ cookie, route: '/other' }, 404], [{ cookie, headers: { 'Sec-WebSocket-Version': '8' } }, 400]]) {
      const c = await rawClient(app.port, options);
      assert.equal(c.status, status);
    }
  });
  test('无法冒用他人名字', async () => {
    const n = game.sockets.length, c = await rawClient(app.port, { cookie });
    c.send('HELLO 13 Admin\nPING\n');
    await until(() => game.sockets.length > n && last().received === 'HELLO 13 Alice\nPING\n');
    c.socket.destroy();
  });
  test('协议不符、行过长、控制字符被断开', async () => {
    for (const text of ['HELLO 12\n', 'PING\n', 'x'.repeat(1025), 'HELLO 13\nA\rB\n']) {
      const c = await rawClient(app.port, { cookie });
      c.send(text);
      assert.equal(await until(() => c.closeCode), 1008, text.slice(0, 9));
    }
  });
  test('超过频率被断开', async () => {
    const [c] = await play();
    c.send('PING\n'.repeat(1000));
    assert.equal(await until(() => c.closeCode), 1008);
  });
  test('同账号重复登录顶掉旧连接，且先断旧 TCP 再连新', async () => {
    const [a, s] = await play();
    let oldClosed = false;
    s.on('close', () => { oldClosed = true; });
    const [b] = await play();
    assert.equal(await until(() => a.closeCode), 4001);
    await until(() => oldClosed);
    assert.equal(app.gateway.size, 1);
    b.socket.destroy();
  });
  test('服务端断开时先送达最后的数据再关闭', async () => {
    const [c, s] = await play();
    s.end('RESTART \n');
    assert.equal(await until(() => c.closeCode), 4000);
    assert.equal(c.data.toString(), 'RESTART \n');
  });
  test('浏览器收得慢时对游戏服务端形成反压，恢复后数据完整', async () => {
    const [c, s] = await play();
    c.socket.pause();
    const total = 40 * 1024 * 1024, block = randomBytes(1024 * 1024);
    for (let i = 0; i < 40; ++i) s.write(block);
    await new Promise(r => setTimeout(r, 400));
    assert.ok(s.writableLength > total / 3, `游戏侧仍积压 ${s.writableLength}`);
    const [peer] = app.gateway.peers;
    assert.ok(peer.ws.bufferedAmount < 1024 * 1024, `网关只缓存 ${peer.ws.bufferedAmount}`);
    let got = 0;
    c.socket.removeAllListeners('data');
    c.socket.on('data', d => { got += d.length; });
    c.socket.resume();
    await until(() => got >= total, 15000);
    c.socket.destroy();
  });
  test('退出登录立即断开；心跳会断开失效会话', async () => {
    const other = await app.user('Bob'), [c] = await play({ cookie: other }, 'Bob');
    assert.equal((await app.post('/api/logout', {}, { Cookie: other })).status, 200);
    assert.equal(await until(() => c.closeCode), 4003);
    const again = 'skybox_session=' + app.accounts.issue('Bob').token, [d] = await play({ cookie: again }, 'Bob');
    await app.accounts.setPassword('bob', 'another password');
    app.gateway.heartbeat();
    assert.equal(await until(() => d.closeCode), 4003);
  });
  test('游戏服务端未启动时返回 4002', async () => {
    const lone = await backend({ GAME_PORT: '1' });
    const c = await rawClient(lone.port, { cookie: await lone.user('Al') });
    c.send('HELLO 13\n');
    assert.equal(await until(() => c.closeCode), 4002);
    await lone.stop();
  });
});

describe('账号与 HTTP', () => {
  test('注册、登录、会话 Cookie', async () => {
    const a = await backend();
    const body = { name: 'Carol', password: 'long enough', invite: 'letmein' };
    assert.equal((await a.post('/api/register', { ...body, invite: 'no' })).status, 403);
    assert.equal((await a.post('/api/register', body, { Origin: 'https://evil.test' })).status, 403);
    const r = await a.post('/api/register', body);
    assert.equal(r.status, 201);
    const set = r.headers.get('set-cookie');
    assert.match(set, /HttpOnly; SameSite=Strict/);
    const me = await (await fetch(a.base + '/api/me', { headers: { Cookie: set.split(';')[0] } })).json();
    assert.equal(me.name, 'Carol');
    assert.equal((await a.post('/api/register', { ...body, name: 'CAROL' })).status, 400);
    assert.equal((await a.post('/api/register', { ...body, name: 'Guest_1' })).status, 400);
    assert.equal((await a.post('/api/login', { name: 'carol', password: 'wrong one' })).status, 401);
    assert.equal((await (await a.post('/api/login', { name: 'carol', password: 'long enough' })).json()).name, 'Carol');
    let status;
    for (let i = 0; i < 10; ++i) status = (await a.post('/api/login', {})).status;
    assert.equal(status, 429);
    await a.stop();
  });
  test('并发注册同名只成功一个；密码不落明文；会话会过期', async () => {
    const results = await Promise.allSettled(['Dave', 'dave', 'DAVE'].map(n => app.accounts.create(n, 'super secret')));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const row = app.accounts.db.prepare("SELECT * FROM users WHERE name='dave'").get();
    assert.ok(!Buffer.from(row.hash).includes('super secret') && row.hash.length === 32);
    const { token } = app.accounts.issue('Dave'), real = app.accounts.now;
    app.accounts.now = () => real() + 8 * 24 * 3600 * 1000;
    assert.equal(app.accounts.resolve(token), null);
    app.accounts.now = real;
  });
  test('静态文件与目录穿越', async () => {
    const r = await fetch(app.base + '/');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cross-origin-embedder-policy'), 'require-corp');
    for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/src/index.js', '/%00', '/%ff', '//etc/passwd', '/..\\package.json'])
      assert.notEqual(await new Promise((ok, bad) => http.get({ port: app.port, path: p }, res => { res.resume(); ok(res.statusCode); }).on('error', bad)), 200, p);
  });
  test('令牌桶', () => {
    let t = 0;
    const b = new Bucket(10, 5, () => t);
    assert.ok(b.take(5) && !b.take());
    t = 100;
    assert.ok(b.take() && !b.take());
  });
});
