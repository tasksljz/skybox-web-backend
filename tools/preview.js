// 临时测试环境：启动后端和游戏服务端，并用 Cloudflare 快速隧道生成一个公网 HTTPS 地址。
// 用法: GAME_DIR=./game npm run preview        需要先安装 cloudflared
// 只开放游客进入，不收集账号密码。世界和数据都在临时目录，退出即删除。
// 可选: CLOUDFLARED 程序路径，PREVIEW_MINUTES 运行时长（默认 120），PREVIEW_WORLD 世界名（默认 Venice），PREVIEW_URL_FILE 写出地址的文件
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { startApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { GameProcess } from '../src/game-process.js';

const { env } = process, minutes = Number(env.PREVIEW_MINUTES || 120), world = env.PREVIEW_WORLD || 'Venice';
if (!env.GAME_DIR) throw new Error('请用 GAME_DIR 指定 SkyboxServer 所在目录');
if (!(minutes > 0 && minutes <= 1440)) throw new Error('PREVIEW_MINUTES 应在 1 到 1440 之间');
if (!/^[\w -]{1,32}$/.test(world)) throw new Error('世界名只能包含字母、数字、空格、下划线和连字符');
if (!fs.existsSync(new URL('../public/play/build/client.wasm', import.meta.url))) throw new Error('网页客户端尚未构建，请先运行 web-client/build.sh');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skybox-preview-')), gameDir = path.join(dir, 'game'), port = env.PORT || '8080';
fs.cpSync(env.GAME_DIR, gameDir, { recursive: true });
const yaml = path.join(gameDir, 'world.yaml'), set = { world_name: `"${world}"`, bind: '127.0.0.1', allow_teleport: true, allow_flight: true, max_players: 32 };
fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace(new RegExp(`^(${Object.keys(set).join('|')}):.*$`, 'gm'), (_, k) => `${k}: ${set[k]}`));

let app, game, tunnel, stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  tunnel?.kill();
  await Promise.all([app?.close(), game?.stop()]);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(code);
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop(0));

// 登录校验要求知道对外地址，所以先开隧道拿到地址，再启动后端
const url = await new Promise((resolve, reject) => {
  tunnel = spawn(env.CLOUDFLARED || 'cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  const recent = [];
  for (const stream of [tunnel.stdout, tunnel.stderr]) readline.createInterface({ input: stream }).on('line', line => {
    recent.push(line); if (recent.length > 20) recent.shift();
    const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(line);
    if (m) resolve(m[0]);
  });
  tunnel.on('error', e => reject(e.code === 'ENOENT' ? new Error('找不到 cloudflared，请先安装') : e));
  tunnel.on('exit', code => { reject(new Error(`cloudflared 退出（${code}）\n${recent.join('\n')}`)); if (app && !stopping) { console.error('隧道已断开'); stop(1); } });
  setTimeout(() => reject(new Error('60 秒内没有拿到隧道地址\n' + recent.join('\n'))), 60000).unref();
}).catch(e => { console.error(e.message); return stop(1); });

if (!stopping) {
  app = await startApp(loadConfig({ PORT: port, PUBLIC_ORIGINS: url, TRUST_PROXY: '1', ALLOW_GUEST: '1', DATA_DIR: path.join(dir, 'data'), MAX_CONNECTIONS: '32' }));
  game = new GameProcess(gameDir);
  let ready = false;
  for (let i = 0; i < 60 && !ready && !stopping; ++i) {
    ready = await fetch(url + '/api/health', { signal: AbortSignal.timeout(5000) }).then(r => r.ok, () => false);
    if (!ready) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ready) { console.error('公网地址始终无法访问'); await stop(1); }
  console.log(`\n测试环境已就绪: ${url}\n世界 ${world}，${minutes} 分钟后自动关闭\n`);
  if (env.PREVIEW_URL_FILE) fs.writeFileSync(env.PREVIEW_URL_FILE, url);
  setTimeout(() => stop(0), minutes * 60000);
}
