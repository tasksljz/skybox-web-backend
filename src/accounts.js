import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { reservedName, validName } from './protocol.js';

const scrypt = promisify(scryptCallback);
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const WEEK = 7 * 24 * 3600 * 1000;
const sha = s => createHash('sha256').update(s).digest();

export class AccountError extends Error {}

/**
 * 账号和会话，存于 SQLite。密码用 scrypt 加盐哈希，会话只存令牌的哈希。
 * 命令行工具可以在后端运行时直接改库，改动立即生效。
 */
export class Accounts {
  constructor(dir, now = Date.now) {
    this.now = now;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'skybox.db');
    fs.closeSync(fs.openSync(file, 'a', 0o600)); // 先按私有权限建文件，SQLite 的附属文件会沿用
    const db = this.db = new DatabaseSync(file, { timeout: 3000 });
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        name       TEXT PRIMARY KEY COLLATE NOCASE,
        salt       BLOB NOT NULL,
        hash       BLOB NOT NULL,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash BLOB PRIMARY KEY,
        name       TEXT NOT NULL COLLATE NOCASE REFERENCES users(name) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS sessions_by_name ON sessions(name);
    `);
    this.sql = {
      find: db.prepare('SELECT name, salt, hash FROM users WHERE name = ?'),
      list: db.prepare('SELECT name FROM users ORDER BY name'),
      insert: db.prepare('INSERT INTO users (name, salt, hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING'),
      update: db.prepare('UPDATE users SET salt = ?, hash = ? WHERE name = ?'),
      remove: db.prepare('DELETE FROM users WHERE name = ?'),
      issue: db.prepare('INSERT INTO sessions (token_hash, name, expires_at) VALUES (?, ?, ?)'),
      resolve: db.prepare('SELECT u.name FROM sessions s JOIN users u ON u.name = s.name WHERE s.token_hash = ? AND s.expires_at > ?'),
      revoke: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
      revokeAll: db.prepare('DELETE FROM sessions WHERE name = ?'),
      prune: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    };
    // 用户名不存在时也做一次同样的计算，避免从响应时间判断账号是否存在
    this.decoy = { salt: randomBytes(16), hash: randomBytes(32) };
  }
  close() { this.db.close(); }
  has(name) { return !!this.sql.find.get(String(name)); }
  list() { return this.sql.list.all().map(u => u.name); }

  static async #hash(name, password) {
    if (!validName(name)) throw new AccountError('用户名只能用 1–16 位字母、数字、下划线或连字符');
    if (reservedName(name)) throw new AccountError('这个用户名是保留的');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new AccountError('密码长度需为 8–128 位');
    const salt = randomBytes(16);
    return { salt, hash: await scrypt(password, salt, 32, COST) };
  }
  /** 建号。名字不区分大小写地唯一，但保留注册时的写法：上游按大小写精确匹配存档和管理员。 */
  async create(name, password) {
    if (this.has(name)) throw new AccountError('用户名已被使用');
    const { salt, hash } = await Accounts.#hash(name, password);
    if (!this.sql.insert.run(name, salt, hash, this.now()).changes) throw new AccountError('用户名已被使用');
    return name;
  }
  /** 改密码，并让该用户的所有登录失效。 */
  async setPassword(name, password) {
    const { salt, hash } = await Accounts.#hash(name, password);
    if (!this.sql.update.run(salt, hash, name).changes) throw new AccountError('没有这个用户');
    this.sql.revokeAll.run(name);
  }
  async login(name, password) {
    if (typeof name !== 'string' || typeof password !== 'string' || password.length > 128) return null;
    const user = this.sql.find.get(name), { salt, hash } = user ?? this.decoy;
    const ok = timingSafeEqual(await scrypt(password, salt, 32, COST), hash);
    // 计算期间密码可能刚被修改，重新核对
    const current = ok && user && this.sql.find.get(name);
    return current && timingSafeEqual(current.hash, hash) ? this.issue(user.name) : null;
  }
  issue(name) {
    const token = randomBytes(32).toString('base64url');
    this.sql.prune.run(this.now());
    this.sql.issue.run(sha(token), name, this.now() + WEEK);
    return { token, name, maxAge: WEEK / 1000 };
  }
  /** 返回登录用户名，无效则为 null。 */
  resolve(token) { return token ? this.sql.resolve.get(sha(token), this.now())?.name ?? null : null; }
  logout(token) { if (token) this.sql.revoke.run(sha(token)); }
  remove(name) { return !!this.sql.remove.run(name).changes; }
}
