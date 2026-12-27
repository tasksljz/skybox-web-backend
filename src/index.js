import { startApp } from './app.js';
import { loadConfig } from './config.js';
import { GameProcess } from './game-process.js';

const config = loadConfig();
const app = await startApp(config);
const game = config.gameDir ? new GameProcess(config.gameDir) : null;
console.log(`后端已启动: http://${config.host}:${app.port}  ->  游戏服务端 ${config.gameHost}:${config.gamePort}`);
if (!config.inviteCode) console.log('网页注册已关闭。用 npm run user -- add <用户名> 建号，或设置 INVITE_CODE。');

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
  if (stopping) return;
  stopping = true;
  console.log('正在存盘并退出…');
  await Promise.all([app.close(), game?.stop()]);
  process.exit(0);
});
