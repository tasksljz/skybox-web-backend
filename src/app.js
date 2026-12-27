import http from 'node:http';
import { Accounts } from './accounts.js';
import { Gateway } from './gateway.js';
import { createHandler } from './http.js';

/** 组装并监听。返回的 port 是实际端口（配置为 0 时由系统分配）。 */
export async function startApp(config) {
  const accounts = new Accounts(config.dataDir);
  const gateway = new Gateway({ config, accounts });
  const server = http.createServer({ requestTimeout: 15000 }, createHandler({ config, accounts, gateway }));
  server.on('upgrade', (req, socket, head) => gateway.upgrade(req, socket, head));
  await new Promise((resolve, reject) => server.once('error', reject).listen(config.port, config.host, resolve));
  return {
    accounts, gateway, port: server.address().port,
    async close() {
      gateway.close();
      const closed = new Promise(resolve => server.close(resolve));
      server.closeIdleConnections();
      setTimeout(() => server.closeAllConnections(), 2500).unref();
      await closed;
      accounts.close();
    },
  };
}
