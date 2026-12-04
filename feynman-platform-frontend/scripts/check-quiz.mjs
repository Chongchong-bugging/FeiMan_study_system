// 接口替身的浏览器验收，不访问数据库或调用千帆。
// node scripts/check-quiz.mjs <playwright/index.mjs 绝对路径> [--production]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
if (!process.argv[2]) throw new Error('请提供已安装的 playwright/index.mjs 路径');
const playwrightUrl = pathToFileURL(process.argv[2]);
const { chromium } = await import(playwrightUrl.href);
const { expect } = await import(new URL('./test.mjs', playwrightUrl).href);
const pointId = '507f1f77bcf86cd799439011';
const point = { _id: pointId, title: '闭包与词法作用域', content: '# 闭包\n函数与词法环境的组合。', contentFormat: 'markdown', status: 'not_started', reviewList: false, updatedAt: new Date().toISOString() };
const otherPoints = [
  { ...point, _id: '507f1f77bcf86cd799439014', title: 'React 中的 State 与 Props', content: 'Props 接收来自父组件的数据，State 管理组件自身的状态。理解数据如何流动，是拆分组件的第一步。', status: 'in_progress' },
  { ...point, _id: '507f1f77bcf86cd799439015', title: 'JavaScript 事件循环', content: '同步任务、微任务与宏任务如何协作？从一个执行顺序的例子理解浏览器中的事件循环。', status: 'mastered' }
];
const rows = [], errors = [], generateRequests = [], gradeRequests = [];
let browser, mode = 'unconfigured', release, loadFailure = false;
const production = process.argv.includes('--production');
const server = production
  ? await preview({ preview: { port: 0, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' })
  : await createServer({ server: { port: 0, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
try {
  if (!production) await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 1000 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => localStorage.setItem('token', 'quiz-browser-test'));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), url = new URL(request.url());
    const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
    let status = 200, body;
    if (url.pathname === `/api/knowledge-points/${pointId}`) {
      if (loadFailure) { status = 404; body = { msg: '知识点暂时无法加载' }; } else body = point;
    } else if (url.pathname === '/api/knowledge-points') body = [point, ...otherPoints];
    else if (url.pathname === `/api/ai/quiz-history/${pointId}`) {
      const pageNo = Number(url.searchParams.get('page') || 1), history = rows.filter(row => row.gradedAt).slice().reverse();
      body = { attempts: history.slice((pageNo - 1) * 10, pageNo * 10), page: pageNo, hasMore: history.length > pageNo * 10 };
    } else if (url.pathname === '/api/ai/generate-question') {
      const input = request.postDataJSON(); generateRequests.push(input);
      assert.equal(input.knowledgePointId, pointId); assert.ok(input.clientRequestId); assert.equal('knowledgePointContent' in input, false);
      const captured = mode;
      if (captured === 'delayed') await new Promise(resolve => { release = resolve; });
      if (captured === 'unconfigured') { status = 503; body = { msg: '尚未配置千帆，请在后端 .env 中填写 QIANFAN_API_KEY' }; }
      else {
        let row = rows.find(item => item.requestId === input.clientRequestId);
        if (!row) {
          row = { questionId: `507f1f77bcf86cd7${String(rows.length + 1).padStart(9, '0')}`, knowledgePointId: pointId, requestId: input.clientRequestId, type: input.type, difficulty: input.difficulty, question: input.type === 'single-choice' ? '闭包保存的是哪个环境？' : '为什么外层函数返回后，闭包仍可读取变量？', ...(input.type === 'single-choice' && { options: { A: '调用位置的环境', B: '函数定义时的词法环境', C: '任意环境', D: '没有环境' } }), createdAt: new Date().toISOString() };
          rows.push(row);
        }
        const { requestId, ...safe } = row; body = safe;
      }
    } else if (url.pathname === '/api/ai/grade-answer') {
      const input = request.postDataJSON(); gradeRequests.push(input);
      assert.deepEqual(Object.keys(input).sort(), ['questionId', 'studentAnswer']);
      const captured = mode;
      if (captured === 'grade-delayed') await new Promise(resolve => { release = resolve; });
      if (captured === 'grade-error') { status = 503; body = { msg: '千帆评分暂不可用，请重试' }; }
      else {
        const row = rows.find(item => item.questionId === input.questionId);
        const isCorrect = row.type === 'single-choice' ? input.studentAnswer === 'B' : input.studentAnswer.includes('词法环境');
        Object.assign(row, { studentAnswer: input.studentAnswer, isCorrect, explanation: isCorrect ? '回答正确，闭包保留函数定义时的词法环境。' : '回答混淆了调用位置与定义位置，闭包遵循词法作用域。', gradedAt: new Date().toISOString(), ...(row.type === 'single-choice' ? { answer: 'B' } : { answer_key_points: ['闭包保存词法环境', '被引用的环境仍然保留'] }) });
        if (!isCorrect) point.reviewList = true;
        point.status = 'in_progress'; body = { ...row, knowledgePoint: point };
      }
    } else { status = 404; body = { msg: '测试未实现此接口' }; }
    try { await route.fulfill({ status, headers: corsHeaders, contentType: 'application/json', body: JSON.stringify(body) }); }
    catch (err) { if (!/intercepted|closed|canceled|cancelled/i.test(err.message)) throw err; }
  });
  await page.goto(`${base}/quiz/${pointId}`);
  await expect(page.getByRole('heading', { name: '测评：闭包与词法作用域' })).toBeVisible();
  const workspace = page.getByRole('region', { name: '答题区域' });
  await expect(page.locator('.quiz-placeholder')).toContainText('理解，值得检验一次');
  await page.getByRole('button', { name: '生成题目', exact: true }).click();
  await expect(workspace.getByRole('alert')).toContainText('尚未配置千帆');
  await expect(page.locator('.quiz-question')).toHaveCount(0);
  await mkdir('qa', { recursive: true });
  await page.screenshot({ path: 'qa/quiz-unconfigured.png', fullPage: true, animations: 'disabled' });
  mode = 'success';
  await page.getByRole('button', { name: '重试出题', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(4);
  assert.equal(generateRequests[0].clientRequestId, generateRequests[1].clientRequestId);
  await expect(page.getByRole('button', { name: '提交答案', exact: true })).toBeDisabled();
  await expect(workspace).not.toContainText('正确答案');
  await expect(page.locator('.quiz-question')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'A 调用位置的环境' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'B 函数定义时的词法环境' })).toBeChecked();
  // 重复点击当前设置保留题目和答案。
  await page.getByRole('button', { name: '基础 从核心概念开始' }).click();
  await expect(page.getByRole('radio', { name: 'B 函数定义时的词法环境' })).toBeChecked();
  await page.screenshot({ path: 'qa/quiz-answer-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('radio', { name: 'A 调用位置的环境' }).check();
  await page.getByRole('button', { name: '提交答案', exact: true }).click();
  await expect(page.locator('.quiz-result')).toContainText('该知识点已自动加入复习列表');
  await expect(page.locator('.quiz-result')).toContainText('正确答案：B');
  await expect(page.locator('.quiz-history-item')).toHaveCount(1);
  await page.screenshot({ path: 'qa/quiz-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '再来一题', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(4);
  assert.notEqual(generateRequests.at(-1).clientRequestId, generateRequests[1].clientRequestId);
  await page.getByRole('radio', { name: 'B 函数定义时的词法环境' }).check();
  await page.getByRole('button', { name: '提交答案', exact: true }).click();
  await expect(page.locator('.quiz-result')).toContainText('回答正确');
  await expect(page.locator('.quiz-result')).toContainText('仍在复习列表');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.quiz-settings-body')).toBeHidden();
  await page.getByRole('button', { name: '调整设置' }).click();
  await page.getByRole('button', { name: '简答题', exact: true }).click();
  await page.getByRole('button', { name: '困难 分析情境与边界' }).click();
  await expect(page.locator('.quiz-result')).toHaveCount(0);
  await page.getByRole('button', { name: '生成题目', exact: true }).click();
  const editor = page.getByLabel('你的答案（最多 10000 字符）');
  await expect(editor).toBeVisible();
  await expect(page.locator('.quiz-settings-body')).toBeHidden();
  await expect.poll(async () => (await workspace.boundingBox()).y).toBeLessThan(50);
  await page.screenshot({ path: 'qa/quiz-answer-mobile.png', fullPage: true, animations: 'disabled' });
  await editor.fill('闭包保存词法环境，引用仍存在时，外层变量可以继续被访问。');
  mode = 'grade-error';
  await page.getByRole('button', { name: '提交答案', exact: true }).click();
  await expect(workspace.getByRole('alert')).toContainText('评分暂不可用');
  assert.ok((await editor.inputValue()).includes('词法环境'));
  await expect(page.locator('.quiz-result')).toHaveCount(0);
  mode = 'grade-delayed';
  await page.getByRole('button', { name: '提交答案', exact: true }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await expect(editor).toBeDisabled();
  await page.getByRole('button', { name: '调整设置' }).click();
  await expect(page.getByRole('button', { name: '单选题', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '基础 从核心概念开始' })).toBeDisabled();
  release(); release = null; mode = 'success';
  await expect(page.locator('.quiz-result')).toContainText('参考答案要点');
  assert.deepEqual(gradeRequests.at(-1), gradeRequests.at(-2));
  await expect(page.locator('.quiz-history-item')).toHaveCount(3);
  await expect(page.locator('.quiz-settings-body')).toBeHidden();
  await page.screenshot({ path: 'qa/quiz-mobile.png', fullPage: true, animations: 'disabled' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.reload();
  await expect(page.locator('.quiz-history-item')).toHaveCount(3);
  await page.locator('.quiz-history-item summary').first().click();
  await expect(page.locator('.quiz-history-item').first()).toContainText('被引用的环境仍然保留');

  // 修改题型会取消旧请求，迟到结果不能覆盖新的设置。
  mode = 'delayed';
  await page.getByRole('button', { name: '生成题目', exact: true }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.getByRole('button', { name: '简答题', exact: true }).click();
  release(); release = null; mode = 'success';
  await page.getByRole('button', { name: '生成题目', exact: true }).click();
  await expect(editor).toBeVisible(); await expect(page.getByRole('radio')).toHaveCount(0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByRole('link', { name: '返回知识点' }).click();
  await page.getByRole('link', { name: '开始测评', exact: true }).click();
  await expect(page.getByRole('heading', { name: '测评：闭包与词法作用域' })).toBeVisible();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '知识库', exact: true }).click();
  await expect(page.locator('.needs-review-card')).toHaveCount(1);
  await expect(page.locator('.knowledge-card')).toHaveCount(3);
  await page.screenshot({ path: 'qa/library-mobile.png', fullPage: true, animations: 'disabled' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.screenshot({ path: 'qa/library-desktop.png', fullPage: true, animations: 'disabled' });
  await page.locator('.needs-review-card .card-footer').getByRole('link', { name: '开始测评' }).click();
  await expect(page.getByRole('heading', { name: '测评：闭包与词法作用域' })).toBeVisible();
  loadFailure = true; await page.reload();
  await expect(page.getByRole('alert')).toContainText('知识点暂时无法加载');
  loadFailure = false; await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.getByRole('heading', { name: '测评：闭包与词法作用域' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  // 页面按需加载后检查详情、编辑器和账号页；均不提交或写入数据。
  await page.getByRole('link', { name: '返回知识点' }).click();
  await expect(page.locator('.note-paper .prose')).toContainText('词法环境');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '新建知识点' }).click();
  await expect(page.getByLabel('知识点标题')).toBeVisible();
  await expect(page.getByLabel('Markdown 正文')).toBeVisible();
  await page.getByRole('button', { name: '富文本', exact: true }).click();
  await expect(page.locator('.ql-editor')).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(page.getByLabel('Markdown 正文')).toBeVisible();
  await page.goto(`${base}/kp/edit/${pointId}`);
  await expect(page.getByLabel('知识点标题')).toHaveValue(point.title);
  await expect(page.getByLabel('Markdown 正文')).toHaveValue(point.content);
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByRole('link', { name: '创建一个账号', exact: true }).click();
  await expect(page.locator('.account-form form')).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(`${production ? '生产构建' : '开发模式'}浏览器检查通过：测评全流程、键盘作答、手机折叠与定位、评分锁定、请求重试、知识库入口、详情、Markdown / 富文本编辑器、登录注册及 320px / 390px 布局。`);
} finally {
  release?.(); await browser?.close();
  if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close();
}

