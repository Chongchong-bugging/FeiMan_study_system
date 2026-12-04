// 浏览器使用可控的真实 ReadableStream 替身，验证首段先显示、取消、断流和重试。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
if (!process.argv[2]) throw new Error('请传入已有的 playwright/index.mjs 绝对路径');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const production = process.argv.includes('--production');
const server = production ? await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' }) : await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const id = '507f1f77bcf86cd799439011';
let configured = false, readyCount = 2, statusFailure = false, jsonCalls = 0, browser;
const errors = [];
try {
  if (!production) await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(({ id }) => {
    localStorage.setItem('token', 'agent-browser-test');
    window.ragMode = 'normal'; window.ragRequests = []; window.ragAborts = 0;
    const nativeFetch = window.fetch;
    window.fetch = async (input, options = {}) => {
      if (!String(input).includes('/api/ai/rag-qa/stream')) return nativeFetch(input, options);
      window.ragRequests.push({ ...JSON.parse(options.body), authorization: options.headers.Authorization });
      if (window.ragMode === 'http-error') return Response.json({ msg: '千帆额度不足，请稍后重试' }, { status: 429 });
      let streamController;
      const encoder = new TextEncoder(), mode = window.ragMode;
      const emit = (event, data) => {
        const bytes = encoder.encode(`event: ${event}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`);
        // 11 字节一包，刻意让中文字符和帧边界横跨多个包。
        for (let i = 0; i < bytes.length; i += 11) streamController.enqueue(bytes.slice(i, i + 11));
      };
      const answer = '自定义 Hook 可以复用状态逻辑🧠。[1]\n\nVue 的组合式函数也能复用逻辑。[2]';
      const body = new ReadableStream({ start(controller) {
        streamController = controller;
        emit('sources', { grounded: mode !== 'unknown', sources: mode === 'unknown' ? [] : [{ number: 1, knowledgePointId: id, title: 'React Hooks 学习笔记', chunkIndex: 0, start: 0, end: 33, score: .91, pageContent: '自定义 Hook 封装并复用有状态逻辑。' }, { number: 2, knowledgePointId: '507f1f77bcf86cd799439012', title: 'Vue Composition API', chunkIndex: 0, start: 0, end: 30, score: .87, pageContent: '组合式函数用于复用有状态逻辑。' }] });
        controller.enqueue(encoder.encode(': heartbeat\n\n'));
        emit('delta', { text: mode === 'unknown' ? '我不知道。' : answer.slice(0, 25) });
        if (mode === 'broken') { controller.close(); return; }
        if (mode === 'stream-error') { emit('error', { msg: '千帆连接中断，请重试' }); controller.close(); return; }
        window.releaseRag = () => {
          if (options.signal.aborted) return;
          const text = mode === 'unknown' ? '当前知识库没有相关信息。' : answer.slice(25);
          emit('delta', { text }); emit('done', { answer: mode === 'unknown' ? '我不知道。当前知识库没有相关信息。' : answer, grounded: mode !== 'unknown' }); controller.close();
        };
        options.signal.addEventListener('abort', () => { window.ragAborts++; controller.error(options.signal.reason); }, { once: true });
      } });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
  }, { id });
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body, status = 200;
    if (url.pathname === '/api/ai/rag-status') { if (statusFailure) { status = 503; body = { msg: '数据库暂时不可用' }; } else body = { chat: { configured, model: 'test-chat' }, embeddings: { configured, model: 'test-embedding' }, documentCount: 2, readyCount }; }
    else if (url.pathname === '/api/ai/rag-qa') { jsonCalls++; assert.equal(req.headers().authorization, 'Bearer agent-browser-test'); assert.ok(req.postDataJSON().question); body = { answer: '普通模式也会检索笔记。[1]', sources: [{ number: 1, title: 'React Hooks 学习笔记', knowledgePointId: id, chunkIndex: 0, start: 0, end: 20, score: .9, pageContent: '笔记来源。' }], grounded: true }; }
    else if (url.pathname === `/api/knowledge-points/${id}`) body = { _id: id, title: 'React Hooks 学习笔记', content: '自定义 Hook 封装并复用有状态逻辑。', contentFormat: 'markdown', status: 'not_started', createdAt: '2026-10-06T06:00:00Z' };
    else { status = 404; body = { msg: '测试接口不存在' }; }
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const waitText = (selector, text) => page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.includes(text), { selector, text });
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  const screenshot = async path => { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path, fullPage: true, animations: 'disabled' }); };
  const clear = () => page.getByRole('button', { name: '清空对话', exact: true }).click();
  const send = async question => { await page.getByLabel('你的问题').fill(question); await page.getByRole('button', { name: '发送', exact: true }).click(); };
  await mkdir('qa', { recursive: true });
  await page.goto(`${base}/agent`); await waitText('.agent-status', '连接千帆');
  assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), true); assert.ok(await page.getByRole('link', { name: '打开私有知识库' }).count());
  await noOverflow(); await screenshot('qa/agent-unconfigured.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(); await screenshot('qa/agent-unconfigured-mobile.png');
  await page.setViewportSize({ width: 1440, height: 1100 });
  configured = true; readyCount = 0; await page.getByRole('button', { name: '刷新问答状态' }).click(); await waitText('.agent-status', '准备好向量');
  readyCount = 2; await page.getByRole('button', { name: '刷新问答状态' }).click(); await waitText('.agent-status', '2 篇文档');
  await noOverflow(); await screenshot('qa/agent-welcome.png');
  await page.getByRole('button', { name: 'React Hooks 有什么好处？' }).click(); assert.equal(await page.getByLabel('你的问题').inputValue(), 'React Hooks 有什么好处？');
  await page.getByLabel('你的问题').press('Enter'); await waitText('.agent-message.bot', '自定义 Hook');
  assert.equal(await page.getByRole('button', { name: '停止生成' }).count(), 1); assert.equal(await page.getByLabel('流式显示').isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: '清空对话' }).isDisabled(), true);
  assert.equal(await page.locator('.agent-message.bot .prose').count(), 0); // 首段可见，结束帧尚未到达。
  await page.evaluate(() => window.releaseRag()); await waitText('.agent-message.bot .prose', '组合式函数');
  assert.equal(await page.locator('.agent-sources details').count(), 2); await page.locator('.agent-sources summary').first().click();
  await waitText('.agent-source-content', '复用有状态逻辑'); assert.equal(await page.getByRole('link', { name: '打开原文' }).first().getAttribute('href'), `/kp/${id}`);
  const requests = await page.evaluate(() => window.ragRequests); assert.equal(requests[0].authorization, 'Bearer agent-browser-test'); assert.equal(requests[0].question, 'React Hooks 有什么好处？');
  await noOverflow(); await screenshot('qa/agent-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(); await screenshot('qa/agent-mobile.png');
  await page.setViewportSize({ width: 320, height: 740 }); await noOverflow();
  const navBox = await page.getByRole('navigation', { name: '主导航' }).boundingBox();
  const assistantBox = await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: 'AI助手', exact: true }).boundingBox();
  assert.ok(assistantBox.x >= navBox.x && assistantBox.x + assistantBox.width <= navBox.x + navBox.width + 1);
  await clear(); await page.evaluate(() => { window.ragMode = 'unknown'; }); await send('法国首都在哪里？'); await page.evaluate(() => window.releaseRag()); await waitText('.agent-message.bot', '我不知道'); assert.equal(await page.locator('.agent-sources').count(), 0);
  await waitText('.agent-boundary', '没有找到');
  await clear(); await page.evaluate(() => { window.ragMode = 'normal'; }); await send('取消回答'); await waitText('.agent-message.bot', '自定义 Hook'); await page.getByRole('button', { name: '停止生成' }).click(); await waitText('.agent-boundary', '已停止'); assert.equal(await page.evaluate(() => window.ragAborts), 1);
  await page.getByRole('button', { name: '重新回答' }).click(); await waitText('.agent-message.bot', '自定义 Hook'); await page.evaluate(() => window.releaseRag()); await waitText('.agent-message.bot .prose', 'Vue');
  assert.equal(await page.locator('.agent-message.user').count(), 1); assert.equal(await page.locator('.agent-message.bot').count(), 1);
  for (const [mode, text] of [['broken', '连接中断'], ['http-error', '额度不足'], ['stream-error', '千帆连接中断']]) {
    await clear(); await page.evaluate(mode => { window.ragMode = mode; }, mode); await send('测试错误'); await waitText('.agent-error', text);
    assert.equal(await page.getByRole('button', { name: '重新回答' }).count(), 1);
  }
  await clear(); await page.getByLabel('流式显示').uncheck(); await send('普通模式'); await waitText('.agent-message.bot .prose', '普通模式'); assert.equal(jsonCalls, 1);
  await clear(); await page.getByLabel('你的问题').fill('第一行'); await page.getByLabel('你的问题').press('Shift+Enter'); assert.equal(await page.getByLabel('你的问题').inputValue(), '第一行\n');
  await page.getByLabel('你的问题').fill(' '); assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), true);
  statusFailure = true; await page.getByRole('button', { name: '刷新问答状态' }).click(); await waitText('.agent-status', '数据库暂时不可用');
  statusFailure = false; await page.getByRole('button', { name: '刷新问答状态' }).click(); await waitText('.agent-status', '2 篇文档');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: 'AI助手', exact: true }).click();
  assert.deepEqual(errors, []);
  console.log('AI助手浏览器验收通过：配置/无向量提示、建议问题、首段增量、UTF-8/CRLF 跨包、来源/原文入口、拒答、停止/重试、断流/额度/上游错误、JSON 模式、键盘/空白校验、1440/390/320px 布局。');
} finally { await browser?.close(); if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close(); }
