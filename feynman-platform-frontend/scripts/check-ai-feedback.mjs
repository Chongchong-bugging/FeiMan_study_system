// 浏览器验收使用接口替身，不消耗千帆额度；覆盖自动评价见 check-recording.mjs。
// 用法：node scripts/check-ai-feedback.mjs <已安装的 playwright/index.mjs 路径>
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
if (!process.argv[2]) throw new Error('请提供已安装的 playwright/index.mjs 路径');
const playwrightUrl = pathToFileURL(process.argv[2]);
const { chromium } = await import(playwrightUrl.href);
const { expect } = await import(new URL('./test.mjs', playwrightUrl).href);
const pointId = '507f1f77bcf86cd799439011', evaluationId = '507f1f77bcf86cd799439012';
const point = { _id: pointId, title: '闭包与词法作用域', content: '# 闭包\n闭包保留函数定义时的外部变量。', contentFormat: 'markdown', status: 'not_started', reviewList: false, updatedAt: new Date().toISOString() };
const feedback = { polishedText: '闭包是一个可以使用外部变量的函数。', evaluation: '你提到了外部变量，但还需说明词法环境与变量生命周期。', strengths: ['指出了外部变量'], weaknesses: ['解释词法作用域', '用一个计数器例子说明生命周期'], score: 50, dimensionScores: { accuracy: 50, completeness: 50, logic: 50, fluency: 50 }, evaluationId };
const rows = [], errors = [], evaluationRequests = [];
let browser, mode = 'success', delayedRelease;
const server = await createServer({ server: { port: 0, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
try {
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => localStorage.setItem('token', 'ui-test-token'));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), url = new URL(request.url());
    let status = 200, body;
    if (url.pathname === `/api/knowledge-points/${pointId}`) body = point;
    else if (url.pathname === '/api/knowledge-points') body = [point];
    else if (url.pathname === '/api/audio/evaluate') {
      const input = request.postDataJSON(); evaluationRequests.push(input);
      assert.equal(input.knowledgePointId, pointId); assert.ok(input.clientRequestId); assert.equal('originalContent' in input, false);
      const capturedMode = mode;
      if (capturedMode === 'delayed') await new Promise(resolve => { delayedRelease = resolve; });
      if (capturedMode === 'error') { status = 503; body = { msg: '千帆模型权限不足，请检查配置。' }; }
      else { point.reviewList = true; point.status = 'in_progress'; body = { ...feedback, evaluatedAt: new Date().toISOString(), knowledgePoint: { _id: pointId, status: point.status, reviewList: point.reviewList } }; }
    } else if (url.pathname === '/api/feynman-attempts' && request.method() === 'POST') {
      const input = request.postDataJSON();
      const existing = rows.find(row => row.clientRequestId === input.clientRequestId);
      if (existing) body = existing;
      else { status = 201; body = { ...input, _id: String(rows.length + 1), createdAt: new Date().toISOString(), ...(input.evaluationId && { aiFeedback: feedback }) }; rows.unshift(body); }
    } else if (url.pathname === `/api/feynman-attempts/${pointId}`) body = { attempts: rows, page: 1, hasMore: false };
    else { status = 404; body = { msg: '测试未实现此接口' }; }
    try { await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }); }
    catch (err) { if (!/intercepted|closed|canceled|cancelled/i.test(err.message)) throw err; }
  });
  await page.goto(`${base}/feynman/${pointId}`);
  await expect(page.getByRole('heading', { name: '复述：闭包与词法作用域' })).toBeVisible();
  const editor = page.getByLabel('复述文字（可校对，最多 10000 字符）'), coach = page.locator('.ai-coach-panel');
  await expect(coach.getByRole('button', { name: '润色并评价' })).toBeDisabled();
  await editor.fill('闭包是可以用外面变量的函数，嗯，应该是这样。');
  await coach.getByRole('button', { name: '润色并评价' }).click();
  await expect(coach.locator('.ai-score strong')).toHaveText('50');
  await expect(coach.locator('.polished-text')).toHaveText(feedback.polishedText);
  await expect(coach).toContainText(feedback.evaluation);
  await expect(coach.locator('.dimension-scores dt')).toHaveCount(4);
  await expect(coach.locator('.review-notice')).toContainText('已自动加入复习列表');
  await expect(coach.getByRole('button', { name: '润色并评价' })).toBeDisabled();
  assert.equal(await editor.inputValue(), '闭包是可以用外面变量的函数，嗯，应该是这样。');
  await page.getByRole('button', { name: '保存复述', exact: true }).click();
  await expect(page.getByRole('button', { name: '已保存复述', exact: true })).toBeDisabled();
  assert.equal(rows[0].evaluationId, evaluationId); assert.equal(rows[0].aiFeedback.score, 50);
  await expect(page.locator('.history-score')).toHaveText('AI 评分 50 / 100');
  await mkdir('qa', { recursive: true });
  await page.screenshot({ path: 'qa/ai-feedback-desktop.png', fullPage: true });
  await page.reload();
  await expect(page.locator('.attempt-item')).toHaveCount(1);
  await page.locator('.history-feedback summary').click();
  await expect(page.locator('.history-feedback .polished-text')).toHaveText(feedback.polishedText);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: 'qa/ai-history-mobile.png', fullPage: true });
  await editor.fill('新的复述，校对时需要取消旧的评价。');
  mode = 'delayed';
  await coach.getByRole('button', { name: '润色并评价' }).click();
  await expect(coach.locator('.evaluation-loading')).toBeVisible();
  await expect.poll(() => Boolean(delayedRelease)).toBe(true);
  await editor.fill('校对后的复述，旧评价不得覆盖这段文字。');
  await expect(coach.locator('.evaluation-loading')).toHaveCount(0);
  delayedRelease(); delayedRelease = null; mode = 'error';
  await coach.getByRole('button', { name: '润色并评价' }).click();
  await expect(coach.getByRole('alert')).toContainText('权限不足');
  await expect(coach.locator('.ai-feedback')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '保存复述', exact: true })).toBeEnabled();
  const failedId = evaluationRequests.at(-1).clientRequestId;
  mode = 'success';
  await coach.getByRole('button', { name: '重试 AI 评价' }).click();
  await expect(coach.locator('.ai-score strong')).toHaveText('50');
  assert.equal(evaluationRequests.at(-1).clientRequestId, failedId);
  await editor.fill('再校对一次：解释函数定义时的作用域。');
  await expect(coach.locator('.ai-feedback')).toHaveCount(0);
  await coach.getByRole('button', { name: '润色并评价' }).click();
  await expect(coach.locator('.ai-score strong')).toHaveText('50');
  assert.notEqual(evaluationRequests.at(-1).clientRequestId, failedId);
  await page.screenshot({ path: 'qa/ai-feedback-mobile.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await coach.getByRole('link', { name: '回知识库查看' }).click();
  await expect(page.locator('.needs-review-card')).toHaveCount(1);
  await expect(page.getByLabel('需要复习')).toBeVisible();
  await page.getByRole('button', { name: '复习列表', exact: true }).click();
  await expect(page.locator('.knowledge-card')).toHaveCount(1);
  assert.deepEqual(errors, []);
  console.log('浏览器检查通过：文字输入、五项反馈及维度、低分复习、评价绑定保存、刷新历史、校对取消旧请求、失败重试、去重标识、手机布局和 Dashboard 标记。');
} finally { delayedRelease?.(); await browser?.close(); await server.close(); }
