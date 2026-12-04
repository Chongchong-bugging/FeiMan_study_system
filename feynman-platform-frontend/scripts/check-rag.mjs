// UI 验收使用接口替身；与后端 HTTP / 持久化测试互补，不访问真实数据库或千帆。
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createServer, preview } from 'vite';
if (!process.argv[2]) throw new Error('请提供已有的 playwright/index.mjs 绝对路径');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const require = createRequire(import.meta.url);
const { splitText } = require('../../feynman-platform-backend/services/textSplitter.js');
const id = '507f1f77bcf86cd799439011';
const doc = { knowledgePointId: id, title: 'React Hooks 学习笔记', state: 'pending_configuration', chunkCount: 3, dimension: 0, recoverable: false, message: '尚未配置千帆，请填写后端配置' };
const point = { _id: id, title: doc.title, content: await readFile(new URL('../../examples/react-hooks.txt', import.meta.url), 'utf8'), contentFormat: 'markdown', status: 'not_started' };
doc.chunkCount = splitText(point.content).chunks.length;
doc.updatedAt = '2026-10-06T06:00:00.000Z';
let configured = false, requestFailure = false, uploading = false, uploadCount = 0, previewCount = 0, automaticSyncCount = 0, reindexCount = 0, indexFailure = false;
const docs = [doc, { ...doc, knowledgePointId: '507f1f77bcf86cd799439013', title: 'Vue Composition API', state: 'not_indexed', recoverable: true, chunkCount: 0 }, { ...doc, knowledgePointId: '507f1f77bcf86cd799439015', title: 'JavaScript 闭包与作用域', state: 'failed', recoverable: true, chunkCount: 2, message: '向量服务暂时不可用，请重新索引。' }], errors = [];
const production = process.argv.includes('--production');
const server = production ? await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error' }) : await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error' });
let browser;
try {
  if (!production) await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('token', 'rag-browser-test'));
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedChunk = value; } } }));
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let status = 200, body;
    if (url.pathname === '/api/knowledge-base/status') {
      const documents = docs.map((d, index) => ({ ...d, ...(configured && index === 2 && indexFailure && { state: 'failed', recoverable: false, message: '千帆鉴权或模型权限不足，请检查凭证与模型开通状态。' }) }));
      body = { provider: configured ? { configured: true, model: 'test-embedding' } : { configured: false, message: '尚未配置千帆' }, documentCount: docs.length, chunkCount: docs.reduce((sum, d) => sum + d.chunkCount, 0), readyCount: documents.filter(d => d.state === 'ready').length, documents };
    }
    else if (/\/knowledge-base\/documents\/[a-f\d]+$/.test(url.pathname)) {
      const requestedId = url.pathname.split('/').at(-1), requestedDoc = docs.find(item => item.knowledgePointId === requestedId);
      body = { ...splitText(requestedDoc?.content || point.content, { metadata: { knowledgePointId: requestedId } }), title: requestedDoc?.title || point.title };
    }
    else if (url.pathname.endsWith('/sync')) {
      const automatic = req.postData() && req.postDataJSON()?.mode === 'automatic'; if (automatic) automaticSyncCount++;
      const targets = docs.filter(d => d.recoverable); targets.forEach(d => { d.state = configured ? 'ready' : 'pending_configuration'; d.recoverable = false; d.chunkCount ||= 1; });
      status = 202; body = { queued: configured ? targets.length : 0, pending: configured ? 0 : targets.length, skipped: docs.length - targets.length, failed: 0, errors: [] };
    }
    else if (url.pathname.endsWith('/reindex')) { reindexCount++; indexFailure = false; status = 202; body = { index: { ...doc, state: configured ? 'queued' : 'pending_configuration' } }; }
    else if (url.pathname.endsWith('/preview')) {
      previewCount++;
      if (requestFailure) { status = 503; body = { msg: '预览暂时不可用，请重试' }; } else body = splitText(req.postDataJSON().content, { strategy: req.postDataJSON().strategy });
    } else if (url.pathname.endsWith('/upload')) {
      uploading = true; uploadCount++; await new Promise(resolve => setTimeout(resolve, 250));
      assert.match(req.headers()['content-type'], /^multipart\/form-data; boundary=/);
      assert.match(req.postData(), /name="file"; filename="notes.txt"/);
      const uploadedId = '507f1f77bcf86cd799439012';
      docs.push({ ...doc, knowledgePointId: uploadedId, title: '导入笔记', content: 'useEffect 的清理函数释放资源。', chunkCount: 1 });
      status = 201; body = { knowledgePoint: { _id: uploadedId }, index: doc }; uploading = false;
    } else if (url.pathname.endsWith('/search')) body = { results: [{ pageContent: 'useEffect 在清理函数中取消订阅。', metadata: { knowledgePointId: id, title: doc.title }, score: 0.91 }] };
    else if (url.pathname === '/api/knowledge-points') body = [point];
    else if (url.pathname === `/api/knowledge-points/${id}`) body = point;
    else { status = 404; body = { msg: '测试路由不存在' }; }
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const waitText = (selector, text) => page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.includes(text), { selector, text });
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  const screenshot = async path => { await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.screenshot({ path, fullPage: true, animations: 'disabled' }); };
  await mkdir('qa', { recursive: true });
  await page.goto(`${base}/knowledge-base`); await waitText('.rag-provider', '等待连接千帆');
  assert.equal(automaticSyncCount, 1); assert.equal(await page.locator('.rag-state.not_indexed, .rag-state.failed').count(), 0);
  assert.equal(await page.locator('.rag-state.pending_configuration').count(), 3); await waitText('.rag-notice', '已自动整理');
  await page.getByRole('button', { name: '刷新', exact: true }).click(); await waitText('.rag-provider', '等待连接千帆'); assert.equal(automaticSyncCount, 1);
  await page.getByRole('tab', { name: '语义检索' }).click();
  assert.equal(await page.getByRole('button', { name: '检索片段', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: '查看文档', exact: true }).click();
  await page.getByLabel('搜索知识文档').fill('react'); assert.equal(await page.locator('.rag-document').count(), 1);
  await page.getByLabel('搜索知识文档').fill('没有这个标题'); await waitText('.rag-empty', '没有匹配');
  await page.getByRole('button', { name: '清除筛选' }).click(); assert.equal(await page.locator('.rag-document').count(), 3);
  await page.getByLabel('筛选索引状态').selectOption('attention'); assert.equal(await page.locator('.rag-document').count(), 0); await waitText('.rag-empty', '没有匹配');
  await page.getByLabel('筛选索引状态').selectOption('all');
  await noOverflow(); await screenshot('qa/rag-desktop.png');
  await page.getByRole('button', { name: '查看分块', exact: true }).first().click(); await waitText('.rag-preview-panel', 'CHUNK 01');
  await page.getByRole('button', { name: '下一个文本块' }).click(); await waitText('.rag-current-chunk', 'CHUNK 02'); assert.ok(await page.locator('.rag-current-chunk mark').count());
  await page.getByRole('button', { name: '复制正文', exact: true }).click(); await waitText('.rag-copy-message', '已复制'); assert.ok((await page.evaluate(() => window.copiedChunk)).length > 100);
  await page.getByRole('button', { name: '全部展开', exact: true }).click(); assert.equal(await page.locator('.rag-all-chunks .rag-chunk').count(), doc.chunkCount);
  await page.getByRole('button', { name: '逐块查看', exact: true }).click();
  await page.getByRole('button', { name: '同步知识库' }).click(); await waitText('.rag-notice', '3 篇无需重复处理');
  await screenshot('qa/rag-chunks-desktop.png');
  await page.getByRole('tab', { name: '文档与索引' }).focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.getByRole('tab', { name: '分块实验' }).getAttribute('aria-selected'), 'true');
  for (const strategy of ['character', 'markdown', 'recursive']) {
    await page.locator(`input[value="${strategy}"]`).check(); await page.getByRole('button', { name: '预览分块', exact: true }).click(); await waitText('.rag-chunks', 'CHUNK 01');
  }
  assert.equal(previewCount, 3); await screenshot('qa/rag-splitters-desktop.png');
  requestFailure = true; await page.getByLabel('待分割文本').fill('这段正文在失败后必须保留。'); await page.getByRole('button', { name: '预览分块', exact: true }).click(); await waitText('[role="alert"]', '预览暂时不可用');
  assert.equal(await page.getByLabel('待分割文本').inputValue(), '这段正文在失败后必须保留。'); requestFailure = false;
  await page.getByRole('button', { name: '预览分块', exact: true }).click(); await waitText('.rag-chunks', '这段正文');
  await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(); await screenshot('qa/rag-splitters-mobile.png');
  await page.getByRole('tab', { name: '文档与索引' }).click();
  await page.getByLabel('选择学习文档').setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a text file') }); await waitText('.rag-field-error', '请选择');
  await page.evaluate(() => { const dataTransfer = new DataTransfer(); dataTransfer.items.add(new File(['这是通过拖拽选择的笔记。'], 'drag.txt', { type: 'text/plain' })); document.querySelector('.rag-file-zone').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer })); });
  await waitText('.rag-file-zone', 'drag.txt');
  await page.getByRole('button', { name: '移除文件', exact: true }).click(); assert.equal(await page.getByLabel('文档标题').inputValue(), '');
  await page.getByLabel('选择学习文档').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('useEffect 的清理函数释放资源。') });
  await page.getByLabel('文档标题').fill('导入笔记'); await page.getByRole('button', { name: '导入并建立索引' }).click();
  assert.equal(await page.getByLabel('选择学习文档').isDisabled(), true);
  await waitText('.rag-notice', '文档已保存并分块'); assert.equal(uploading, false); assert.equal(uploadCount, 1); assert.equal(await page.getByLabel('文档标题').inputValue(), '');
  await waitText('.rag-preview-panel', '导入笔记'); assert.equal(await page.locator('.rag-chunk-nav button').count(), 1);
  await noOverflow(); await screenshot('qa/rag-mobile.png');
  await page.setViewportSize({ width: 320, height: 740 }); await noOverflow();
  configured = true; docs.forEach(d => { d.recoverable = true; });
  await page.getByRole('button', { name: '刷新', exact: true }).click(); await waitText('.rag-provider', '千帆已配置');
  assert.equal(automaticSyncCount, 2); assert.equal(await page.locator('.rag-state.pending_configuration').count(), 0);
  indexFailure = true; await page.getByRole('button', { name: '刷新', exact: true }).click(); await waitText('.rag-document-problem', '模型权限不足');
  await page.getByLabel('筛选索引状态').selectOption('attention'); assert.equal(await page.locator('.rag-document').count(), 1);
  await page.getByRole('button', { name: '重试索引', exact: true }).click(); await waitText('.rag-notice', '已提交索引任务');
  assert.equal(reindexCount, 1); await waitText('.rag-empty', '没有匹配'); await page.getByLabel('筛选索引状态').selectOption('all');
  docs[0].state = 'interrupted'; docs[0].recoverable = true;
  await page.getByRole('button', { name: '刷新', exact: true }).click(); await waitText('.rag-notice', '1 篇已提交向量化');
  assert.equal(automaticSyncCount, 3); assert.equal(await page.locator('.rag-state.interrupted').count(), 0);
  await page.getByRole('tab', { name: '语义检索' }).click();
  await page.getByLabel('检索问题').fill('如何清理副作用？'); await page.getByRole('button', { name: '检索片段', exact: true }).click(); await waitText('.rag-search-results', '取消订阅'); await noOverflow();
  await page.setViewportSize({ width: 1440, height: 1080 }); await screenshot('qa/rag-search-desktop.png');
  await page.goto(`${base}/kp/${id}`); await waitText('.note-paper', 'useEffect');
  await page.getByRole('link', { name: '查看文档分块' }).click(); await waitText('.rag-preview-panel', 'CHUNK 01');
  assert.ok(page.url().includes('document=' + id));
  await page.goto(`${base}/kp/${id}`); await waitText('.note-paper', 'useEffect');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '私有知识库' }).click(); await waitText('.rag-provider', '千帆已配置');
  assert.deepEqual(errors, []);
  console.log(`${production ? '生产' : '开发'} RAG 浏览器验收通过：旧笔记自动整理/去重、中断任务自动恢复、权限失败原因/单篇重试、文档搜索/筛选、逐块导航/重叠/复制、键盘页签、拖拽/multipart 上传、三种策略、语义检索与 1440 / 390 / 320px 布局。`);
} finally {
  await browser?.close();
  if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close();
}
