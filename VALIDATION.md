# 第十五次课验收记录

验收日期：2026-10-07（Asia/Shanghai）。以 `14th` 为基础建立独立 `15th`，没有修改前一课源码或 Windows 系统 DNS。

## 已完成的检查

| 检查 | 结果与范围 |
| --- | --- |
| 后端 `npm test` | 141 项通过，0 失败；保留 JWT、资料隔离、CRUD、AI/RAG/测评、图谱及 MongoDB DNS 测试，覆盖健康状态、API 404、生产 SPA 路由，以及新增同步去重/版本冲突、AI 多轮训练/取消/引用/HTTP 权限和真实 Mongoose 版本中间件 |
| 前端 `npm test` | 14 项通过，0 失败；保留三维布局与标签测试，覆盖桌面路由、静态资源、来源隔离、上传及 SSE 代理和后端地址校验，新增离线标识、提交依赖与退避检查 |
| 网页生产构建 | Vite 构建通过；生成 manifest、Service Worker 和 Workbox；报告 169 个预缓存条目，约 6.43 MiB |
| 桌面生产构建 | `dist-electron` 构建通过，与 `dist` 分开；没有生成网页 Service Worker |
| PWA 浏览器验收 | Edge 真实浏览器通过：安装资格检查无错误、manifest 图标可读取、离线刷新登录/注册页、离线懒加载、手机布局和 API 不缓存 |
| Windows 应用目录实际运行 | 已打包 EXE 通过：登录、Bearer 令牌转发、深层路由刷新、原生帮助菜单、渲染进程隔离、无 Service Worker 和三维课程示例 |
| 最终 Windows 便携 EXE | `electron:build` 完成，实际启动最终便携文件，通过解压运行、登录页、匿名 API 代理及正常退出检查 |
| 真实数据库与 HTTP 只读检查 | 通过：当前账号 1 个知识点、0 条引用，无跨用户节点；没有创建用户、笔记或调用真实 AI |
| 启动入口 | PowerShell 语法检查通过，使用 UTF-8 BOM 兼容 Windows PowerShell 5.1；后端隐藏运行并记录日志 |
| 打包内容检查 | app.asar 中未包含 `node_modules`、`.env` 或 `vector_store`；主进程、preload 和代理文件与源码逐字一致 |

## 新增创新功能验收

生产 PWA 和已打包 Electron 均运行 `check:innovations` 通过，使用实际界面、Express 路由和业务服务；存储模型与 AI 上游采用隔离测试实现。没有连接真实数据库或收费 AI。

- 已下载笔记断网编辑、500ms 自动草稿、刷新恢复与连续提交依赖。
- 云端版本修改触发冲突，本机内容保留；分别验证另存副本、保留本机与采用云端。
- 服务端已提交但响应丢失：恢复后重试返回回执，笔记没有重复创建。
- PWA 两个同源标签页共享同步队列；按账号切换不显示其他账号本机笔记。
- AI 三轮 SSE 追问与最终缺口报告，训练历史及回答草稿刷新后可恢复；来源和逐字引用可核对。
- AI 中途停止释放处理租约，不保存半轮；回答保留，完成响应丢失后重试不重复调用模型。
- 390px 页面无横向溢出，没有未捕获 JavaScript 错误。
- 桌面初次加载的 `ERR_ABORTED` 导航取消不会误报“页面加载失败”；编辑页刷新使用原生离开确认，随后草稿可恢复。最终 asar 中主进程源码与修复后的文件逐字一致。

可复核结果：`qa/innovations-result.json`、`qa/desktop-innovations-result.json`。新增模型的查询中间件通过真实 Mongoose 执行测试；MongoDB 写入场景由隔离存储模型测试，不替代真实数据库的上线验证。

## PWA 检查细节

- 使用新的普通浏览器配置目录验证安装资格，避免隐私窗口自身禁止安装造成误判。
- manifest 使用 standalone、192/512px 普通图标和 512px maskable 图标；浏览器产生安装提示。
- 等待 Service Worker 完全激活；配置 `clientsClaim` 后当前页面能稳定交由 Worker 控制，新版本仍需用户确认刷新。
- 在新版 Chromium 中同时覆盖请求网络状态与 `navigator.onLine`，验证真实离线请求失败及页面离线提示。
- 离线直接刷新登录页，再进入未访问过的注册页并刷新；懒加载 JS/CSS 也从缓存加载。
- 检查 Cache Storage 的 164 个实际静态缓存 URL，没有 `/api/` 私有数据。
- 在线匿名 API 请求返回 401；离线 API 请求失败，未被替换成缓存数据或 index.html。
- 390px 手机宽度无横向溢出；没有未捕获 JavaScript 错误。测试中预期的匿名 401 与离线请求失败会产生浏览器网络日志。

## Electron 检查细节

使用本机已有 Playwright 启动 `release/win-unpacked/Feynman Learning Platform.exe`，确认 `app.isPackaged === true`。测试使用独立应用配置目录和本机模拟后端，不使用真实账号密码，也不写真实数据库。

- 渲染进程 `process`、`require` 均不可访问；preload 仅提供桌面标记。
- 原生菜单包含文件、编辑、视图、帮助，关于入口可用。
- 模拟登录 POST 经 `/api` 转发，登录后图谱请求携带正确 Bearer 令牌。
- 生产深层路由刷新保持登录状态，不发生文件路径、资源路径或 CORS 错误。
- 展示沿用第十四课的 9 节点 / 11 引用课程示例；示例不写入数据库。
- 桌面未注册 Service Worker，没有未捕获 JavaScript 错误。
- 代理单元测试验证 multipart 请求体和 Content-Type 原样转发，SSE 在首个事件抵达时即可读取，不等待完整回答。

最后直接运行 `release/Feynman-Learning-1.0.0-x64.exe`，确认便携封装能解压并启动应用；通过独立调试连接查看登录页和桌面标记，匿名 API 返回模拟后端的 401，关闭窗口后便携进程以 0 退出。

最终文件大小为 102,176,059 字节（97.44 MiB）。SHA256：

```text
b375971fdd016b5aceb14c46f3f0dfe2ecc36ac557e831056e94a5547715da25
```

同目录 `SHA256SUMS.txt` 保存校验值。前端 `package.json` 的依赖与锁文件根条目一致。

## DNS 与依赖下载

MongoDB DNS 配置文件与 `14th` 的 SHA256 一致，公共 DNS 为 `119.29.29.29`、`223.5.5.5`。SRV/TXT 与数据库节点地址解析都沿用该方案；原主机名、TLS SNI 和证书校验保留。本地 MongoDB 仍走系统解析。

受限沙盒中的 DNS 请求曾无法完成；授权网络执行后，真实 MongoDB + 图谱 HTTP 只读检查通过。没有修改 Windows DNS、hosts、全局 npm registry 或 TLS 校验。

npm 依赖从官方 registry 下载。Electron 官方运行时下载连接失败后，使用临时国内镜像下载 Electron 44.6.0，并通过 npm 包内官方 SHA256 校验。electron-builder 26.15.3 的工具缓存采用绝对路径，避免解压工具切换工作目录后无法找到缓存中的可执行文件。

## 截图

- `feynman-platform-frontend/qa/pwa-online.png`：生产 PWA 页面。
- `feynman-platform-frontend/qa/pwa-offline-mobile.png`：390px 离线注册页及状态提示。
- `feynman-platform-frontend/qa/electron-universe.png`：已打包桌面程序的三维课程示例。
- `feynman-platform-frontend/qa/portable-login.png`：最终便携 EXE 实际运行的登录页。

新增截图：

- `qa/offline-conflict.png`：本机与云端内容比较及三种冲突处理。
- `qa/training-report.png`、`qa/training-mobile.png`：三轮追问、原文来源和知识缺口报告。
- `qa/desktop-offline-conflict.png`、`qa/desktop-training-report.png`：已打包桌面程序运行新增功能。

## 验证边界

本次未使用真实模型执行音频转录或 AI 回答；相关业务回归由原有后端测试覆盖。PWA 已验证安装资格和安装提示，没有替用户在系统中永久安装浏览器 PWA。手机验证使用浏览器尺寸模拟，没有在真实 iOS/Android 设备上安装；移动设备需要可信 HTTPS。

当前交付平台为 Windows x64；macOS/Linux 目标仅配置，未跨系统验证。课堂构建未配置发布证书。Three.js、图谱与 Mermaid 的部分构建分块仍有超过 500kB 的提示，构建成功。
