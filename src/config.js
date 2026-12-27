import path from 'node:path';

const int = (env, key, fallback, min, max) => {
  const value = env[key] ? Number(env[key]) : fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${key} 必须是 ${min} 到 ${max} 的整数`);
  return value;
};

export function loadConfig(env = process.env) {
  const port = int(env, 'PORT', 8080, 0, 65535);
  const origins = (env.PUBLIC_ORIGINS || `http://localhost:${port},http://127.0.0.1:${port}`)
    .split(',').map(s => s.trim()).filter(Boolean).map(s => new URL(s).origin);
  return {
    host: env.HOST || '127.0.0.1',
    port,
    origins: new Set(origins),
    secureCookies: origins.every(o => o.startsWith('https:')),
    trustProxy: env.TRUST_PROXY === '1',
    gameHost: env.GAME_HOST || '127.0.0.1',
    gamePort: int(env, 'GAME_PORT', 25565, 1, 65535),
    gameDir: env.GAME_DIR ? path.resolve(env.GAME_DIR) : '',
    inviteCode: env.INVITE_CODE || '',
    allowGuest: env.ALLOW_GUEST === '1',
    dataDir: path.resolve(env.DATA_DIR || './data'),
    maxConnections: int(env, 'MAX_CONNECTIONS', 64, 1, 1000),
    maxPerIp: int(env, 'MAX_PER_IP', 8, 1, 1000),
    // 正常客户端约 60 条 MOVE/秒，外加语音 50 条、VR 姿态 25 条。进场时会突发上百条 FETCH。
    linesPerSecond: int(env, 'LINES_PER_SECOND', 300, 1, 100000),
    lineBurst: int(env, 'LINE_BURST', 900, 1, 100000),
    bytesPerSecond: int(env, 'BYTES_PER_SECOND', 64 * 1024, 1024, 1 << 30),
    byteBurst: int(env, 'BYTE_BURST', 256 * 1024, 1024, 1 << 30),
  };
}
