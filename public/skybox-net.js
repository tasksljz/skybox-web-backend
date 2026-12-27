// 浏览器端网络层，对应上游 C++ 的 Channel。协议内容与桌面版完全相同。
const MAX_LINE = 1024;
const encoder = new TextEncoder(), decoder = new TextDecoder();

export const closeReasons = {
  1008: '请求被拒绝（频率过高、协议版本不符或数据格式错误）',
  4000: '游戏服务端断开了连接', 4001: '该账号已在别处登录', 4002: '游戏服务端未启动', 4003: '登录已失效',
};

/**
 * 事件: open、line（detail 为字段前的原始行）、
 *       binary（detail 为 {kind, slot, offset, bytes}，即 ICON 或 CHUNK 携带的数据）、
 *       close（detail 为 {code, reason}）
 */
export class SkyboxConnection extends EventTarget {
  #ws; #buffer = new Uint8Array(65536); #start = 0; #end = 0; #binary = null; #ping;

  constructor(url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`) {
    super();
    const ws = this.#ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.send('HELLO', 13); // 名字由后端按登录身份填写
      this.#ping = setInterval(() => this.send('PING'), 3000);
      this.#emit('open');
    };
    ws.onmessage = e => {
      this.#append(new Uint8Array(e.data));
      try { this.#drain(); } catch (error) { console.error(error); ws.close(4100, 'bad stream'); }
    };
    ws.onclose = e => {
      clearInterval(this.#ping);
      this.#emit('close', { code: e.code, reason: closeReasons[e.code] ?? '连接已断开' });
    };
  }
  /** 发送一行，参数以空格分隔。 */
  send(...fields) {
    if (this.#ws.readyState !== WebSocket.OPEN) return false;
    const line = encoder.encode(fields.join(' ') + '\n');
    if (line.length > MAX_LINE || line.indexOf(10) !== line.length - 1) throw new Error('无效的消息');
    this.#ws.send(line);
    return true;
  }
  get bufferedAmount() { return this.#ws.bufferedAmount; }
  close() { this.#ws.close(1000); }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  #append(data) {
    if (this.#end + data.length > this.#buffer.length) {
      const live = this.#buffer.subarray(this.#start, this.#end);
      let size = this.#buffer.length;
      while (size < live.length + data.length) size *= 2;
      if (size === this.#buffer.length) this.#buffer.copyWithin(0, this.#start, this.#end);
      else { const next = new Uint8Array(size); next.set(live); this.#buffer = next; }
      this.#end -= this.#start;
      this.#start = 0;
    }
    this.#buffer.set(data, this.#end);
    this.#end += data.length;
  }
  #drain() {
    for (;;) {
      if (this.#binary) {
        const { length, ...info } = this.#binary;
        if (this.#end - this.#start < length) return;
        const bytes = this.#buffer.slice(this.#start, this.#start += length);
        this.#binary = null;
        this.#emit('binary', { ...info, bytes });
        continue;
      }
      const at = this.#buffer.subarray(this.#start, this.#end).indexOf(10);
      if (at < 0) {
        if (this.#end - this.#start > MAX_LINE) throw new Error('下行数据行过长');
        return;
      }
      const line = decoder.decode(this.#buffer.subarray(this.#start, this.#start + at)).trimEnd();
      this.#start += at + 1;
      const f = line.split(' ');
      if (f[0] === 'ICON') this.#expect('icon', +f[1], 0, +f[2], 16384);
      else if (f[0] === 'CHUNK') this.#expect('chunk', +f[1], +f[2], +f[3], 32768);
      else this.#emit('line', line);
    }
  }
  #expect(kind, slot, offset, length, limit) {
    if (!(length >= 0 && length <= limit)) throw new Error('二进制长度无效');
    this.#binary = { kind, slot, offset, length };
  }
}
