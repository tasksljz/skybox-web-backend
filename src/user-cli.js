// 用法: npm run user -- list | add <名字> | passwd <名字> | remove <名字>
// 可在后端运行时使用。改密码或删号后，已在线的连接会在 15 秒内断开。
import readline from 'node:readline';
import { Accounts, AccountError } from './accounts.js';
import { loadConfig } from './config.js';

const [command, name] = process.argv.slice(2);
const accounts = new Accounts(loadConfig().dataDir);

function askPassword() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    rl.on('close', () => reject(new AccountError('已取消')));
    rl.question('密码（至少 8 位，输入时不显示）: ', answer => { resolve(answer); rl.close(); console.log(); });
    rl._writeToOutput = () => {}; // 不回显
  });
}
try {
  if (command === 'list') for (const n of accounts.list()) console.log(n);
  else if (command === 'add' && name) console.log('已创建', await accounts.create(name, await askPassword()));
  else if (command === 'passwd' && name) { await accounts.setPassword(name, await askPassword()); console.log('已修改'); }
  else if (command === 'remove' && name) console.log(accounts.remove(name) ? '已删除' : '没有这个用户');
  else { console.error('用法: npm run user -- list | add <名字> | passwd <名字> | remove <名字>'); process.exitCode = 1; }
} catch (e) {
  if (!(e instanceof AccountError)) throw e;
  console.error(e.message); process.exitCode = 1;
} finally { accounts.close(); }
