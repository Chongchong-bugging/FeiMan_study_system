import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { graphOption, graphTooltip, nodeCategory } from '../src/utils/knowledgeGraph.js';

if (!process.argv[2]) throw new Error('请传入已有 playwright/index.mjs 的绝对路径');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const production = process.argv.includes('--production');
const server = production
  ? await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  : await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const ids = Array.from({ length: 5 }, (_, index) => `507f1f77bcf86cd79943901${index}`);
const fixture = {
  nodes: [
    { id: ids[0], name: 'React Hooks', value: '函数组件的状态与副作用，关联 useState 和 useEffect。', symbolSize: 48, status: 'mastered', reviewList: true, createdAt: '2026-10-06T06:00:00Z' },
    { id: ids[1], name: 'useState', value: '保存与更新状态。', symbolSize: 40, status: 'in_progress', reviewList: true, createdAt: '2026-10-05T06:00:00Z' },
    { id: ids[2], name: 'useEffect', value: '在组件中同步外部系统。', symbolSize: 38, status: 'in_progress', reviewList: false, createdAt: '2026-10-04T06:00:00Z' },
    { id: ids[3], name: 'Vue Composition API', value: '组合式函数封装与复用逻辑。', symbolSize: 42, status: 'not_started', reviewList: false, createdAt: '2026-10-03T06:00:00Z' },
    { id: ids[4], name: '学习方法', value: '用自己的话解释一个概念。', symbolSize: 34, status: 'not_started', reviewList: false, createdAt: '2026-10-02T06:00:00Z' },
  ],
  links: [
    { source: ids[0], target: ids[1], relation: '引用' },
    { source: ids[0], target: ids[2], relation: '引用' },
    { source: ids[1], target: ids[0], relation: '引用' },
    { source: ids[3], target: ids[0], relation: '引用' },
  ],
};
assert.equal(nodeCategory(fixture.nodes[0]), 0); // 已掌握优先于复习标记。
assert.equal(nodeCategory(fixture.nodes[1]), 1);
assert.equal(nodeCategory(fixture.nodes[2]), 2);
const options = graphOption(fixture.nodes, fixture.links);
assert.equal(options.series[0].layout, 'force');
assert.equal(options.series[0].emphasis.focus, 'adjacency');
const unsafe = graphTooltip({ dataType: 'node', data: { name: '<img src=x onerror=alert(1)>', value: '<script>alert(1)</script>', createdAt: 'invalid' } });
assert.ok(!unsafe.includes('<img')); assert.ok(!unsafe.includes('<script>')); assert.ok(unsafe.includes('&lt;script&gt;'));

let browser, mode = 'normal', graphRequests = 0;
const errors = [];
try {
  if (!production) await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('token', 'graph-browser-test'));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    assert.equal(req.headers().authorization, 'Bearer graph-browser-test');
    let status = 200, body;
    if (url.pathname === '/api/graph/knowledge-map') {
      graphRequests++;
      if (mode === 'failed') { status = 503; body = { msg: '数据库尚未连接，请稍后重试' }; }
      else if (mode === 'empty') body = { nodes: [], links: [] };
      else if (mode === 'isolated') body = { nodes: [fixture.nodes[0]], links: [] };
      else if (mode === 'expired') { status = 401; body = { msg: 'Token is not valid' }; }
      else body = fixture;
    } else if (url.pathname.startsWith('/api/knowledge-points/')) {
      const node = fixture.nodes.find(item => url.pathname.endsWith(item.id));
      body = { _id: node.id, title: node.name, content: node.value, contentFormat: 'markdown', status: node.status, reviewList: node.reviewList };
    } else { status = 404; body = { msg: '测试接口不存在' }; }
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await mkdir('qa', { recursive: true });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const green = () => page.locator('.graph-canvas svg path[fill="#527c59"]').first();
  const waitGraph = async () => {
    await green().waitFor();
    await page.evaluate(() => { delete window.graphLayoutProbe; });
    await page.waitForFunction(() => {
      const box = document.querySelector('.graph-canvas svg path[fill="#527c59"]')?.getBoundingClientRect();
      if (!box || document.querySelector('.graph-panel')?.getAttribute('aria-busy') !== 'false') return false;
      const previous = window.graphLayoutProbe;
      const stable = previous && Math.hypot(box.x - previous.x, box.y - previous.y) < 0.2 ? previous.stable + 1 : 0;
      window.graphLayoutProbe = { x: box.x, y: box.y, stable };
      return stable >= 12;
    });
  };
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const shot = async name => { await page.mouse.move(5, 5); await page.screenshot({ path: `qa/${name}.png`, fullPage: true, animations: 'disabled' }); };
  const center = async locator => { const box = await locator.boundingBox(); assert.ok(box?.width > 0); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  await page.goto(`${base}/graph`); await waitGraph();
  assert.equal(await page.locator('.graph-stats strong').allTextContents().then(values => values.join(',')), '5,4,4');
  assert.equal(await page.locator('.graph-canvas svg path[fill="#527c59"]').count(), 1);
  assert.equal(await page.locator('.graph-canvas svg path[fill="#c58a44"]').count(), 1);
  assert.equal(await page.locator('.graph-canvas svg path[fill="#648eaf"]').count(), 3);
  await noOverflow(); await shot('graph-desktop');
  await page.locator('.graph-workbench').screenshot({ path: 'qa/graph-preview.png', animations: 'disabled' });

  let point = await center(green()); await page.mouse.move(point.x, point.y);
  await page.waitForFunction(() => [...document.querySelectorAll('.graph-canvas div')].some(element => element.textContent.includes('创建时间：') && element.textContent.includes('React Hooks')));
  assert.ok(await page.locator('.graph-canvas').innerText().then(text => text.includes('2026/10/6')));
  await page.screenshot({ path: 'qa/graph-tooltip.png', fullPage: true, animations: 'disabled' });
  // 实际 SVG 节点拖动、画布平移和滚轮缩放，不只检查配置。
  await page.mouse.down(); await page.mouse.move(point.x + 65, point.y + 35, { steps: 10 });
  await page.waitForFunction(({ x, y }) => {
    const box = document.querySelector('.graph-canvas svg path[fill="#527c59"]')?.getBoundingClientRect();
    return box && Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y) > 15;
  }, point);
  await page.mouse.up();
  await page.getByRole('button', { name: '重置视图' }).click(); await waitGraph();
  const before = await center(green()), canvas = await page.locator('.graph-canvas').boundingBox();
  const panStart = { x: canvas.x + canvas.width * 0.28, y: canvas.y + canvas.height * 0.28 };
  await page.mouse.move(panStart.x, panStart.y); await page.mouse.down();
  await page.mouse.move(panStart.x + 68, panStart.y + 40, { steps: 8 }); await page.mouse.up();
  const panned = await center(green()); assert.ok(Math.hypot(panned.x - before.x, panned.y - before.y) > 20);
  const stateCenter = await center(page.locator('.graph-canvas svg path[fill="#c58a44"]').first());
  const hookCenter = await center(green());
  const distanceBefore = Math.hypot(stateCenter.x - hookCenter.x, stateCenter.y - hookCenter.y);
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.wheel(0, -220);
  await page.waitForFunction(distance => {
    const a = document.querySelector('.graph-canvas svg path[fill="#527c59"]')?.getBoundingClientRect();
    const b = document.querySelector('.graph-canvas svg path[fill="#c58a44"]')?.getBoundingClientRect();
    return a && b && Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) > distance * 1.05;
  }, distanceBefore);
  await page.getByRole('button', { name: '重置视图' }).click(); await waitGraph();
  point = await center(green()); await page.mouse.click(point.x, point.y);
  await page.waitForURL(`**/kp/edit/${ids[0]}`); await page.getByLabel('知识点标题').waitFor();
  assert.equal(await page.getByLabel('知识点标题').inputValue(), 'React Hooks');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '知识图谱', exact: true }).click(); await waitGraph();
  await page.getByLabel('搜索图谱知识点').fill('useState');
  await page.waitForFunction(() => document.querySelectorAll('.graph-canvas svg path[fill="#c58a44"]').length === 1 && document.querySelectorAll('.graph-canvas svg path[fill="#527c59"]').length === 0);
  assert.equal(await page.locator('.graph-no-links').count(), 1);
  await page.getByLabel('搜索图谱知识点').fill('no-matching-title'); await page.getByRole('heading', { name: '没有匹配的知识点' }).waitFor();
  await page.getByRole('button', { name: '清除筛选' }).click(); await waitGraph();
  await page.getByLabel('筛选节点状态').selectOption('0'); await waitGraph();
  assert.equal(await page.locator('.graph-canvas svg path[fill="#c58a44"]').count(), 0);
  await page.getByLabel('筛选节点状态').selectOption('all'); await waitGraph();
  await page.getByText('知识点索引', { exact: false }).first().click();
  assert.equal(await page.locator('.graph-directory-list a').count(), 5);
  assert.equal(await page.locator('.graph-directory-list a').first().getAttribute('href'), `/kp/edit/${ids[0]}`);
  const waitResponsiveChart = async () => {
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.graph-canvas')?.getBoundingClientRect();
      const svg = document.querySelector('.graph-canvas svg')?.getBoundingClientRect();
      const node = document.querySelector('.graph-canvas svg path[fill="#527c59"]')?.getBoundingClientRect();
      return canvas && svg && node && Math.abs(canvas.width - svg.width) < 1
        && node.x + node.width / 2 >= canvas.x && node.x + node.width / 2 <= canvas.right
        && node.y + node.height / 2 >= canvas.y && node.y + node.height / 2 <= canvas.bottom;
    });
    await waitGraph();
  };
  await page.setViewportSize({ width: 390, height: 844 }); await waitResponsiveChart(); await noOverflow(); await shot('graph-mobile');
  await page.setViewportSize({ width: 320, height: 740 }); await waitResponsiveChart(); await noOverflow(); await shot('graph-mobile-320');
  const nav = await page.getByRole('navigation', { name: '主导航' }).boundingBox();
  for (const name of ['知识库', '新建知识点', '私有知识库', '知识图谱', 'AI助手']) {
    const box = await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true }).boundingBox();
    assert.ok(box.x >= nav.x && box.x + box.width <= nav.x + nav.width + 1);
  }
  mode = 'failed'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.getByRole('alert').waitFor();
  assert.ok((await page.getByRole('alert').innerText()).includes('数据库尚未连接'));
  await shot('graph-error-mobile');
  mode = 'normal'; await page.getByRole('button', { name: '重新加载' }).click(); await waitGraph();
  mode = 'isolated'; await page.getByRole('button', { name: '刷新图谱' }).click(); await waitGraph();
  assert.equal(await page.locator('.graph-no-links').count(), 1);
  await shot('graph-single-node');
  mode = 'empty'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.getByRole('heading', { name: '从第一个知识点开始' }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1100 }); await shot('graph-empty');
  assert.equal(await page.getByRole('link', { name: '创建知识点' }).getAttribute('href'), '/kp/new');
  mode = 'expired'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.waitForURL('**/login');
  assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
  await page.evaluate(() => localStorage.removeItem('token')); await page.goto(`${base}/graph`); await page.waitForURL('**/login');
  assert.deepEqual(errors, []); assert.ok(graphRequests >= 8);
  console.log('知识图谱浏览器验收通过：SVG 渲染、状态颜色、悬停/创建时间、节点编辑跳转、节点拖拽、画布平移/缩放/重置、筛选、索引链接、空图/孤立节点、失败重试、登录保护与过期、1440/390/320px 布局。');
} finally {
  await browser?.close();
  if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close();
}
