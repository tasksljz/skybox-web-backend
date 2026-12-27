import net from 'node:net';
import { clientIp, sessionToken } from './http.js';
import { Bucket } from './limits.js';
import { LineReader, PROTOCOL, helloVersion } from './protocol.js';
import { WebSocketConnection, acceptKey } from './websocket.js';

const HIGH = 256 * 1024; // 下行积压到这个量就停读 TCP，发空后再继续
const HELLO_TIMEOUT = 6000, CONNECT_TIMEOUT = 5000, HEARTBEAT = 15000;

/**
 * 浏览器 WebSocket <-> SkyboxServer TCP。
 * 上行：逐行校验、限流，并把 HELLO 里的名字换成登录身份。
 * 下行：原样转发字节。流中夹有图标和模型的二进制数据，不能按行处理。
 */
export class Gateway {
  peers = new Set();
  byName = new Map(); // 小写名 -> peer，同一账号只保留一个连接

  constructor({ config, accounts }) {
    Object.assign(this, { config, accounts });
    this.timer = setInterval(() => this.heartbeat(), HEARTBEAT);
    this.timer.unref();
  }
  get size() { return this.peers.size; }

  upgrade(req, socket, head) {
    const refuse = status => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.on('error', () => socket.destroy());
    const { config } = this;
    if (new URL(req.url, 'http://x').pathname !== '/play') return refuse('404 Not Found');
    // 浏览器对 WebSocket 不做同源限制，必须自己检查，否则别的网站能借用户的 Cookie 连进来
    if (!config.origins.has(req.headers.origin)) return refuse('403 Forbidden');
    if (!acceptKey(req)) return refuse('400 Bad Request');
    const token = sessionToken(req), name = this.accounts.resolve(token);
    if (!name && !config.allowGuest) return refuse('401 Unauthorized');
    const ip = clientIp(req, config);
    let sameIp = 0;
    for (const p of this.peers) sameIp += p.ip === ip;
    const replacing = name && this.byName.has(name.toLowerCase());
    if (!replacing && (this.size >= config.maxConnections || sameIp >= config.maxPerIp)) return refuse('503 Service Unavailable');
    this.accept(WebSocketConnection.accept(req, socket, head), name, ip, token);
  }

  accept(ws, name, ip, token) {
    const { config } = this;
    const peer = { ws, name, ip, token, tcp: null, missed: 0, reader: new LineReader(), greeted: false,
      lines: new Bucket(config.linesPerSecond, config.lineBurst), bytes: new Bucket(config.bytesPerSecond, config.byteBurst) };
    peer.closed = new Promise(resolve => { peer.resolveClosed = resolve; });
    this.peers.add(peer);
    if (name) {
      const previous = this.byName.get(name.toLowerCase());
      this.byName.set(name.toLowerCase(), peer);
      if (previous) {
        peer.waitFor = previous.closed;
        this.drop(previous, 4001, 'signed in elsewhere');
      }
    }
    peer.helloTimer = setTimeout(() => this.drop(peer, 1008, 'hello timeout'), HELLO_TIMEOUT);
    ws.on('pong', () => { peer.missed = 0; });
    ws.on('close', () => this.drop(peer, 1000, ''));
    ws.on('drain', () => { if (peer.tcp?.isPaused()) peer.tcp.resume(); });
    ws.on('message', data => {
      if (!this.peers.has(peer)) return;
      peer.missed = 0;
      try { this.uplink(peer, data); } catch (e) { this.drop(peer, 1008, e.message); }
    });
  }

  uplink(peer, data) {
    if (!peer.bytes.take(data.length)) throw new Error('rate limit');
    let lines = peer.reader.push(data);
    if (!lines.length) return;
    if (!peer.lines.take(lines.length)) throw new Error('rate limit');
    if (!peer.greeted) {
      if (helloVersion(lines[0]) !== PROTOCOL) throw new Error('protocol mismatch');
      peer.greeted = true;
      clearTimeout(peer.helloTimer);
      lines = [Buffer.from(`HELLO ${PROTOCOL}${peer.name ? ' ' + peer.name : ''}`), ...lines.slice(1)];
      peer.pending = [];
      // 等旧连接的 TCP 完全断开，否则游戏服务端会以重名为由回 BUSY
      Promise.resolve(peer.waitFor).then(() => this.dial(peer));
    }
    const out = Buffer.concat(lines.flatMap(line => [line, Buffer.from('\n')]));
    if (peer.pending) return void peer.pending.push(out);
    if (!peer.tcp.write(out)) peer.ws.pause(); // 游戏服务端读得慢时，反压到浏览器
  }

  dial(peer) {
    if (!this.peers.has(peer)) return;
    const tcp = peer.tcp = net.connect({ host: this.config.gameHost, port: this.config.gamePort, noDelay: true });
    const timer = setTimeout(() => tcp.destroy(new Error('timeout')), CONNECT_TIMEOUT);
    tcp.on('connect', () => {
      clearTimeout(timer);
      peer.connected = true;
      for (const chunk of peer.pending) tcp.write(chunk);
      peer.pending = null;
    });
    tcp.on('drain', () => peer.ws.resume());
    tcp.on('data', chunk => {
      peer.ws.send(chunk);
      // 压力留在 TCP 上，让游戏服务端自己的丢弃策略（过期语音、姿态）生效
      if (peer.ws.bufferedAmount > HIGH) tcp.pause();
    });
    tcp.on('error', e => { if (!peer.connected) console.error(`[gateway] 连不上游戏服务端: ${e.message}`); });
    tcp.on('close', () => {
      clearTimeout(timer);
      this.drop(peer, peer.connected ? 4000 : 4002, peer.connected ? 'server closed' : 'server unavailable');
      peer.resolveClosed();
    });
  }

  drop(peer, code, reason) {
    if (!this.peers.delete(peer)) return;
    clearTimeout(peer.helloTimer);
    const key = peer.name?.toLowerCase();
    if (key && this.byName.get(key) === peer) this.byName.delete(key);
    // 还没拨号就被顶替时，把更早那条连接的等待传递下去
    if (peer.tcp) peer.tcp.destroy(); else peer.resolveClosed(peer.waitFor);
    peer.ws.close(code, reason);
  }
  kick(name, code, reason) {
    const peer = this.byName.get(name.toLowerCase());
    if (peer) this.drop(peer, code, reason);
  }
  heartbeat() {
    for (const peer of this.peers) {
      // 页面编译着色器时可能卡住十几秒，期间收不到 pong，因此连续 3 次无响应才断开
      if (peer.missed >= 3) { peer.ws.terminate(); this.drop(peer, 1001, ''); continue; }
      // 登录过期、改密码或删号后，已建立的连接也要断开
      if (peer.name && !this.accounts.resolve(peer.token)) { this.drop(peer, 4003, 'session expired'); continue; }
      ++peer.missed;
      peer.ws.ping();
    }
  }
  close() {
    clearInterval(this.timer);
    for (const peer of [...this.peers]) this.drop(peer, 1001, 'backend stopping');
  }
}
