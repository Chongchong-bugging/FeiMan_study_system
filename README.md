# 费曼学习平台 · 第十五次课

本项目承接 `项目/14th`，在 Node.js + Express + MongoDB + React/Vite 的学习平台基础上，补齐**跨平台交付**：Web PWA、Electron 桌面端、Docker 编排与一键启动脚本。

仓库内容为第十五次课的完整工程源码，包含前端、后端、课程示例与验收记录 `VALIDATION.md`。

## 目录结构

```
.
├── feynman-platform-backend    Express 5 + Mongoose 9 API（JWT 认证、AI/RAG、测评、图谱、同步）
├── feynman-platform-frontend   React 19 + Vite 7 前端；同时产出 PWA 与 Electron 桌面构建
├── examples                    课程示例数据（图谱、React Hooks、Vue Composition API）
├── docker-compose.yml          MongoDB + 后端 + 前端一键编排
├── Dockerfile.backend          后端镜像
├── Dockerfile.frontend         前端镜像（构建后由后端同源托管）
├── Start-Desktop.ps1/.cmd      Windows 一键启动桌面端（含后端隐藏启动与健康检查）
└── VALIDATION.md               第十五次课验收记录与可复核结果
```

## 启动

需要 Node.js、npm，以及可连接的 MongoDB。在 `feynman-platform-backend` 中复制 `.env.example` 为 `.env`，填写 `MONGO_URI`、至少 32 字符的 `JWT_SECRET`，以及（如需 AI 功能）千帆 `QIANFAN_*` 配置。

后端：

```powershell
cd .\feynman-platform-backend
npm install
npm start
```

前端（Web / PWA）：

```powershell
cd .\feynman-platform-frontend
npm install
npm run dev
```

默认打开 <http://localhost:5173>，开发服务器把 `/api` 代理到 `http://127.0.0.1:3000`。地址不同时，在前端目录创建 `.env.local` 并设置 `VITE_API_BASE_URL` / `API_PROXY_TARGET`。

桌面端：

```powershell
cd .\feynman-platform-frontend
npm run electron:dev     # 开发模式
npm run electron:build   # 生成 Windows 便携 EXE 到 release\
```

打包完成后，可在仓库根目录运行 `Start-Desktop.ps1` 或双击 `Start-Desktop.cmd`，脚本会检查 3000 端口、隐藏启动后端并拉起桌面程序。

Docker：

```powershell
copy feynman-platform-backend\.env.example feynman-platform-backend\.env
docker compose up -d          # 查看：docker compose logs -f；停止：docker compose down
```

## 测试与校验

```powershell
cd .\feynman-platform-backend ; npm test        # 141 项
cd .\feynman-platform-frontend ; npm test       # 14 项
npm run build                                   # Web / PWA 生产构建
npm run check:innovations                       # 创新功能（同步、冲突、AI 多轮等）验收
```

第十五次课的实际验收范围（浏览器 PWA、Electron 原生菜单与进程隔离、离线缓存、390px 布局、最终便携 EXE 启动）记录在 [VALIDATION.md](./VALIDATION.md)。

## 未纳入仓库的内容

以下内容体积大或属于本机私有数据，已被 `.gitignore` 排除，可依上述命令重新生成：

| 内容 | 说明 |
| --- | --- |
| `node_modules/` | 依赖，`npm install` 重新安装 |
| `.npm-cache/`、`.electron-cache/`、`.builder-cache/`、`.esbuild-tmp/` | 本地构建缓存 |
| `dist/`、`dist-electron/`、`release/` | 构建产物与便携 EXE（约 476 MB） |
| `feynman-platform-backend/.env` | 数据库连接、JWT 与 AI 密钥，只保存在本机 |
| `feynman-platform-backend/vector_store/` | 私有资料向量，只保存在本机 |
| `qa/` | 验收截图等中间产物 |

## 课程历史

| 提交 | 说明 |
| --- | --- |
| 本次提交 | 第十五次课：PWA + Electron 桌面端 + Docker 部署 |
| `81ee6e7` | 第五次课：前端登录认证与受保护路由 |
| `9706d0c` | 第四次课：React+Vite 前端与 Express 后端 |

> 本仓库源码来自课程目录 `项目/15th`，未修改第十四次课的原始目录。