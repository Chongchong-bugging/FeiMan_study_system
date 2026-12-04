// PWA 验收：真实浏览器里安装 Service Worker，然后断网刷新，确认离线仍能打开界面。
// 用法：node scripts/check-pwa.mjs   （需要先 npm run build 生成 dist）
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'sw.js'))) throw new Error('缺少 dist/sw.js，请先运行 npm run build');
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!fs.existsSync(edge)) throw new Error(`找不到浏览器：${edge}`);

const { startDesktopServer } = require(path.join(root, 'electron/server.cjs'));
const { server, origin } = await startDesktopServer({ root: dist, backend: process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000', port: 0 });
const debugPort = 9400 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-pwa-'));
const browser = spawn(edge, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'], { stdio: 'ignore', windowsHide: true });

const until = async (predicate, message, timeout = 20000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 150)); }
  throw new Error(message);
};

async function connect() {
  let info;
  await until(async () => {
    try { info = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json(); return true; } catch { return false; }
  }, '浏览器调试端口没有就绪');
  const socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const entry = message.id && pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(`${message.error.message} (${message.error.code})`));
    else entry.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { socket, send };
}

let socket;
let send;
try {
  ({ socket, send } = await connect());
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');

  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const loaded = async () => (await evaluate('document.readyState')) === 'complete';

  await call('Page.navigate', { url: `${origin}/` });
  await until(loaded, '首屏没有加载完成');

  const manifest = await evaluate("fetch('/manifest.webmanifest').then(async r => r.ok && (await r.json()).name)");
  assert.equal(manifest, '费曼学习平台', 'manifest 没有按 application/manifest+json 提供');
  await call('Page.reload');
  await until(loaded, '刷新后没有加载完成');

  let state = 'unknown';
  await until(async () => {
    state = await evaluate('navigator.serviceWorker.ready.then(r => (r.active && r.active.state) || "none")');
    return state === 'activated';
  }, `Service Worker 未激活：${state}`, 25000);
  const controlled = await evaluate('Boolean(navigator.serviceWorker.controller)');
  assert.ok(controlled, '页面没有被 Service Worker 接管');
  const caches = await evaluate('caches.keys()');
  assert.ok(caches.length > 0, '没有创建任何缓存');

  await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await call('Page.reload');
  await until(loaded, '断网刷新后页面没有加载完成', 15000);
  const offline = await evaluate('({ title: document.title, text: document.body.innerText.replace(/\\s+/g, " ").trim().slice(0, 160), shell: Boolean(document.querySelector("#root")) })');
  assert.ok(offline.shell, '离线时没有渲染应用根节点');
  assert.ok(offline.text.length > 10, `离线页面是空白的：${JSON.stringify(offline)}`);

  console.log(`通过：manifest「${manifest}」、Service Worker ${state}、缓存 ${caches.length} 个。`);
  console.log(`离线刷新后仍能渲染：${offline.text}`);
} finally {
  try { await send('Browser.close'); } catch { /* 浏览器可能已退出 */ }
  try { socket?.close(); } catch { /* 忽略关闭错误 */ }
  browser.kill();
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await new Promise(resolve => setTimeout(resolve, 500));
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Edge 仍有句柄未释放时保留临时目录，不影响验收结论。
    console.warn(`临时浏览器配置未清理：${profile}`);
  }
}