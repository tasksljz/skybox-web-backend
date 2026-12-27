import { timingSafeEqual, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccountError } from './accounts.js';
import { KeyedLimiter } from './limits.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.glsl': 'text/plain', '.vert': 'text/plain', '.frag': 'text/plain', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  // 跨源隔离：WASM 多线程依赖 SharedArrayBuffer，缺这两项浏览器会禁用它
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'",
};
const digest = s => createHash('sha256').update(String(s)).digest();

export const clientIp = (req, config) => {
  // 只取最后一段：那是紧邻的反向代理写入的，前面的内容可由客户端伪造
  const forwarded = config.trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
  return forwarded || req.socket.remoteAddress;
};
export const sessionToken = req => /(?:^|;\s*)skybox_session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new AccountError('需要 JSON 请求');
  let size = 0;
  const parts = [];
  for await (const part of req) {
    if ((size += part.length) > 4096) throw new AccountError('请求过大');
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts));
    if (body && typeof body === 'object') return body;
  } catch { /* 统一在下面报错 */ }
  throw new AccountError('JSON 格式错误');
}

export function createHandler({ config, accounts, gateway }) {
  const attempts = new KeyedLimiter(1 / 6, 10); // 每 IP 突发 10 次，之后每分钟 10 次
  const json = (res, status, body, extra) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
    res.end(JSON.stringify(body));
  };
  const cookie = (value, maxAge) => ({
    'Set-Cookie': `skybox_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.secureCookies ? '; Secure' : ''}`,
  });

  const api = {
    'GET /api/me': (req, res) => json(res, 200, {
      name: accounts.resolve(sessionToken(req)), guest: config.allowGuest, registration: !!config.inviteCode,
    }),
    'GET /api/health': (req, res) => json(res, 200, { ok: true, online: gateway.size }),
    'POST /api/register': async (req, res) => {
      if (!config.inviteCode) return json(res, 403, { error: '网页注册已关闭' });
      const { name, password, invite } = await readJson(req);
      if (!timingSafeEqual(digest(invite), digest(config.inviteCode))) return json(res, 403, { error: '邀请码不正确' });
      const s = accounts.issue(await accounts.create(name, password));
      json(res, 201, { name: s.name }, cookie(s.token, s.maxAge));
    },
    'POST /api/login': async (req, res) => {
      const { name, password } = await readJson(req);
      const s = await accounts.login(name, password);
      if (!s) return json(res, 401, { error: '用户名或密码错误' });
      json(res, 200, { name: s.name }, cookie(s.token, s.maxAge));
    },
    'POST /api/logout': (req, res) => {
      const token = sessionToken(req), name = accounts.resolve(token);
      accounts.logout(token);
      if (name) gateway.kick(name, 4003, 'logged out');
      json(res, 200, {}, cookie('', 0));
    },
  };

  async function serveFile(url, req, res) {
    let file;
    try { file = path.join(root, decodeURIComponent(url.pathname)); } catch { return json(res, 400, { error: '地址错误' }); }
    if (file.endsWith(path.sep)) file += 'index.html';
    if (!file.startsWith(root) || file.includes('\0')) return json(res, 404, { error: '未找到' });
    // 构建时已为大文件生成 .gz，浏览器支持就直接发送
    const type = types[path.extname(file)] ?? 'application/octet-stream';
    let stat = await fs.promises.stat(file).catch(() => null), encoding = {};
    if (stat?.isFile() && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      const small = await fs.promises.stat(file + '.gz').catch(() => null);
      if (small?.isFile() && small.mtimeMs >= stat.mtimeMs) { file += '.gz'; stat = small; encoding = { 'Content-Encoding': 'gzip' }; }
    }
    if (!stat?.isFile()) return json(res, 404, { error: '未找到' });
    const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    const head = { ...headers, ...encoding, ETag: etag, Vary: 'Accept-Encoding', 'Cache-Control': 'no-cache' };
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, head).end();
    res.writeHead(200, { ...head, 'Content-Type': type, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) {
        const route = api[`${req.method} ${url.pathname}`];
        if (!route) return json(res, 404, { error: '未找到' });
        if (req.method === 'POST') {
          if (!config.origins.has(req.headers.origin)) return json(res, 403, { error: '来源不被允许' });
          if (url.pathname !== '/api/logout' && !attempts.take(clientIp(req, config)))
            return json(res, 429, { error: '尝试太频繁，请稍后再试' });
        }
        return await route(req, res);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: '方法不支持' });
      await serveFile(url, req, res);
    } catch (e) {
      if (res.headersSent) return res.destroy();
      if (e instanceof AccountError) return json(res, 400, { error: e.message });
      console.error('[http]', e);
      json(res, 500, { error: '服务器内部错误' });
    }
  };
}
