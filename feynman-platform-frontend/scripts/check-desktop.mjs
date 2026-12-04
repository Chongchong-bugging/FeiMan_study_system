// 桌面产物验收：用与 Electron 主进程相同的静态服务 + 反代逻辑，验证打包进 dist-electron 的界面可用。
// 说明：本机受限执行环境无法弹出 GUI 窗口（连 notepad 都会被立即结束），因此这里验证服务层与产物完整性。
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { startDesktopServer } = require('../electron/server.cjs');

const dist = path.resolve(here, '../dist-electron');
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('缺少 dist-electron/index.html，请先运行 npm run build:desktop');

const { server, origin } = await startDesktopServer({ root: dist, backend: process.env.FEYNMAN_BACKEND_URL || 'http://127.0.0.1:3000', port: 0 });
try {
  const home = await fetch(`${origin}/`);
  const html = await home.text();
  console.log('GET / ->', home.status, 'content-type:', home.headers.get('content-type'));
  console.log('CSP 已下发:', Boolean(home.headers.get('content-security-policy')));
  const entry = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  if (!entry) throw new Error('首页没有引用入口脚本');
  const js = await fetch(`${origin}/${entry}`);
  console.log(`入口脚本 ${entry} ->`, js.status, `${Math.round(Number(js.headers.get('content-length') || 0) / 1024)}KB`);
  const spa = await fetch(`${origin}/account`);
  console.log('SPA 回退 /account ->', spa.status, (await spa.text()).includes('<div id="root">') ? '返回应用壳' : '异常');
  const traversal = await fetch(`${origin}/..%2f..%2fpackage.json`);
  console.log('路径穿越防护 ->', traversal.status === 403 || traversal.status === 404 ? `${traversal.status} 已拦截` : `未拦截 ${traversal.status}`);
  let health;
  try {
    const res = await fetch(`${origin}/api/health`);
    health = `${res.status} ${(await res.text()).slice(0, 80)}`;
  } catch (error) {
    health = `不可达：${error.message}`;
  }
  console.log('反代 /api/health ->', health);
} finally {
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
}