import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

/** 启动并守护 SkyboxServer。异常退出后按 1、2、4…30 秒退避重启。 */
export class GameProcess {
  stopping = false;
  delay = 1000;
  constructor(dir) { this.dir = dir; this.start(); }
  start() {
    const windows = process.platform === 'win32';
    const started = Date.now();
    const child = this.child = spawn(path.join(this.dir, windows ? 'SkyboxServer.exe' : 'SkyboxServer'), windows ? ['--headless'] : [], {
      cwd: this.dir, stdio: ['pipe', 'pipe', 'pipe'],
      detached: !windows, // 独立进程组：Ctrl+C 只到 Node，由 stop() 让游戏存盘后退出
    });
    child.stdin.on('error', () => {});
    for (const stream of [child.stdout, child.stderr])
      readline.createInterface({ input: stream }).on('line', line => console.log('[game]', line));
    this.exited = new Promise(resolve => {
      const done = why => {
        resolve();
        if (this.stopping) return;
        if (Date.now() - started > 60000) this.delay = 1000;
        console.error(`[game] 已退出（${why}），${this.delay / 1000} 秒后重启`);
        this.timer = setTimeout(() => this.start(), this.delay);
        this.delay = Math.min(30000, this.delay * 2);
      };
      child.once('error', e => done(e.message));
      child.once('exit', (code, signal) => done(signal ?? `代码 ${code}`));
    });
  }
  /** 通知存盘退出，最多等 10 秒。 */
  async stop() {
    this.stopping = true;
    clearTimeout(this.timer);
    if (process.platform === 'win32') this.child.kill(); else this.child.stdin.write('quit\n');
    const force = setTimeout(() => this.child.kill('SIGKILL'), 10000);
    await this.exited;
    clearTimeout(force);
  }
}
