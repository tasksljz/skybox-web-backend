import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { isUtf8 } from 'node:buffer';

// RFC 6455 服务端实现。不协商任何扩展（包括压缩）：下行是低延迟小包，压缩得不偿失。
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CONTINUATION = 0, TEXT = 1, BINARY = 2, CLOSE = 8, PING = 9, PONG = 10;
const EMPTY = Buffer.alloc(0);

/** 校验握手请求，合格则返回 Sec-WebSocket-Accept 的值，否则返回 null。 */
export function acceptKey(req) {
  const h = req.headers, key = h['sec-websocket-key'] ?? '';
  const valid = req.method === 'GET' && h.upgrade?.toLowerCase() === 'websocket' &&
    /(^|,)\s*upgrade\s*(,|$)/i.test(h.connection ?? '') && h['sec-websocket-version'] === '13' &&
    /^[A-Za-z0-9+/]{22}==$/.test(key);
  return valid ? createHash('sha1').update(key + GUID).digest('base64') : null;
}

const validCloseCode = c => (c >= 1000 && c <= 1014 && ![1004, 1005, 1006].includes(c)) || (c >= 3000 && c <= 4999);

class ProtocolError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * 一条已完成握手的连接。
 * 事件: message(Buffer)、pong、close。message 不区分文本和二进制帧。
 */
export class WebSocketConnection extends EventEmitter {
  open = true;        // 还能收发数据
  #closed = false;    // close 事件已触发
  #chunks = [];       // 尚未解析的字节
  #size = 0;
  #frame = null;      // 已读完头部、等待负载的帧
  #parts = [];        // 分片消息
  #partsSize = 0;
  #partsType = 0;
  #paused = false;

  constructor(socket, { maxPayload = 64 * 1024 } = {}) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', chunk => { this.#chunks.push(chunk); this.#size += chunk.length; this.#parse(); });
    socket.on('drain', () => this.emit('drain'));
    socket.on('error', () => socket.destroy());
    socket.on('end', () => socket.end());
    socket.on('close', () => {
      this.open = false;
      if (!this.#closed) { this.#closed = true; clearTimeout(this.timer); this.emit('close'); }
    });
  }

  static accept(req, socket, head, options) {
    const key = acceptKey(req);
    if (!key) return null;
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    if (head.length) socket.unshift(head); // 客户端紧跟握手发出的首帧
    return new WebSocketConnection(socket, options);
  }

  /** 尚未交给系统的发送字节数，用于反压。 */
  get bufferedAmount() { return this.socket.writableLength; }
  send(data) { if (this.open) this.#write(BINARY, data); }
  ping() { if (this.open) this.#write(PING, EMPTY); }
  pause() { this.#paused = true; this.socket.pause(); }
  resume() {
    if (!this.#paused) return;
    this.#paused = false;
    this.socket.resume();
    this.#parse(); // 处理暂停时已收下的帧
  }

  /** 发起关闭。对方 2 秒内不断开就强制断开。 */
  close(code = 1000, reason = '') {
    if (!this.open) return;
    const text = Buffer.from(reason).subarray(0, 123);
    const body = Buffer.allocUnsafe(2 + text.length);
    body.writeUInt16BE(code);
    text.copy(body, 2);
    this.#write(CLOSE, body);
    this.open = false;
    this.#paused = false;
    this.socket.resume(); // 继续读，才能收到对方的关闭帧和 FIN
    this.timer = setTimeout(() => this.socket.destroy(), 2000);
    this.timer.unref();
  }
  terminate() { this.socket.destroy(); }

  #write(opcode, data) {
    const n = data.length;
    const head = Buffer.allocUnsafe(n < 126 ? 2 : n < 65536 ? 4 : 10);
    head[0] = 0x80 | opcode;
    if (n < 126) head[1] = n;
    else if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    if (this.socket.destroyed) return;
    this.socket.cork();
    this.socket.write(head);
    if (n) this.socket.write(data);
    this.socket.uncork();
  }

  #take(n) {
    this.#size -= n;
    const first = this.#chunks[0];
    if (first.length >= n) {
      if (first.length === n) this.#chunks.shift(); else this.#chunks[0] = first.subarray(n);
      return first.subarray(0, n);
    }
    const out = Buffer.allocUnsafe(n);
    for (let at = 0; at < n;) {
      const c = this.#chunks[0], k = Math.min(c.length, n - at);
      c.copy(out, at, 0, k);
      at += k;
      if (k === c.length) this.#chunks.shift(); else this.#chunks[0] = c.subarray(k);
    }
    return out;
  }
  #peek(i) {
    for (const c of this.#chunks) { if (i < c.length) return c[i]; i -= c.length; }
  }

  #parse() {
    try {
      while (!this.#paused && (this.#frame ? this.#payload() : this.#header()));
    } catch (e) {
      if (!(e instanceof ProtocolError)) throw e;
      this.close(e.code, e.message);
    }
    if (!this.open) { this.#chunks = []; this.#size = 0; this.#frame = null; }
  }

  #header() {
    if (!this.open || this.#size < 2) return false;
    const a = this.#peek(0), b = this.#peek(1), opcode = a & 15, fin = !!(a & 0x80), short = b & 127;
    if (a & 0x70) throw new ProtocolError(1002, 'reserved bits');
    if (!(b & 0x80)) throw new ProtocolError(1002, 'unmasked frame');
    if (opcode >= 8) {
      if (opcode > PONG) throw new ProtocolError(1002, 'bad opcode');
      if (!fin || short > 125) throw new ProtocolError(1002, 'bad control frame');
    } else {
      if (opcode > BINARY) throw new ProtocolError(1002, 'bad opcode');
      if ((opcode === CONTINUATION) !== !!this.#partsType) throw new ProtocolError(1002, 'bad fragmentation');
    }
    const extended = short === 126 ? 2 : short === 127 ? 8 : 0;
    if (this.#size < 2 + extended + 4) return false;
    const head = this.#take(2 + extended + 4);
    let length = short;
    if (extended === 2) length = head.readUInt16BE(2);
    if (extended === 8) {
      const big = head.readBigUInt64BE(2);
      length = big > BigInt(this.maxPayload) ? Infinity : Number(big);
    }
    if (opcode < 8 && length + this.#partsSize > this.maxPayload) throw new ProtocolError(1009, 'message too big');
    this.#frame = { opcode, fin, length, mask: head.subarray(-4) };
    return true;
  }

  #payload() {
    const { opcode, fin, length, mask } = this.#frame;
    if (this.#size < length) return false;
    this.#frame = null;
    const data = length ? this.#take(length) : EMPTY;
    for (let i = 0; i < length; ++i) data[i] ^= mask[i & 3];

    if (opcode === PING) { this.#write(PONG, data); return true; }
    if (opcode === PONG) { this.emit('pong'); return true; }
    if (opcode === CLOSE) {
      if (length === 1) throw new ProtocolError(1002, 'bad close frame');
      const code = length ? data.readUInt16BE(0) : 1000;
      if (length && (!validCloseCode(code) || !isUtf8(data.subarray(2)))) throw new ProtocolError(1002, 'bad close frame');
      this.close(code);
      this.socket.end();
      return false;
    }
    if (opcode !== CONTINUATION) this.#partsType = opcode;
    this.#parts.push(data);
    this.#partsSize += length;
    // 空分片不计入 maxPayload，单独限制个数
    if (this.#parts.length > 1024) throw new ProtocolError(1008, 'too many fragments');
    if (!fin) return true;
    const message = this.#parts.length === 1 ? data : Buffer.concat(this.#parts), type = this.#partsType;
    this.#parts = []; this.#partsSize = 0; this.#partsType = 0;
    if (type === TEXT && !isUtf8(message)) throw new ProtocolError(1007, 'invalid utf-8');
    this.emit('message', message);
    return this.open;
  }
}
