# 忍者之夜

4–11 人中文联机桌游。选择一张忍者牌，向左传牌，利用秘密情报和协作让自己所属的阵营胜出。个人荣誉在轮末达到 10 点后，最高分玩家获胜。

[游戏规则 v1.0](RULES.md) · [项目设计](DESIGN.md) · [正式卡牌插画](assets/art) · [MIT 许可证](LICENSE)

## Windows 单文件版

[下载 NinjaNight.exe（Windows x64）](https://github.com/fortunateller/ninja-night/releases/latest/download/NinjaNight.exe)

在 Windows 10 或 11 x64 上双击 `NinjaNight.exe`。程序内置 Node.js、联机服务和网页资源，首次运行会将运行时解压到 `%LOCALAPPDATA%\NinjaNight\runtime`，随后打开默认浏览器。只需房主运行程序，其他玩家可以直接使用浏览器。

- 房主在网页中建房，把窗口中的局域网地址和房间码发给同一网络的朋友。若要分享邀请链接，请从局域网地址进入房间后复制链接。
- 保持启动窗口运行。点击「停止服务」或关闭窗口即可退出。默认端口为 3000，可通过环境变量 `PORT` 修改。
- 房间和对局数据保存在 `%LOCALAPPDATA%\NinjaNight\data\ninja-night.sqlite`。同一台电脑上重新启动后，通过原链接及浏览器会话可恢复对局。

从源码构建 Windows 版需使用 Node.js 24 x64、Python 3 与 Pillow、Windows 的 .NET Framework 4.8 C# 编译器。运行 `npm ci` 后执行 `npm run package:windows`，生成 `release/NinjaNight.exe`。首次打包会下载对应版本的 Node.js 许可证。运行 `node scripts/windows/check.mjs` 可验证独立启动、会话恢复和四人浏览器对局。

## 从源码启动游戏

需要 Node.js 22.13 或更高版本，推荐 Node.js 24 LTS。在项目根目录执行以下命令。

```powershell
npm ci
npm run build
npm start
```

Windows 如果限制运行 npm.ps1，可把命令中的 `npm` 换成 `npm.cmd`。首次安装和源码修改后需重新构建。已经安装依赖并构建过时，直接运行 `npm start`。按 Ctrl+C 停止服务。

1. 在本机打开 [http://localhost:3000](http://localhost:3000)，输入昵称，创建房间。
2. 同一局域网的朋友打开服务启动时打印的局域网地址，输入昵称与房间码。也可以先用该局域网地址打开游戏，再从房间复制邀请链接。邀请地址应是其他玩家可以访问的服务器地址。
3. 人数达到 4–11 人后，所有玩家点击「准备」，房主点击「开始游戏」。默认每次行动 45 秒，房主可调整或关闭限时。修改设置后需要重新准备。
4. 同一浏览器配置文件中的多个标签页共用一个座位。本机多开测试时使用不同浏览器或独立浏览器配置文件。刷新或返回原房间链接会恢复该浏览器的座位。
5. 开局后先完成两次轮选。夜间点击手牌选择要亮出的牌，可多选，再点「锁定亮牌」。无牌或选择放弃时点击「跳过本阶段」。查验与攻击直接点击桌面座位，确认目标后按提示处理后续选择。查验结果在「私密情报」中可回看。
6. 出局者仍可在聊天中发言。所有人确认轮末结算后进入下一夜。最终结算后，房主可带全员返回房间再开一局。

## 本地开发与验证

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 前端与联机服务，访问 http://localhost:5173 |
| `npm run typecheck` | 检查 TypeScript |
| `npm test` | 运行规则、接口、联机、持久化与断线恢复测试 |
| `npm run build` | 构建 `apps/web/dist` 与 `dist/server.mjs` |
| `npm run test:e2e` | 使用 Playwright 在隔离浏览器会话中运行 4、5、7、11 人完整对局 |
| `npm run test:e2e -- 7` | 只运行 7 人对局 |

浏览器测试需先构建。测试脚本会使用已安装的 Windows Chrome 或 Edge，也可通过 `NINJA_CHROME` 指定浏览器可执行文件路径。其他环境可用 `npx playwright install chromium` 安装 Chromium。测试使用临时端口和内存数据库，截图存放于 `test-results/`。

正式插画已经打包在 `assets/art`。重新生成插画需安装 Python、Pillow 和 NumPy，再运行 `python scripts/render-art.py`，并重新构建前端。

## 服务与部署

单进程 Fastify 提供静态页面、HTTP 房间接口及 Socket.IO 通信。服务端同步处理房间内命令，使用 SQLite WAL 在同一个事务中保存状态、事件和指令回执。每个连接只收到本座位的私有数据及桌面公开信息。刷新时恢复完整快照，后续按版本更新，缺失版本时重新同步。

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址。设为 `127.0.0.1` 时仅供本机访问 |
| `PORT` | `3000` | 联机服务端口 |
| `NINJA_DATA_FILE` | `data/ninja-night.sqlite` | SQLite 文件路径，需有写入权限 |
| `NINJA_WEB_DIR` | `apps/web/dist` | 构建后网页目录 |
| `TRUST_PROXY` | `0` | 在受信任的反向代理后设为 1，按代理转发的协议和主机名处理请求 |

- 同一房间的浏览器使用同一个服务地址。会话凭证以 HttpOnly Cookie 保存，房间码只用于定位房间。浏览器清除 Cookie 后无法恢复原座位。
- 全员离线时暂停对局。其他玩家仍在场时，持续离线 90 秒的玩家按规则自动操作。所有人离线超过 24 小时的房间会被清理。服务重启后，玩家重新连接即可恢复保存的对局。
- 公网部署使用独立域名、HTTPS 和支持 WebSocket 的反向代理。将 `/` 下全部请求转发到同一个 Node.js 实例，保留 Host、X-Forwarded-Proto 和 WebSocket Upgrade 头。部署时保留数据库目录，使用 `GET /api/health` 检查服务状态。

## 许可与来源

本项目的原创代码、美术与文档采用 [MIT 许可证](LICENSE)。原桌游 *Night of the Ninja* 由 Justin Gary 设计、Brotherwise Games 发行，原游戏名称、商标及第三方素材的权利归各自权利人所有。规则来源见 [规则文档](RULES.md)。
