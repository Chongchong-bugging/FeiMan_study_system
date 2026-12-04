import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const runtime = process.argv[2];
if (!runtime) throw new Error('请传入已安装 Playwright 的 index.mjs 绝对路径');
const { chromium, _electron } = await import(pathToFileURL(path.resolve(runtime)).href);
const root = path.resolve(import.meta.dirname, '..');
const qa = path.join(root, 'qa'); fs.mkdirSync(qa, { recursive: true });
let browser, electron, webServer, fixtureServer, portableProcess;
const close = server => new Promise(resolve => { if (!server) return resolve(); server.close(resolve); server.closeAllConnections(); });
try {
  if (!process.argv.includes('--portable-only')) {
  const app = require('../../feynman-platform-backend/index.js');
  webServer = app.listen(0, '127.0.0.1'); await new Promise(resolve => webServer.once('listening', resolve));
  const origin = `http://127.0.0.1:${webServer.address().port}`;
  const context = await chromium.launchPersistentContext(path.join(root, `.npm-cache/pwa-profile-${Date.now()}`), { channel: 'msedge', headless: true, viewport: { width: 1440, height: 960 } });
  browser = context;
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (['warning', 'error'].includes(message.type())) console.log(`浏览器 ${message.type()}: ${message.text()}`); });
  await page.goto(`${origin}/login`); await page.getByRole('heading', { name: '欢迎回来' }).waitFor();
  try { await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated' && (await caches.keys()).length > 0, null, { timeout: 15000 }); }
  catch (error) { console.log(await page.evaluate(async () => ({ url: location.href, caches: await caches.keys(), registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({ scope: r.scope, active: r.active?.state, installing: r.installing?.state, waiting: r.waiting?.state, script: r.active?.scriptURL })) }))); throw error; }
  await page.reload();
  try { await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 10000 }); }
  catch (error) { console.log(await page.evaluate(async () => ({ url: location.href, controller: navigator.serviceWorker.controller?.scriptURL, registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({ scope: r.scope, active: r.active?.state, script: r.active?.scriptURL })) }))); throw error; }
  const manifest = await (await page.request.get(`${origin}/manifest.webmanifest`)).json();
  assert.equal(manifest.display, 'standalone'); assert.equal(manifest.icons.length, 3);
  for (const icon of manifest.icons) assert.equal((await page.request.get(`${origin}${icon.src}`)).status(), 200);
  const cdp = await context.newCDPSession(page);
  const installability = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installability.installabilityErrors, []);
  assert.equal((await page.evaluate(async () => (await fetch('/api/knowledge-points')).status)), 401);
  await page.screenshot({ path: path.join(qa, 'pwa-online.png'), fullPage: true });
  await context.setOffline(true);
  // 新版 Chromium 将请求限流和 navigator.onLine 的状态覆盖分开。
  await cdp.send('Network.overrideNetworkState', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await page.reload(); await page.getByRole('heading', { name: '欢迎回来' }).waitFor();
  try { await page.getByText('当前处于离线状态', { exact: true }).waitFor({ timeout: 10000 }); }
  catch (error) { console.log(await page.evaluate(() => ({ online: navigator.onLine, body: document.body.innerText, banner: document.querySelector('.app-experience')?.outerHTML }))); throw error; }
  await page.getByRole('link', { name: '创建一个账号' }).click();
  await page.locator('#register-email').waitFor();
  await page.reload(); await page.locator('#register-email').waitFor();
  assert.equal(await page.evaluate(async () => { try { await fetch('/api/knowledge-points'); return false; } catch { return true; } }), true);
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(request => request.url)))).flat());
  assert.ok(cached.length > 50); assert.ok(cached.every(url => !new URL(url).pathname.startsWith('/api/')));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(qa, 'pwa-offline-mobile.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(`PWA 验收通过：可安装、${cached.length} 个静态缓存、离线刷新与懒加载、API 未缓存。`);
  await browser.close(); browser = null;
  }

  if (!process.argv.includes('--web-only') && !process.argv.includes('--portable-only')) {
  const requests = [];
  fixtureServer = http.createServer(async (req, res) => {
    requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    req.resume();
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/users/login') res.end(JSON.stringify({ token: 'desktop-test-only' }));
    else if (req.url === '/api/knowledge-points') res.end('[]');
    else if (req.url === '/api/graph/knowledge-map') res.end(JSON.stringify({ nodes: [], links: [] }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
  const executablePath = path.join(root, 'release/win-unpacked/Feynman Learning Platform.exe');
  assert.ok(fs.existsSync(executablePath), '请先运行 npm run electron:build');
  electron = await _electron.launch({ executablePath, env: { ...process.env, FEYNMAN_USER_DATA_DIR: path.join(root, `.npm-cache/electron-profile-${Date.now()}`), FEYNMAN_BACKEND_URL: `http://127.0.0.1:${fixtureServer.address().port}` }, timeout: 60000 });
  const desktop = await electron.firstWindow(); const desktopErrors = [];
  desktop.on('pageerror', error => desktopErrors.push(error.message));
  await desktop.getByRole('heading', { name: '欢迎回来' }).waitFor();
  assert.equal(await electron.evaluate(({ app }) => app.isPackaged), true);
  assert.deepEqual(await desktop.evaluate(() => ({ node: typeof process, require: typeof require, desktop: window.feynmanDesktop?.desktop })), { node: 'undefined', require: 'undefined', desktop: true });
  assert.equal(await desktop.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  assert.equal(await electron.evaluate(({ Menu }) => Menu.getApplicationMenu().items.some(item => item.label === '帮助')), true);
  await desktop.locator('#login-email').fill('fixture@example.com');
  await desktop.locator('#login-password').fill('fixture-password');
  await desktop.getByRole('button', { name: '登录', exact: true }).click();
  await desktop.getByRole('link', { name: /知识宇宙/ }).click();
  await desktop.getByRole('button', { name: /探索课程示例/ }).first().click();
  await desktop.locator('canvas').waitFor(); await desktop.waitForTimeout(2000);
  await desktop.screenshot({ path: path.join(qa, 'electron-universe.png'), fullPage: true });
  await desktop.reload(); await desktop.getByRole('link', { name: /知识宇宙/ }).waitFor();
  assert.ok(requests.some(req => req.url === '/api/users/login' && req.method === 'POST'));
  assert.ok(requests.some(req => req.url === '/api/graph/knowledge-map' && req.authorization === 'Bearer desktop-test-only'));
  assert.deepEqual(desktopErrors, []);
  console.log('Windows 已打包 EXE 验收通过：登录/API 代理、深层路由刷新、原生菜单、隔离、无 Service Worker、三维课程示例。');
  await electron.close(); electron = null;
  }
  if (!process.argv.includes('--web-only')) {
    await close(fixtureServer);
    fixtureServer = http.createServer((req, res) => { req.resume(); res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"msg":"fixture authentication required"}'); });
    await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
    portableProcess = spawn(path.join(root, 'release/Feynman-Learning-1.0.0-x64.exe'), ['--remote-debugging-port=17816'], {
      cwd: root, stdio: 'ignore',
      env: { ...process.env, FEYNMAN_USER_DATA_DIR: path.join(root, `.npm-cache/portable-profile-${Date.now()}`), FEYNMAN_BACKEND_URL: `http://127.0.0.1:${fixtureServer.address().port}` },
    });
    let endpoint;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { const response = await fetch('http://127.0.0.1:17816/json/version'); if (response.ok) { endpoint = 'http://127.0.0.1:17816'; break; } } catch {}
      if (portableProcess.exitCode !== null) throw new Error('便携程序提前退出');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(endpoint, '便携程序未启动调试端口');
    browser = await chromium.connectOverCDP(endpoint);
    const portablePage = browser.contexts()[0].pages()[0];
    await portablePage.getByRole('heading', { name: '欢迎回来' }).waitFor();
    assert.equal(await portablePage.evaluate(() => window.feynmanDesktop?.desktop), true);
    assert.equal(await portablePage.evaluate(async () => (await fetch('/api/knowledge-points')).status), 401);
    await portablePage.screenshot({ path: path.join(qa, 'portable-login.png'), fullPage: true });
    await portablePage.close(); await browser.close(); browser = null;
    for (let attempt = 0; attempt < 20 && portableProcess.exitCode === null; attempt++) await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(portableProcess.exitCode, 0);
    console.log('Windows 便携 EXE 实际启动、解压运行、API 代理和退出验收通过。');
  }
} finally {
  await electron?.close(); await browser?.close(); await close(webServer); await close(fixtureServer);
  if (portableProcess && portableProcess.exitCode === null) spawnSync('taskkill', ['/PID', String(portableProcess.pid), '/T', '/F'], { stdio: 'ignore' });
}
