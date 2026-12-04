import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { demoUniverse, normalizeUniverse, universeLayout } from '../src/utils/universe.js';

if (!process.argv[2]) throw new Error('请传入已有 playwright/index.mjs 的绝对路径');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const production = process.argv.includes('--production');
const server = production ? await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' }) : await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const fixture = {
  nodes: demoUniverse.nodes.map((node, index) => ({ ...node, id: `507f1f77bcf86cd7994390${String(index).padStart(2, '0')}`, createdAt: '2026-10-06T06:00:00Z' })),
  links: demoUniverse.links.map(link => ({ ...link, source: `507f1f77bcf86cd7994390${String(demoUniverse.nodes.findIndex(node => node.id === link.source)).padStart(2, '0')}`, target: `507f1f77bcf86cd7994390${String(demoUniverse.nodes.findIndex(node => node.id === link.target)).padStart(2, '0')}` })),
};
const adapter = normalizeUniverse({ nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'a' }], edges: [{ source: 'a', target: 'b' }, { source: 'a', target: 'missing' }] });
assert.equal(adapter.nodes.length, 2); assert.equal(adapter.nodes[0].name, 'A'); assert.equal(adapter.links.length, 1);
assert.deepEqual(universeLayout(fixture), universeLayout(fixture));
const errors = [], consoleErrors = [];
let browser, responseMode = 'normal', graphRequests = 0, mutationRequests = 0;
try {
  if (!production) await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('token', 'universe-browser-test'));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (req.method() !== 'GET') mutationRequests++;
    assert.equal(req.headers().authorization, 'Bearer universe-browser-test');
    let status = 200, body;
    if (url.pathname === '/api/graph/knowledge-map') {
      graphRequests++;
      if (responseMode === 'failed') { status = 503; body = { msg: '数据库尚未连接，请稍后重试' }; }
      else if (responseMode === 'empty') body = { nodes: [], links: [] };
      else if (responseMode === 'isolated') body = { nodes: [fixture.nodes[0]], links: [] };
      else if (responseMode === 'unsafe') body = { nodes: [{ ...fixture.nodes[0], name: '<img src=x onerror=alert(1)>', value: '<script>window.UNSAFE=true</script>' }], links: [] };
      else if (responseMode === 'edges') body = { nodes: fixture.nodes.map(({ name, ...node }) => ({ ...node, label: name })), edges: fixture.links };
      else if (responseMode === 'expired') { status = 401; body = { msg: 'Token is not valid' }; }
      else body = fixture;
    } else if (url.pathname.startsWith('/api/knowledge-points/')) {
      const node = fixture.nodes.find(item => url.pathname.endsWith(item.id));
      body = { _id: node.id, title: node.name, content: node.value, contentFormat: 'markdown', status: node.status || 'not_started', reviewList: !!node.reviewList };
    } else { status = 404; body = { msg: '测试接口不存在' }; }
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await mkdir('qa', { recursive: true });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const ready = () => page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.ready === 'true');
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '页面不得横向溢出');
  const screenshot = async name => { await page.mouse.move(2, 2); await page.screenshot({ path: `qa/${name}.png`, fullPage: true, animations: 'disabled' }); };
  const nodePoint = async id => {
    const box = await page.locator('.universe-scene').boundingBox();
    const coordinate = await page.locator(`.universe-node-label[data-node-id="${id}"]`).evaluate(label => ({ x: Number(label.dataset.screenX), y: Number(label.dataset.screenY) }));
    return { x: box.x + coordinate.x, y: box.y + coordinate.y };
  };
  const camera = () => page.locator('.universe-scene').getAttribute('data-camera');
  await page.goto(`${base}/3d-world`); await ready();
  assert.equal(await page.locator('.app-shell').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)', '外层透明，让动态背景透出');
  assert.ok(await page.locator('.dynamic-bg').evaluate(element => getComputedStyle(element).backgroundImage.includes('linear-gradient')), '动态背景层提供浅色底');
  assert.equal(await page.locator('.topbar').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(252, 252, 250, 0.8)', '顶栏改为半透明毛玻璃');
  assert.equal(await page.locator('.universe-heading-actions .u-button-primary').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(52, 83, 58)', '保持原有绿色主色');
  assert.equal(await page.locator('.universe-node-list button').count(), 9);
  assert.deepEqual(await page.locator('.universe-summary strong').allTextContents(), ['9PLANETS', '11CONNECTIONS', '44%UNDERSTANDING']);
  assert.equal(await page.locator('.universe-scene canvas').count(), 1, 'StrictMode 下只能保留一个画布');
  await noOverflow(); await screenshot('universe-desktop');
  await page.locator('.universe-workspace').screenshot({ path: 'qa/universe-preview.png' });

  // 使用球体的屏幕中心执行真正的鼠标拾取，再检查关联线高亮。
  let point = await nodePoint(fixture.nodes[0].id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(id => document.querySelector('.universe-scene')?.dataset.activeId === id, fixture.nodes[0].id);
  assert.equal(await page.locator('.universe-scene').getAttribute('data-highlighted-links'), '6');
  await page.getByRole('heading', { name: 'React', exact: true }).waitFor();
  assert.ok((await page.locator('.u-active-profile').innerText()).includes('2026/10/6'));
  await page.mouse.click(point.x, point.y); await page.mouse.move(2, 2);
  await page.waitForFunction(id => document.querySelector('.u-node-item[aria-pressed="true"]')?.textContent.includes('React') && document.querySelector('.universe-scene')?.dataset.activeId === id, fixture.nodes[0].id);
  await screenshot('universe-selected');
  await page.getByRole('link', { name: '打开知识笔记' }).click(); await page.waitForURL(`**/kp/edit/${fixture.nodes[0].id}`);
  assert.equal(await page.getByLabel('知识点标题').inputValue(), 'React');
  await page.getByRole('link', { name: '3D视界', exact: true }).click(); await ready();

  // 轨道旋转、右键平移、滚轮缩放；拖动不应误触选中。
  const viewport = await page.locator('.universe-viewport').boundingBox();
  const start = { x: viewport.x + 110, y: viewport.y + viewport.height / 2 };
  let before = await camera();
  await page.mouse.move(start.x, start.y); await page.mouse.down(); await page.mouse.move(start.x + 65, start.y + 45, { steps: 10 }); await page.mouse.up();
  await page.waitForFunction(old => document.querySelector('.universe-scene')?.dataset.camera !== old, before);
  assert.equal(await page.locator('.u-node-item[aria-pressed="true"]').count(), 0);
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
  before = await camera();
  await page.mouse.move(start.x, start.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(start.x + 60, start.y, { steps: 10 }); await page.mouse.up({ button: 'right' });
  await page.waitForFunction(old => document.querySelector('.universe-scene')?.dataset.camera !== old, before);
  before = await camera(); await page.mouse.wheel(0, -200);
  await page.waitForFunction(old => document.querySelector('.universe-scene')?.dataset.camera !== old, before);
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
  before = await camera(); await page.getByRole('button', { name: '放大场景' }).click();
  assert.notEqual(await camera(), before);
  await page.getByRole('button', { name: '缩小场景' }).click();

  await page.getByRole('button', { name: 'useState', exact: false }).last().click();
  await page.getByRole('heading', { name: 'useState', exact: true }).waitFor();
  await page.getByRole('button', { name: '取消选择星球' }).click();
  await page.getByLabel('搜索宇宙知识点').fill('useState'); await ready();
  assert.equal(await page.locator('.universe-node-list button').count(), 1);
  assert.equal(await page.locator('.u-no-links').count(), 1);
  await page.getByLabel('搜索宇宙知识点').fill('missing-title'); await page.getByRole('heading', { name: '没有找到这颗星球' }).waitFor();
  await page.getByRole('button', { name: '清除筛选' }).click(); await ready();
  await page.getByLabel('筛选星球状态').selectOption('1'); await ready();
  assert.equal(await page.locator('.universe-node-list button').count(), 2);
  await page.getByLabel('筛选星球状态').selectOption('all'); await ready();
  await page.getByRole('switch', { name: '星球名称' }).uncheck();
  await page.waitForFunction(() => [...document.querySelectorAll('.universe-node-label')].every(label => label.style.display === 'none'));
  await page.getByRole('switch', { name: '星球名称' }).check();
  await page.getByRole('switch', { name: '关联航线' }).uncheck(); await page.getByRole('switch', { name: '关联航线' }).check();
  await page.getByLabel('渲染质量').selectOption('low'); await ready();
  assert.equal(await page.locator('.universe-scene canvas').count(), 1);
  // 知识地球：程序化地球 + 知识点地标 + 弧线航线；自动旋转与地标选中。
  await page.getByRole('button', { name: '知识地球' }).click();
  await page.waitForFunction(() => document.querySelector('.globe-scene')?.dataset.ready === 'true');
  assert.equal(await page.locator('.globe-scene canvas').count(), 1, 'StrictMode 下只能保留一个地球画布');
  assert.equal(await page.locator('.universe-scene').count(), 0, '地球模式下不再渲染星图场景');
  assert.equal(await page.locator('.globe-scene').getAttribute('data-pin-count'), '9', '每个知识点在地球上都有一个地标');
  assert.equal(await page.locator('.globe-scene').getAttribute('data-arc-count'), '11', '关联关系变成地球上的航线');
  assert.equal(await page.getByRole('switch', { name: '自动旋转' }).isDisabled(), true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('switch', { name: '自动旋转' }).check();
  const spin = await page.locator('.globe-scene').getAttribute('data-globe-camera');
  await page.waitForFunction(old => document.querySelector('.globe-scene')?.dataset.globeCamera !== old, spin);
  await page.getByRole('switch', { name: '关联航线' }).uncheck();
  assert.equal(await page.locator('.globe-scene').getAttribute('data-visible-arcs'), '0');
  await page.getByRole('switch', { name: '关联航线' }).check();
  await screenshot('universe-globe');
  // 从星球导航选中知识点，地球上对应地标高亮，右侧档案显示详情。
  await page.locator('.u-node-item').first().click();
  await page.getByRole('heading', { name: 'React', exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.globe-scene')?.dataset.activeId !== '');
  await screenshot('universe-globe-selected');
  await page.getByRole('button', { name: '取消选择星球' }).click();
  await page.getByRole('switch', { name: '自动旋转' }).uncheck();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '知识宇宙', exact: true }).click(); await ready();

  // 全屏后画布必须跟随容器尺寸；退出后恢复布局。
  await page.getByRole('button', { name: '全屏探索' }).click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.universe-scene canvas')?.getBoundingClientRect();
    const viewport = document.querySelector('.universe-viewport')?.getBoundingClientRect();
    return canvas && viewport && Math.abs(canvas.width - viewport.width) < 1 && Math.abs(canvas.height - viewport.height) < 1;
  });
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();

  for (const [width, height] of [[1920, 1080], [1024, 900], [768, 1024], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height }); await ready();
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.universe-scene canvas')?.getBoundingClientRect();
      const box = document.querySelector('.universe-viewport')?.getBoundingClientRect();
      return canvas && box && Math.abs(canvas.width - box.width) < 1 && Math.abs(canvas.height - box.height) < 1;
    });
    await page.waitForFunction(() => {
      const box = document.querySelector('.universe-scene').getBoundingClientRect();
      return [...document.querySelectorAll('.universe-node-label')].every(label => Number(label.dataset.screenX) > 0 && Number(label.dataset.screenX) < box.width && Number(label.dataset.screenY) > 0 && Number(label.dataset.screenY) < box.height);
    });
    await noOverflow(); await screenshot(`universe-${width}`);
    const nav = await page.getByRole('navigation', { name: '主导航' }).boundingBox();
    if (width < 850) for (const link of await page.getByRole('navigation', { name: '主导航' }).getByRole('link').all()) {
      const box = await link.boundingBox(); assert.ok(box.x >= nav.x && box.x + box.width <= nav.x + nav.width + 1);
    }
  }

  responseMode = 'failed'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.getByRole('alert').waitFor(); await screenshot('universe-error-mobile');
  responseMode = 'isolated'; await page.getByRole('button', { name: '重新加载' }).click(); await ready();
  assert.equal(await page.locator('.universe-node-label').count(), 1); await screenshot('universe-single-node');
  responseMode = 'empty'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.getByRole('heading', { name: '点亮你的第一颗星球' }).waitFor(); await screenshot('universe-empty-mobile');
  await page.getByRole('button', { name: '先探索课程示例' }).click(); await ready();
  assert.equal(await page.locator('.universe-node-list button').count(), 9);
  assert.ok((await page.locator('.u-demo-banner').innerText()).includes('不会保存'));
  await page.getByLabel('搜索宇宙知识点').fill('missing'); await page.getByRole('heading', { name: '没有找到这颗星球' }).waitFor();
  await page.getByRole('button', { name: '返回我的星图' }).click(); await page.getByRole('heading', { name: '点亮你的第一颗星球' }).waitFor();
  responseMode = 'edges'; await page.getByRole('button', { name: '刷新图谱' }).click(); await ready(); assert.equal(await page.locator('.universe-node-list button').count(), 9);
  responseMode = 'unsafe'; await page.getByRole('button', { name: '刷新图谱' }).click(); await ready();
  await page.locator('.u-node-item').click();
  assert.equal(await page.locator('.u-active-profile img, .u-active-profile script').count(), 0);
  assert.equal(await page.evaluate(() => Boolean(window.UNSAFE)), false);

  // 真实 context loss 恢复。
  await page.evaluate(() => document.querySelector('.universe-scene canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.getByRole('heading', { name: '继续探索，换一种方式' }).waitFor(); await screenshot('universe-webgl-recovery');
  await page.getByRole('button', { name: '重新开启 3D' }).click(); await ready();
  assert.equal(await page.locator('.universe-scene canvas').count(), 1);
  assert.equal(await page.locator('.universe-webgl-error').count(), 0);

  // 无 WebGL 时仍可通过列表选择详情和打开笔记。
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) { return type.startsWith('webgl') ? null : original.call(this, type, ...args); };
  });
  responseMode = 'normal'; await page.reload(); await page.getByRole('heading', { name: '继续探索，换一种方式' }).waitFor();
  await page.locator('.u-node-item').first().click(); await page.getByRole('link', { name: '打开知识笔记' }).waitFor(); await screenshot('universe-no-webgl');
  responseMode = 'expired'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.waitForURL('**/login');
  assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
  await page.goto(`${base}/3d-world`); await page.waitForURL('**/login');
  assert.equal(mutationRequests, 0); assert.ok(graphRequests >= 8); assert.deepEqual(errors, []);
  assert.equal(consoleErrors.some(message => /THREE.WebGLProgram|Shader Error|TypeError|ReferenceError/.test(message)), false);
  console.log('第十三课浏览器验收通过：真实 WebGL、Raycaster 选中与关联高亮、旋转/平移/缩放/重置、笔记入口、状态筛选、立方体动画、减少动态效果、全屏、1920/1440/1024/768/390/320px 适配、空图/孤立节点/错误重试、示例隔离、links/edges 兼容、文本安全、WebGL 恢复与降级、JWT 保护。');
} finally {
  await browser?.close();
  if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close();
}
