// 网页客户端测试：用本机 Chrome 打开真实页面，注册、进入世界、走动。不依赖任何测试框架，直接使用 DevTools 协议。
// 用法: GAME_DIR=./game npm run test:client   可用 CHROME 指定浏览器路径
//       CLIENT_URL=https://… npm run test:client   检查已部署的站点（以游客身份进入）
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { startApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { GameProcess } from '../src/game-process.js';

const source = process.env.GAME_DIR, remote = process.env.CLIENT_URL, chromePath = process.env.CHROME || '/usr/bin/google-chrome';
if (!source && !remote) throw new Error('请用 GAME_DIR 指定 SkyboxServer 所在目录，或用 CLIENT_URL 指定网址');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skybox-client-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let game, app, chrome, page;

async function freePort() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  s.close(); await once(s, 'close');
  return port;
}
async function until(what, check, ms = 60000) {
  for (const end = Date.now() + ms; ;) {
    const v = await check();
    if (v) return v;
    if (page?.errors.length) throw new Error('页面报错: ' + page.errors.join('\n'));
    if (Date.now() > end) throw new Error('等待超时: ' + what);
    await sleep(100);
  }
}
async function open(url) {
  const port = await freePort();
  chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=640,400',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(dir, 'chrome')}`, 'about:blank'], { stdio: 'ignore' });
  const target = await until('Chrome 启动', () => fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null));
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.description ?? a.value).join(' '));
    waiting.get(m.id)?.(m);
  };
  const send = (method, params = {}) => new Promise((ok, bad) => { waiting.set(++id, m => { waiting.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  // CI 没有显卡。着色器照常编译链接，只跳过逐像素绘制
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'WebGL2RenderingContext.prototype.drawElements = WebGL2RenderingContext.prototype.drawArrays = () => {};' });
  await send('Page.navigate', { url });
  const run = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const key = (type, code, k, vk) => send('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: vk });
  return { run, key, errors, status: i => run(`skybox.wasm.status(${i})`) };
}

before(async () => {
  if (remote) { page = await open(new URL('/?scale=0.5', remote).href); return; }
  fs.cpSync(source, path.join(dir, 'game'), { recursive: true, filter: f => path.relative(source, f).split(path.sep)[0] !== 'worlds' });
  const port = await freePort(), web = await freePort(), yaml = path.join(dir, 'game/world.yaml'), set = { world_name: '"CI"', port, bind: '127.0.0.1' };
  fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace(/^(world_name|port|bind):.*$/gm, (_, k) => `${k}: ${set[k]}`));
  game = new GameProcess(path.join(dir, 'game'));
  app = await startApp(loadConfig({ PORT: String(web), GAME_PORT: String(port), DATA_DIR: path.join(dir, 'data'), INVITE_CODE: 'ci' }));
  await until('游戏服务端启动', () => new Promise(ok => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); }));
  page = await open(`http://localhost:${web}/?scale=0.5`);
});
after(async () => {
  if (chrome) { chrome.kill('SIGKILL'); await once(chrome, 'exit').catch(() => {}); }
  await app?.close();
  await game?.stop();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('注册后进入世界，地形就绪', async () => {
  await until('客户端加载', () => page.run('!!window.skybox && !document.getElementById("login").hidden'));
  assert.equal(await page.run('crossOriginIsolated'), true);
  if (remote) await page.run('document.getElementById("guest").click()');
  else await page.run(`(() => { const f = document.getElementById('login'), e = f.elements; e.name.value = 'Tester'; e.password.value = 'correct horse'; e.invite.value = 'ci'; f.querySelector('[value=register]').click(); })()`);
  await until('进入世界', () => page.status(1));
  await until('地形上屏', async () => await page.status(8) > 100000);
  assert.ok(await page.run('document.getElementById("lobby").hidden'));
});
test('走动并得到服务端确认', async () => {
  const at = async () => [await page.status(11), await page.status(12), await page.status(13)];
  const start = await at();
  let far = 0;
  await page.key('keyDown', 'KeyS', 's', 83);
  await until('移动 3 米', async () => { const p = await at(); far = Math.hypot(...p.map((v, i) => v - start[i])); return far > 3; }, 30000);
  await page.key('keyUp', 'KeyS', 's', 83);
  await until('预测与服务端一致', async () => await page.status(14) === 0, 10000);
});
test('聊天可输入中文，背包和地图可打开', async () => {
  await page.key('keyDown', 'Enter', 'Enter', 13); await page.key('keyUp', 'Enter', 'Enter', 13);
  await until('打开聊天', () => page.status(7));
  await page.run(`(() => { const i = document.getElementById('ime'); i.value = '你好'; i.dispatchEvent(new InputEvent('input')); })()`);
  await page.key('keyDown', 'Enter', 'Enter', 13); await page.key('keyUp', 'Enter', 'Enter', 13);
  await until('关闭聊天', async () => !await page.status(7));
  await page.key('keyDown', 'KeyE', 'e', 69); await page.key('keyUp', 'KeyE', 'e', 69);
  await until('打开背包', () => page.status(15));
  await page.key('keyDown', 'KeyE', 'e', 69); await page.key('keyUp', 'KeyE', 'e', 69);
  await page.key('keyDown', 'KeyM', 'm', 77); await page.key('keyUp', 'KeyM', 'm', 77);
  await until('打开地图', async () => await page.status(0) === 6);
  await sleep(2000);
  assert.deepEqual(page.errors, []);
});
