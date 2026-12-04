import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
if (!process.argv[2]) throw new Error('请传入 Playwright index.mjs 的绝对路径');
const { chromium, _electron } = await import(pathToFileURL(path.resolve(process.argv[2])).href);
const desktop = process.argv.includes('--desktop');
const backend = '../../feynman-platform-backend/';
const mongoose = require(`${backend}node_modules/mongoose`), jwt = require(`${backend}node_modules/jsonwebtoken`);
const { memoryModel } = require(`${backend}test-support/memoryModel`);
const Point = require(`${backend}models/KnowledgePoint`), Session = require(`${backend}models/TrainingSession`);
const app = require(`${backend}index`);
const points = memoryModel(), sessions = memoryModel({ defaults: { turns: [], version: 0, status: 'active', lease: null, report: null }, unique: [['user', 'clientRequestId']] });
for (const [model, memory] of [[Point, points], [Session, sessions]]) for (const method of ['findById', 'findOne', 'find', 'create', 'findOneAndUpdate', 'updateOne']) model[method] = memory[method].bind(memory);
Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 1 });
require(`${backend}services/vectorStoreService`).upsert = async () => ({ state: 'fixture-no-vector-write' });
let modelCalls = 0, modelDelay = 100;
require(`${backend}services/qianfanStreaming`).chatStream = async function* (_prompt, { signal }) {
  modelCalls++;
  for (const text of ['你说微任务先执行，', '能用 Promise 和定时器举一个输出顺序的例子吗？[1]']) { await new Promise(resolve => setTimeout(resolve, modelDelay)); signal.throwIfAborted(); yield text; }
};
require(`${backend}services/qianfan`).chat = async () => {
  modelCalls++;
  return JSON.stringify({ summary: '能辨认任务类型，还需要解释执行顺序。', strengths: ['指出 Promise 回调属于微任务'], gaps: [{ issue: '执行顺序缺少具体例子', sourceNumber: 1, quote: '先执行微任务', suggestion: '写出包含 Promise 和定时器的输出顺序' }], nextPractice: ['逐步解释每个任务何时入队、何时执行'] });
};
const sync = require(`${backend}services/knowledgeSync`), originalApply = sync.apply, trace = [];
sync.apply = async (owner, operation) => { const result = await originalApply(owner, operation); trace.push({ operationId: operation.operationId, replayed: result.replayed }); return result; };
process.env.JWT_SECRET = 'browser-fixture-isolated-secret-over-32-characters';
const owner = '1234567890abcdef12345678', other = '1234567890abcdef12345679', pointId = 'abcdef1234567890abcdef12';
const token = who => jwt.sign({ user: { id: who } }, process.env.JWT_SECRET, { expiresIn: '1h' });
const content = '同步任务结束后，先执行微任务，再执行宏任务。Promise 回调属于微任务。';
await points.create({ _id: pointId, user: owner, title: '事件循环', content, contentFormat: 'markdown', status: 'in_progress', reviewList: false, __v: 0, syncReceipts: [] });
const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
const apiOrigin = `http://127.0.0.1:${server.address().port}`, origin = desktop ? 'http://127.0.0.1:17815' : apiOrigin;
const qa = path.join(root, 'qa'), prefix = desktop ? 'desktop-' : ''; fs.mkdirSync(qa, { recursive: true });
let context, electron;
async function local(page, name) {
  return page.evaluate(async name => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('feynman-workspace-v1', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    try { return await new Promise((resolve, reject) => { const r = db.transaction([name]).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); } finally { db.close(); }
  }, name);
}
async function until(predicate, message) { for (let i = 0; i < 100; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error(message); }
async function edit(page, title, text = content) { await page.goto(`${origin}/kp/edit/${pointId}`); await page.locator('#note-title').fill(title); await page.getByRole('textbox', { name: 'Markdown 正文' }).fill(text); }
try {
  if (desktop) {
    electron = await _electron.launch({ executablePath: path.join(root, 'release/win-unpacked/Feynman Learning Platform.exe'), env: { ...process.env, FEYNMAN_USER_DATA_DIR: path.join(root, `.npm-cache/desktop-innovations-${Date.now()}`), FEYNMAN_BACKEND_URL: apiOrigin }, timeout: 60000 });
    // Electron 的 beforeunload 使用原生确认框；测试明确选择离开来验证草稿恢复。
    await electron.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 0; });
    context = electron.context();
  } else context = await chromium.launchPersistentContext(path.join(root, `.npm-cache/innovations-profile-${Date.now()}`), { channel: 'msedge', headless: true, viewport: { width: 1440, height: 1050 } });
  await context.addInitScript(value => { if (!localStorage.getItem('token')) localStorage.setItem('token', value); }, token(owner));
  const page = desktop ? await electron.firstWindow() : await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('dialog', dialog => dialog.accept().catch(error => { if (!error.message.includes('No dialog is showing')) errors.push(error.message); }));
  if (desktop) await page.getByRole('heading', { name: '欢迎回来', exact: true }).waitFor();
  await page.goto(origin); await page.getByRole('heading', { name: '事件循环', exact: true }).waitFor();
  if (!desktop) { await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'); await page.reload(); await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller)); }
  const cdp = await context.newCDPSession(page);
  const failApi = route => route.abort('failed');
  async function offline(value) {
    if (desktop) { if (value) await context.route('**/api/**', failApi); else await context.unroute('**/api/**', failApi); }
    else await context.setOffline(value);
    await cdp.send('Network.overrideNetworkState', { offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  await offline(true); await edit(page, '本机修改一');
  await page.getByText('草稿已自动保存到本机', { exact: false }).waitFor(); await page.reload();
  await page.getByText('已恢复本机草稿', { exact: false }).waitFor(); assert.equal(await page.locator('#note-title').inputValue(), '本机修改一');
  await page.getByRole('button', { name: '保存知识点' }).click(); await page.getByRole('heading', { name: '本机修改一', exact: true }).waitFor();
  await edit(page, '本机最终修改'); await page.getByRole('button', { name: '保存知识点' }).click(); await page.getByRole('heading', { name: '本机最终修改', exact: true }).waitFor();
  const queued = await local(page, 'queue'); assert.equal(queued.length, 2); assert.ok(queued.some(item => item.dependsOn));
  await page.reload(); await page.getByRole('heading', { name: '本机最终修改', exact: true }).waitFor();
  points.rows.get(pointId).title = '云端另一台设备修改'; points.rows.get(pointId).__v = 1;
  await offline(false); await until(async () => (await local(page, 'queue')).every(item => item.state === 'conflict'), 'conflict was not preserved');
  await page.goto(`${origin}/sync`); await page.getByText('本机内容', { exact: true }).waitFor();
  assert.ok(await page.getByText('云端另一台设备修改', { exact: true }).count()); await page.screenshot({ path: path.join(qa, `${prefix}offline-conflict.png`), fullPage: true });
  await page.getByRole('button', { name: '另存本机副本' }).click(); await until(async () => !(await local(page, 'queue')).length, 'duplicate did not sync');
  assert.equal(points.rows.size, 2); assert.equal(points.rows.get(pointId).title, '云端另一台设备修改');
  console.log('通过：离线编辑、刷新恢复草稿、顺序队列、版本冲突、另存副本。');
  // 冲突时明确选择本机 / 云端，避免静默覆盖。
  await offline(true); await edit(page, '选择保留本机'); await page.getByRole('button', { name: '保存知识点' }).click();
  await until(async () => (await local(page, 'queue')).length === 1, 'local edit missing'); points.rows.get(pointId).__v++;
  await offline(false); await until(async () => (await local(page, 'notes')).some(row => row.state === 'conflict'), 'second conflict missing');
  await page.goto(`${origin}/sync`); await page.getByRole('button', { name: '保留本机', exact: true }).click(); await until(async () => !(await local(page, 'queue')).length, 'local choice did not sync');
  assert.equal(points.rows.get(pointId).title, '选择保留本机');
  await offline(true); await edit(page, '即将放弃的本机内容'); await page.getByRole('button', { name: '保存知识点' }).click();
  await until(async () => (await local(page, 'queue')).length === 1, 'third local edit missing'); points.rows.get(pointId).title = '事件循环'; points.rows.get(pointId).__v++;
  await offline(false); await until(async () => (await local(page, 'notes')).some(row => row.state === 'conflict'), 'third conflict missing');
  await page.goto(`${origin}/sync`); await page.getByRole('button', { name: '采用云端', exact: true }).click(); await until(async () => !(await local(page, 'queue')).length, 'remote choice retained queue'); assert.equal(points.rows.get(pointId).title, '事件循环');
  console.log('通过：保留本机和采用云端两种冲突处理。');
  // 服务端已提交、客户端丢失响应；第二个标签页参与同一个 IndexedDB 队列。
  await offline(true); await page.goto(`${origin}/kp/new`); await page.locator('#note-title').fill('断线重试笔记'); await page.getByRole('textbox', { name: 'Markdown 正文' }).fill(content); await page.getByRole('button', { name: '保存知识点' }).click();
  await until(async () => (await local(page, 'queue')).length === 1, 'new offline creation missing');
  const op = (await local(page, 'queue'))[0], tab = desktop ? null : await context.newPage(); if (tab) await tab.goto(`${origin}/sync`);
  let dropped = false;
  await context.route('**/api/sync/operations', async route => {
    if (!dropped) { dropped = true; await route.fetch(); await route.abort('failed'); } else await route.continue();
  });
  await offline(false); await until(async () => !(await local(page, 'queue')).length, 'response-loss retry did not recover'); await context.unroute('**/api/sync/operations');
  assert.equal(trace.filter(item => item.operationId === op.operationId && !item.replayed).length, 1); assert.ok(trace.some(item => item.operationId === op.operationId && item.replayed)); assert.equal(points.rows.size, 3);
  await tab?.close(); console.log(`通过：响应丢失重试幂等${desktop ? '、桌面本机工作空间' : '、多标签页共享同步队列'}。`);
  await page.evaluate(value => localStorage.setItem('token', value), token(other)); await page.goto(origin); await page.getByRole('heading', { name: '从第一个知识点开始' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: '断线重试笔记' }).count(), 0);
  await page.goto(`${origin}/sync`); assert.equal(await page.locator('.innovation-card').count(), 0);
  await page.evaluate(value => localStorage.setItem('token', value), token(owner)); await page.goto(`${origin}/training/${pointId}`);
  await page.getByRole('button', { name: '开始训练', exact: true }).click(); await page.getByText('AI 学生 · 首个问题', { exact: true }).waitFor();
  await page.locator('#training-answer').fill('Promise 回调属于微任务，因此先执行。'); await page.getByRole('button', { name: '提交回答', exact: true }).click();
  await page.getByText('已完成 1 / 3 轮', { exact: true }).waitFor(); assert.ok(await page.getByText('能用 Promise 和定时器', { exact: false }).count());
  await page.locator('#training-answer').fill('先执行同步代码，再执行 Promise 回调，最后定时器。');
  await page.getByText('回答草稿已保存到本机', { exact: false }).waitFor(); await page.reload();
  await page.locator('.training-history button').filter({ hasText: '可继续' }).first().click();
  await page.getByText('已恢复本机回答草稿', { exact: false }).waitFor(); assert.match(await page.locator('#training-answer').inputValue(), /先执行同步代码/);
  await page.getByRole('button', { name: '提交回答', exact: true }).click(); await page.getByText('已完成 2 / 3 轮', { exact: true }).waitFor();
  await page.locator('#training-answer').fill('执行栈清空后，微任务队列先被处理，再进入下一个宏任务。'); await page.getByRole('button', { name: '提交回答', exact: true }).click();
  await page.getByRole('heading', { name: '知识缺口报告' }).waitFor(); assert.equal(sessions.rows.size, 1); assert.equal([...sessions.rows.values()][0].turns.length, 3); assert.equal(modelCalls, 3);
  await page.screenshot({ path: path.join(qa, `${prefix}training-report.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: path.join(qa, `${prefix}training-mobile.png`), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); assert.deepEqual(errors, []);
  console.log('通过：账号隔离、AI 三轮 SSE 追问、刷新恢复记录与回答草稿、原文缺口报告、手机布局。');
  await page.getByRole('button', { name: '选择新的训练', exact: true }).click(); await page.getByRole('button', { name: '开始训练', exact: true }).click();
  await page.locator('#training-answer').fill('我想用一个例子解释任务顺序。'); modelDelay = 500;
  await page.getByRole('button', { name: '提交回答', exact: true }).click(); await page.getByText('AI 学生 · 正在追问', { exact: true }).waitFor(); await page.getByRole('button', { name: '停止', exact: true }).click();
  await page.getByText('训练已停止', { exact: false }).waitFor();
  await until(() => [...sessions.rows.values()].some(row => row.status === 'active' && row.version === 0 && row.lease === null), 'cancel did not release lease');
  assert.equal(await page.locator('#training-answer').inputValue(), '我想用一个例子解释任务顺序。');
  modelDelay = 100; const callsBeforeRetry = modelCalls; let lostTrainingResponse = false;
  await context.route('**/api/training/sessions/*/turns/stream', async route => {
    if (!lostTrainingResponse) { lostTrainingResponse = true; await route.fetch(); await route.abort('failed'); } else await route.continue();
  });
  await page.getByRole('button', { name: '提交回答', exact: true }).click(); await page.locator('.error-banner').waitFor();
  await context.unroute('**/api/training/sessions/*/turns/stream');
  await page.getByRole('button', { name: '提交回答', exact: true }).click(); await page.getByText('已完成 1 / 3 轮', { exact: true }).waitFor();
  assert.equal(modelCalls, callsBeforeRetry + 1); assert.equal([...sessions.rows.values()].find(row => row.status === 'active').turns.length, 1); assert.deepEqual(errors, []);
  console.log('通过：AI 中途停止释放处理锁、保留回答、丢失完成响应后重试不重复调用模型。');
  fs.writeFileSync(path.join(qa, `${prefix}innovations-result.json`), JSON.stringify({ checkedAt: new Date().toISOString(), platform: desktop ? 'packaged Electron' : 'production PWA', backend: 'real Express routes and services with isolated in-memory model', model: 'deterministic mocked upstream; no paid API calls', checks: ['offline draft refresh', 'dependent edit queue', 'conflict duplicate/local/remote', 'response loss idempotency', ...(!desktop ? ['multi-tab queue lease'] : []), 'account isolation', 'three-round streaming training', 'training draft/session recovery', 'grounded report', 'mobile overflow', 'training cancellation and lease release', 'training response-loss replay without new model call'], consoleErrors: errors }, null, 2));
} finally { if (electron) await electron.close(); else await context?.close(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
