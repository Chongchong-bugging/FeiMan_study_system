// 抓取实训报告用的运行截图：以 Edge headless + CDP 打开桌面端同款静态服务（dist + /api 反代）。
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const { startDesktopServer } = require('../electron/server.cjs');
const outDir = path.join(root, 'qa');
fs.mkdirSync(outDir, { recursive: true });

const EMAIL = process.env.FEYNMAN_EMAIL || 'xiaowu@qq.com';
const PASSWORD = process.env.FEYNMAN_PASSWORD || '12345678';
const BACKEND = process.env.FEYNMAN_BACKEND || 'http://127.0.0.1:3000';

const login = await fetch(`${BACKEND}/api/users/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD })
});
if (!login.ok) throw new Error(`登录失败 ${login.status}: ${await login.text()}`);
const auth = await login.json();
console.log('登录成功:', auth.user?.username, auth.user?.id);

const { server, origin } = await startDesktopServer({ root: path.join(root, 'dist'), backend: BACKEND, port: 0 });

const edge = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].find(candidate => fs.existsSync(candidate));
if (!edge) throw new Error('未找到 Edge');
const profile = path.join(root, '.esbuild-tmp', `edge-profile-${Date.now()}`);
const port = 9400 + Math.floor(Math.random() * 200);
const child = spawn(edge, [
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--hide-scrollbars', '--no-first-run',
  '--window-size=1440,900', 'about:blank'
], { stdio: 'ignore', windowsHide: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function version() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return await response.json();
    } catch {}
    await sleep(250);
  }
  throw new Error('Edge 调试端口未就绪');
}
const meta = await version();
const socket = new WebSocket(meta.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let seq = 0;
const waiting = new Map();
const events = new Map();
socket.onmessage = event => {
  const payload = JSON.parse(event.data);
  if (payload.id && waiting.has(payload.id)) { waiting.get(payload.id)(payload); waiting.delete(payload.id); return; }
  const handlers = events.get(payload.method);
  if (handlers) for (const handler of handlers) handler(payload.params);
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, payload => payload.error ? reject(new Error(`${method}: ${payload.error.message}`)) : resolve(payload.result));
  socket.send(JSON.stringify({ id, method, params, sessionId }));
});
const onEvent = (method, handler) => { if (!events.has(method)) events.set(method, []); events.get(method).push(handler); };

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const page = (method, params) => send(method, params, sessionId);
await page('Page.enable');
await page('Runtime.enable');
await page('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('token', ${JSON.stringify(auth.token)});localStorage.setItem('user', ${JSON.stringify(JSON.stringify(auth.user))});`
});

const shots = [
  ['report-dashboard.png', '/', 2200, null],
  ['report-knowledge-base.png', '/knowledge-base', 2600, null],
  ['report-graph.png', '/graph', 3600, 'canvas', 'report-graph-stage.png'],
  ['report-globe.png', '/3d-world', 6500, 'canvas', 'report-globe-stage.png'],
  ['report-agent.png', '/agent', 2600, '.agent-thread'],
  ['report-training.png', '/training', 2200, null],
  ['report-sync.png', '/sync', 2400, null],
  ['report-account.png', '/account', 2600, null],
  ['report-login.png', '/login', 1600, null]
];

for (const [name, route, wait, scrollTo, clipName] of shots) {
  const loaded = new Promise(resolve => {
    const handler = () => resolve();
    onEvent('Page.loadEventFired', handler);
    setTimeout(resolve, 8000);
  });
  await page('Page.navigate', { url: `${origin}${route}` });
  await loaded;
  await sleep(wait);
  if (route === '/agent') {
    await page('Runtime.evaluate', { expression: `(() => { const input = document.querySelector('textarea, input[type="text"]'); if (!input) return 'no-input'; const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set || Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(input, '费曼学习法里，如何判断我真的理解了一个概念？'); input.dispatchEvent(new Event('input', { bubbles: true })); const form = input.closest('form'); if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true })); return 'sent'; })()`, awaitPromise: true });
    await sleep(9000);
  }
  if (scrollTo) {
    const probe = await page('Runtime.evaluate', { expression: `(() => { const el = document.querySelector(${JSON.stringify(scrollTo)}); if (!el) return 'missing:' + ${JSON.stringify(scrollTo)}; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const box = el.getBoundingClientRect(); return 'found ' + Math.round(box.width) + 'x' + Math.round(box.height); })()`, returnByValue: true });
    console.log('  滚动到', scrollTo, '→', probe.result.value);
    await sleep(1400);
  }
  const info = await page('Runtime.evaluate', { expression: `(() => { const probe = document.createElement('canvas'); const gl = probe.getContext('webgl2') || probe.getContext('webgl'); const c = document.querySelector('canvas'); const box = c ? c.getBoundingClientRect() : null; return { path: location.pathname, h1: (document.querySelector('h1')?.textContent || '').slice(0, 40), webgl: !!gl, canvases: [...document.querySelectorAll('canvas')].map(item => item.width + 'x' + item.height), rect: box ? { x: Math.round(box.x + scrollX), y: Math.round(box.y + scrollY), w: Math.round(box.width), h: Math.round(box.height) } : null }; })()`, returnByValue: true });
  console.log('  页面', JSON.stringify(info.result.value));
  const shot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log('已截图', name, fs.statSync(file).size);
  if (clipName && info.result.value.rect) {
    const rect = info.result.value.rect;
    const clipShot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 } });
    const clipFile = path.join(outDir, clipName);
    fs.writeFileSync(clipFile, Buffer.from(clipShot.data, 'base64'));
    console.log('已截图', clipName, fs.statSync(clipFile).size);
  }
}

socket.close();
child.kill();
server.close();
await sleep(600);
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
console.log('完成');