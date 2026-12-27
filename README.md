# Skybox 网页端后端

[![测试](https://github.com/tasksljz/skybox-web-backend/actions/workflows/test.yml/badge.svg)](https://github.com/tasksljz/skybox-web-backend/actions/workflows/test.yml)

    浏览器  ──WebSocket /play──▶  Node.js 后端  ──TCP──▶  SkyboxServer（原版 C++）

- **网关**：浏览器不能直连 TCP，由后端转发。协议内容不变（protocol 13）。
- **登录**：原版只认名字、不验身份。后端用登录账号改写 HELLO，网页端无法冒名。
- **守护**：启动、重启、存盘退出 SkyboxServer。
- **托管**：`public/` 下的网页和 WASM，已带多线程所需的跨源隔离响应头。

需要 Node.js 26 或更高版本。没有第三方依赖，不用 `npm install`。

## 启动

1. 编译 Linux 版服务端（Windows 上跳过，直接用官方发布包）：

       apt install clang python3 libpython3-dev
       git clone https://github.com/ChrisToumanian/Skybox
       ./linux-server/build.sh ./Skybox ./game

2. `cp .env.example .env`，设置 `GAME_DIR=./game` 和 `INVITE_CODE=<你的邀请码>`。
3. `npm start`，打开 http://localhost:8080 。

用命令行管理账号（可在后端运行时使用）：

    npm run user -- add Chris
    npm run user -- passwd Chris
    npm run user -- remove Chris
    npm run user -- list

## 上线前必读

- **游戏端口只留在本机。** `world.yaml` 的 `bind` 必须是 `127.0.0.1`。直接连 25565 会绕过登录，任何人都能冒用管理员名字。官方 Windows 包默认是 `0.0.0.0`，要手动改。
- **先注册管理员账号，再把名字写进 `admins.yaml`。** 顺序反了，别人可能抢注这个名字。
- **用 HTTPS。** 把 `PUBLIC_ORIGINS` 设为 `https://你的域名`，前面放反向代理，并设 `TRUST_PROXY=1`。Nginx 示例：

      location / {
          proxy_pass http://127.0.0.1:8080;
          proxy_http_version 1.1;
          proxy_set_header Upgrade $http_upgrade;
          proxy_set_header Connection $connection_upgrade;
          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
          proxy_read_timeout 60s;
      }
      # http 块内：
      map $http_upgrade $connection_upgrade { default upgrade; '' close; }

## 服务端与 WASM 客户端必须算出同一个世界

地形不经网络传输，两端各自用种子计算。有两处会导致不一致，`linux-server/build.sh` 已处理，编 WASM 客户端时要用同样的设置：

- **编译器**：植被代码依赖函数参数求值顺序，统一用 Clang。
- **sin/cos**：河道计算对最后一位误差敏感，各平台数学库不同会让河流改道，高度差可达上百米。统一加
  `-ffp-contract=off -include compat/detmath.hpp`。

因此，由 Windows 官方版创建的存档换到这个 Linux 版后，个别河道附近的地面可能变化，换之前先备份。

## 浏览器端接口

`public/skybox-net.js` 对应 C++ 的 `Channel`：

    const net = new SkyboxConnection();
    net.addEventListener('line', e => …);    // 一行协议文本
    net.addEventListener('binary', e => …);  // {kind:'icon'|'chunk', slot, offset, bytes}
    net.addEventListener('close', e => …);   // {code, reason}
    net.send('MOVE', seq, yaw, forward, strafe, sprint, vertical, pitch, waterJump);

关闭码：1008 违规或超频，4000 游戏服务端断开，4001 账号在别处登录，4002 游戏服务端未启动，4003 登录失效。

`index.html` 和 `debug.js` 是 2D 联机调试页，正式客户端完成后可替换。

## 代码结构

| 文件 | 作用 |
|---|---|
| `src/websocket.js` | WebSocket 协议（RFC 6455）实现 |
| `src/gateway.js` | 转发、身份改写、限流、反压、顶号 |
| `src/accounts.js` | 账号与会话，`node:sqlite` |
| `src/http.js` | 登录接口、静态文件 |
| `src/game-process.js` | 守护 SkyboxServer |
| `src/config.js` | 全部配置项与默认值 |
| `linux-server/` | Win32 兼容层与构建脚本，不改上游源码 |

## 测试

    npm test                                       # 后端单元测试
    GAME_DIR=./game npm run test:game              # 连真实服务端的端到端测试
    ./linux-server/test-upstream.sh Skybox game    # 上游自带的集成测试

每次推送会在 GitHub Actions 上自动运行以上三项。

## 许可证

MIT，见 [LICENSE](LICENSE)。

本项目配合 [Skybox](https://github.com/ChrisToumanian/Skybox)（MIT，Copyright (c) 2026 Chris Toumanian）使用，是独立的第三方项目，非官方出品。仓库不包含 Skybox 的源码和素材。分发由 `linux-server/build.sh` 编译出的服务端时，请附上 Skybox 的许可证。
