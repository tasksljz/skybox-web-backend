// 与上游 src/net.hpp、src/net.cpp 对应的协议常量和规则。
export const PROTOCOL = 13;
export const MAX_LINE = 1024;

/** 与上游 validName 一致：1–16 位字母、数字、下划线、连字符。 */
export const validName = s => typeof s === 'string' && /^[0-9A-Za-z_-]{1,16}$/.test(s);
/** Guest_N 由游戏服务端分配给游客，不能注册。 */
export const reservedName = s => /^guest_/i.test(s);

/**
 * 上行按行重组。一条 WebSocket 消息可以带多行，也可以只带半行。
 * 返回完整的行（不含换行符）。行过长或含控制字符时抛错。
 */
export class LineReader {
  rest = Buffer.alloc(0);
  push(chunk) {
    let data = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    const lines = [];
    for (let end; (end = data.indexOf(10)) >= 0; data = data.subarray(end + 1)) {
      const line = data.subarray(0, end);
      if (line.length > MAX_LINE) throw new Error('line too long');
      for (const byte of line) if (byte < 32) throw new Error('control character');
      lines.push(line);
    }
    if (data.length > MAX_LINE) throw new Error('line too long');
    this.rest = Buffer.from(data); // 复制，避免持有整个收包缓冲
    return lines;
  }
}

/** 解析客户端的 HELLO，只取版本号。名字一律以登录身份为准。 */
export function helloVersion(line) {
  const m = /^HELLO (\d{1,6})(?: |$)/.exec(line.toString('latin1'));
  return m ? Number(m[1]) : null;
}
