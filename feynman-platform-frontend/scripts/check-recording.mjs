// 浏览器验收使用合成麦克风和接口替身；不读取真实凭证、不调用百度服务。
// 用法：node scripts/check-recording.mjs <已安装的 playwright/index.mjs 路径>
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

if (!process.argv[2]) throw new Error('请提供已安装的 playwright/index.mjs 路径');
const playwrightUrl = pathToFileURL(process.argv[2]);
const { chromium } = await import(playwrightUrl.href);
const { expect } = await import(new URL('./test.mjs', playwrightUrl).href);
let browser;
const server = await createServer({ server: { port: 0, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
const pointId = '507f1f77bcf86cd799439011';
const rows = [], errors = [];
try {
  await server.listen();
  const address = server.httpServer.address();
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => {
    localStorage.setItem('token', 'ui-test-token');
    const NativeAudioContext = window.AudioContext;
    window.audioQa = { contexts: [], stoppedTracks: 0 };
    window.AudioContext = class extends NativeAudioContext {
      constructor(...args) { super(...args); window.audioQa.contexts.push(this); }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext(); await context.resume();
      const oscillator = context.createOscillator(), gain = context.createGain(), destination = context.createMediaStreamDestination();
      oscillator.frequency.value = 220; gain.gain.value = 0.4;
      oscillator.connect(gain); gain.connect(destination); oscillator.start();
      for (const track of destination.stream.getTracks()) {
        const originalStop = track.stop.bind(track);
        track.stop = () => { window.audioQa.stoppedTracks++; originalStop(); oscillator.stop(); void context.close(); };
      }
      return destination.stream;
    };
  });
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), url = new URL(request.url());
    let status = 200, body;
    if (url.pathname === `/api/knowledge-points/${pointId}`) body = { _id: pointId, title: '费曼学习法 · 选做验收', content: '测试内容' };
    else if (url.pathname === '/api/audio/transcribe') {
      assert.match(request.headers()['content-type'], /multipart\/form-data; boundary=/);
      assert.ok(request.postDataBuffer().includes(Buffer.from('RIFF')));
      body = { result: '先理解概念，再用自己的话讲清楚。', duration: 2.5 };
    } else if (url.pathname === '/api/audio/evaluate') {
      assert.equal(request.postDataJSON().knowledgePointId, pointId);
      body = { polishedText: '先理解概念，再用自己的话解释清楚。', evaluation: '抓住了学习方法的核心。', strengths: ['表述清晰'], weaknesses: ['补充具体例子'], score: 85, evaluationId: '507f1f77bcf86cd799439012', knowledgePoint: { _id: pointId, status: 'in_progress', reviewList: false } };
    } else if (url.pathname === '/api/feynman-attempts' && request.method() === 'POST') {
      const payload = request.postDataJSON(); assert.equal(payload.knowledgePointId, pointId);
      const existing = rows.find(row => row.clientRequestId === payload.clientRequestId);
      if (existing) body = existing;
      else { body = { ...payload, _id: String(rows.length + 1), createdAt: new Date().toISOString() }; rows.unshift(body); status = 201; }
    } else if (url.pathname === `/api/feynman-attempts/${pointId}`) body = { attempts: rows, page: 1, hasMore: false };
    else { status = 404; body = { msg: '测试未实现此接口' }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`http://127.0.0.1:${address.port}/feynman/${pointId}`);
  try { await expect(page.getByRole('heading', { name: `复述：费曼学习法 · 选做验收` })).toBeVisible({ timeout: 15000 }); }
  catch (err) { console.log('浏览器错误：' + JSON.stringify(errors)); console.log('页面内容：' + (await page.locator('body').innerText()).slice(0,1000)); throw err; }
  await page.getByRole('button', { name: '开始录音', exact: true }).click();
  await expect(page.getByText('正在采集声音 · 说话时波形会变化', { exact: true })).toBeVisible();
  const canvas = page.locator('canvas');
  const initialWave = await canvas.evaluate(element => element.toDataURL());
  await expect.poll(() => canvas.evaluate(element => element.toDataURL())).not.toBe(initialWave);
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await expect(page.getByText('已暂停，继续录音后显示波形', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.audioQa.contexts.filter(context => context.state !== 'closed').length)).toBe(1);
  await page.getByRole('button', { name: '继续录音', exact: true }).click();
  await expect(page.getByText('正在采集声音 · 说话时波形会变化', { exact: true })).toBeVisible();
  await expect.poll(() => page.getByRole('status').first().innerText()).toMatch(/00:0[1-9]/);
  await page.getByRole('button', { name: '停止录音', exact: true }).click();
  await expect(page.locator('audio')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.audioQa.contexts.every(context => context.state === 'closed'))).toBe(true);
  assert.equal(await page.evaluate(() => window.audioQa.stoppedTracks), 1);
  await page.getByRole('button', { name: '上传并转成文字', exact: true }).click();
  const editor = page.getByLabel('复述文字（可校对，最多 10000 字符）');
  await expect(editor).toHaveValue('先理解概念，再用自己的话讲清楚。');
  await expect(page.locator('.ai-coach-panel .ai-score strong')).toHaveText('85');
  await editor.fill('校对后：先理解，再解释，并给出例子。');
  await expect(page.locator('.ai-coach-panel .ai-feedback')).toHaveCount(0);
  await page.getByRole('button', { name: '保存复述', exact: true }).click();
  await expect(page.getByRole('button', { name: '已保存复述', exact: true })).toBeDisabled();
  await expect(page.locator('.attempt-item')).toHaveCount(1);
  await expect(page.locator('.attempt-item')).toContainText('校对后：先理解，再解释，并给出例子。');
  assert.equal(rows.length, 1);
  await mkdir('qa', { recursive: true });
  await page.screenshot({ path: 'qa/record-desktop.png', fullPage: true });
  await page.reload();
  await expect(page.locator('.attempt-item')).toHaveCount(1);
  await expect(page.locator('.attempt-item')).toContainText('校对后：先理解，再解释，并给出例子。');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: 'qa/record-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '开始录音', exact: true }).click();
  await expect(page.getByText('正在采集声音 · 说话时波形会变化', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '返回知识点', exact: false }).click();
  await expect.poll(() => page.evaluate(() => window.audioQa.contexts.every(context => context.state === 'closed'))).toBe(true);
  assert.equal(await page.evaluate(() => window.audioQa.stoppedTracks), 1);
  assert.deepEqual(errors, []);
  console.log('浏览器检查通过：真实音频合成录制、动态波形、暂停继续、停止释放、转录校对保存、刷新历史、移动布局和离开页面释放。');
} finally { await browser?.close(); await server.close(); }
