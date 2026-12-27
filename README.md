# Skybox 网页端后端

[![测试](https://github.com/tasksljz/skybox-web-backend/actions/workflows/test.yml/badge.svg)](https://github.com/tasksljz/skybox-web-backend/actions/workflows/test.yml)

    浏览器  ──WebSocket /play──▶  Node.js 后端  ──TCP──▶  SkyboxServer（原版 C++）

- **网关**：浏览器不能直连 TCP，由后端转发。协议内容不变（protocol 13）。
- **登录**：原版只认名字、不验身份。后端用登录账号改写 HELLO，网页端无法冒名。
- **守护**：启动、重启、存盘退出 SkyboxServer。
- **3D 网页客户端**：把原版 C++ 客户端编译成 WebAssembly，画面、建造、载具、地图、背包都与桌面版相同。

需要 Node.js 26 或更高版本。没有第三方依赖，不用 `npm install`。

## 启动

1. 编译 Linux 版服务端（Windows 上跳过，直接用官方发布包）：

       apt install clang python3 libpython3-dev
       git clone https://github.com/ChrisToumanian/Skybox
       ./linux-server/build.sh ./Skybox ./game

2. 编译网页客户端（Ubuntu 24.04；其他系统可从 GitHub Actions 的 `web-client-build` 下载，解压到 `public/play/build/`）：

       apt install lld wasi-libc libc++-dev-wasm32 libclang-rt-dev-wasm32
       ./web-client/build.sh ./Skybox

3. `cp .env.example .env`，设置 `GAME_DIR=./game` 和 `INVITE_CODE=<你的邀请码>`。
4. `npm start`，打开 http://localhost:8080 。

用命令行管理账号（可在后端运行时使用）：

    npm run user -- add Chris
    npm run user -- passwd Chris
    npm run user -- remove Chris
    npm run user -- list

## 操作

与桌面版一致：WASD 移动，Shift 跑，空格跳，右键拖动转视角，滚轮缩放（拉到最近是第一人称），E 背包，Tab 建造，M 地图，Enter 聊天，左键使用物体，Esc 菜单。F3 显示帧率。

手机：左侧摇杆移动，拖动画面转视角，点按使用物体，双指缩放。建议横屏。

画质会按帧率自动调整分辨率。网址加 `?scale=1` 可固定，加 `?stats` 直接显示性能数据。

尚未移植：语音聊天、VR。

## 临时测试环境

在 GitHub 的 Actions 页面选“临时测试环境”，点 Run workflow。几分钟后，仓库首页的 Deployments 会出现一个 `trycloudflare.com` 地址，任何人打开即可以游客身份进入，到时间自动关闭，数据不保留。

也可以在自己的电脑上运行（需安装 cloudflared）：

    GAME_DIR=./game npm run preview

它只适合短期测试，长期使用请正式部署。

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

## 网页客户端的实现

`web-client/` 不含上游代码，只在编译时提供一套浏览器版的系统接口：

| 上游使用 | 替换为 |
|---|---|
| OpenGL 3.3 | WebGL2（`public/play/gl.js`） |
| GDI+ 界面绘制 | Canvas 2D（`gdi.js`） |
| Winsock | WebSocket（`host.js`） |
| XAudio2 | Web Audio（`audio.js`） |
| `std::async` 地形任务 | Web Worker（`terrain-worker.js`、`worker.cpp`） |
| Win32 窗口消息 | 键盘、鼠标、触摸事件（`main.js`） |
| 文件 | 内存，配置存 localStorage，模型缓存在 IndexedDB |

`prepare.js` 会裁掉上游 `main.cpp` 里的截图测试代码；上游改动导致对不上时，构建会直接报错。

`debug.html` 是不依赖 WASM 的 2D 联机调试页。

关闭码：1008 违规或超频，4000 游戏服务端断开，4001 账号在别处登录，4002 游戏服务端未启动，4003 登录失效。

## 对上游的改动

`patches/apply.js` 在构建时把改动打到源码副本上，服务端和网页客户端共用：

- **站立高度**：船和摆设按模型真实外形判断落脚点。上游按长方体包围盒计算，人会悬在船的上方。
- **模型细节**：家具、建筑构件、车船等模型的弯曲部分自动加面，近处的人物、树木和石头也用更多的面；远处换回原面数。
- **画面**：修正环境阴影产生的重影和黑点，改进抗锯齿，颜色略微加深。

站立高度的规则要求两端一致，因此网页客户端应配合本项目编译的服务端使用；连到官方原版服务端时，站在船上会被拉回原来的高度。

## 代码结构

| 文件 | 作用 |
|---|---|
| `src/websocket.js` | WebSocket 协议（RFC 6455）实现 |
| `src/gateway.js` | 转发、身份改写、限流、反压、顶号 |
| `src/accounts.js` | 账号与会话，`node:sqlite` |
| `src/http.js` | 登录接口、静态文件 |
| `src/game-process.js` | 守护 SkyboxServer |
| `src/config.js` | 全部配置项与默认值 |
| `public/play/` | 网页客户端的 JS |
| `web-client/` | 编译 WASM 的兼容层与构建脚本 |
| `linux-server/` | Win32 兼容层与构建脚本 |
| `patches/` | 对上游的改动，构建时打在源码副本上，上游仓库不动 |

## 测试

    npm test                                       # 后端单元测试
    GAME_DIR=./game npm run test:game              # 连真实服务端的端到端测试
    GAME_DIR=./game npm run test:client            # 用 Chrome 测试网页客户端
    ./linux-server/test-boats.sh Skybox game       # 站在船上不悬空、不漏底
    ./linux-server/test-upstream.sh Skybox game    # 上游自带的集成测试

每次推送会在 GitHub Actions 上自动运行以上各项。

## 许可证

MIT，见 [LICENSE](LICENSE)。

本项目配合 [Skybox](https://github.com/ChrisToumanian/Skybox)（MIT，Copyright (c) 2026 Chris Toumanian）使用，是独立的第三方项目，非官方出品。仓库不包含 Skybox 的源码和素材。分发由 `linux-server/build.sh` 编译出的服务端时，请附上 Skybox 的许可证。
