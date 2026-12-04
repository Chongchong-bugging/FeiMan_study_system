import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { demoUniverse } from '../src/utils/universe.js';

if (!process.argv[2]) throw new Error('请传入已有 playwright/index.mjs 的绝对路径');
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const production = process.argv.includes('--production');
const server = production ? await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' }) : await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const fixture = {
  nodes: demoUniverse.nodes.map((node, index) => ({ ...node, id: `507f1f77bcf86cd7994390${String(index).padStart(2, '0')}`, createdAt: '2026-10-06T06:00:00Z' })),
  links: demoUniverse.links.map(link => ({ ...link, source: `507f1f77bcf86cd7994390${String(demoUniverse.nodes.findIndex(node => node.id === link.source)).padStart(2, '0')}`, target: `507f1f77bcf86cd7994390${String(demoUniverse.nodes.findIndex(node => node.id === link.target)).padStart(2, '0')}` })),
};
let browser, responseMode = 'normal', graphRequests = 0, mutationRequests = 0;
const errors = [], consoleErrors = [];
try {
  if (!production) await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'no-preference', hasTouch: true });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('token', 'force-universe-browser-test'));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (req.method() !== 'GET') mutationRequests++;
    assert.equal(req.headers().authorization, 'Bearer force-universe-browser-test');
    let status = 200, body;
    if (url.pathname === '/api/graph/knowledge-map') {
      graphRequests++;
      if (responseMode === 'failed') { status = 503; body = { msg: '数据库尚未连接，请稍后重试' }; }
      else if (responseMode === 'empty') body = { nodes: [], links: [] };
      else if (responseMode === 'single') body = { nodes: [fixture.nodes[0]], links: [] };
      else if (responseMode === 'long-titles') body = { ...fixture, nodes: fixture.nodes.map(node => ({ ...node, name: `${node.name}：组件、状态与副作用之间的知识联系` })) };
      else if (responseMode === 'unsafe') body = { nodes: [{ ...fixture.nodes[0], name: '<img src=x onerror=alert(1)>', value: '<script>window.UNSAFE=true</script>' }], links: [] };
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
  const scene = page.locator('.universe-scene');
  const settled = () => page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.layoutState === 'settled');
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '页面不得横向溢出');
  const capture = async (name, clearPointer = true) => { if (clearPointer) await page.mouse.move(2, 2); await page.screenshot({ path: `qa/${name}.png`, fullPage: true, animations: 'disabled' }); };
  const worldPosition = id => page.locator(`.universe-node-label[data-node-id="${id}"]`).getAttribute('data-world-position');
  const nodePoint = async id => {
    const box = await scene.boundingBox();
    const coordinate = await page.locator(`.universe-node-label[data-node-id="${id}"]`).evaluate(label => ({ x: Number(label.dataset.screenX), y: Number(label.dataset.screenY) }));
    return { x: box.x + coordinate.x, y: box.y + coordinate.y };
  };
  const assertEdgesFollow = async () => {
    // 一次浏览器求值读取同一帧，避免两次 locator 调用之间模拟已移动。
    const distances = await scene.evaluate(element => {
      const data = element.dataset;
      return [[data.linkSource, data.linkStart], [data.linkTarget, data.linkEnd]].map(([id, coordinate]) => {
        const node = element.querySelector(`.universe-node-label[data-node-id="${id}"]`).dataset.worldPosition.split(',').map(Number);
        const edge = coordinate.split(',').map(Number);
        return Math.hypot(...node.map((value, i) => value - edge[i]));
      });
    });
    assert.ok(distances.every(value => value < 0.001), '连接线端点跟随星球');
  };
  const assertLabelsClear = async (expectedId = null) => {
    const result = await scene.evaluate(element => {
      const origin = element.getBoundingClientRect();
      const labels = [...element.querySelectorAll('.universe-node-label')];
      const planets = labels.filter(label => label.dataset.planetBounds).map(label => JSON.parse(label.dataset.planetBounds));
      const boxes = labels.filter(label => getComputedStyle(label).display !== 'none').map(label => {
        const rect = label.getBoundingClientRect();
        return { id: label.dataset.nodeId, left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top };
      });
      const obstacles = [...element.parentElement.querySelectorAll('.u-selection-overlay, .universe-viewport-tools, .universe-scene-caption, .universe-compass, .u-no-links')]
        .filter(node => getComputedStyle(node).visibility !== 'hidden' && node.getClientRects().length)
        .map(node => { const box = node.getBoundingClientRect(); return { left: box.left - origin.left, top: box.top - origin.top, right: box.right - origin.left, bottom: box.bottom - origin.top }; });
      const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const failures = [];
      for (const label of boxes) {
        if (planets.some(planet => overlaps(label, planet))) failures.push(`标签遮挡星球: ${label.id}`);
        if (obstacles.some(obstacle => overlaps(label, obstacle))) failures.push(`标签遮挡界面: ${label.id}`);
        if (label.left < -0.5 || label.top < -0.5 || label.right > origin.width + 0.5 || label.bottom > origin.height + 0.5) failures.push(`标签超出画布: ${label.id}`);
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlaps(boxes[i], boxes[j])) failures.push('标签互相重叠');
      return { ids: boxes.map(box => box.id), failures };
    });
    assert.deepEqual(result.failures, []);
    assert.deepEqual(result.ids, expectedId ? [expectedId] : [], '只显示当前悬停或触摸选中的名称');
  };
  await page.goto(`${base}/knowledge-universe`); await ready();
  assert.equal(await scene.getAttribute('data-force-dimensions'), '3');
  assert.equal(await scene.locator('canvas').count(), 1);
  assert.equal(await page.locator('.universe-node-list button').count(), 9);
  assert.deepEqual(await page.locator('.universe-summary strong').allTextContents(), ['9PLANETS', '11CONNECTIONS', '44%UNDERSTANDING']);
  assert.equal(await page.locator('.app-shell').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
  assert.ok(await page.locator('.dynamic-bg').evaluate(element => getComputedStyle(element).backgroundImage.includes('linear-gradient')));
  // 观察真正的 RAF tick、节点位移和几何缓冲区同步；暂停后两者都固定。
  await page.getByRole('button', { name: '重新布局', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.layoutState === 'running');
  const initial = await worldPosition(fixture.nodes[1].id);
  const initialEdge = await scene.getAttribute('data-link-start');
  await page.waitForFunction(({ id, old }) => document.querySelector(`.universe-node-label[data-node-id="${id}"]`)?.dataset.worldPosition !== old, { id: fixture.nodes[1].id, old: initial });
  await page.waitForFunction(old => document.querySelector('.universe-scene')?.dataset.linkStart !== old, initialEdge);
  await assertEdgesFollow();
  await page.getByRole('button', { name: '暂停布局', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.layoutState === 'paused');
  const pauseTicks = await scene.getAttribute('data-layout-ticks');
  const pausedPosition = await worldPosition(fixture.nodes[1].id);
  await page.waitForTimeout(300);
  assert.equal(await scene.getAttribute('data-layout-ticks'), pauseTicks);
  assert.equal(await worldPosition(fixture.nodes[1].id), pausedPosition);
  await page.getByLabel('搜索宇宙知识点').fill('useState'); await ready();
  assert.equal(await page.locator('.universe-node-list button').count(), 1);
  assert.equal(await worldPosition(fixture.nodes[1].id), pausedPosition, '筛选不重新随机布局');
  await page.getByLabel('渲染质量').selectOption('low'); await ready();
  assert.equal(await worldPosition(fixture.nodes[1].id), pausedPosition, '切换质量保留布局');
  await page.getByLabel('搜索宇宙知识点').fill(''); await ready();
  await page.getByRole('button', { name: '继续布局', exact: true }).click(); await settled();
  assert.ok(Number(await scene.getAttribute('data-layout-alpha')) <= 0.004);
  assert.ok(Number(await scene.getAttribute('data-layout-ticks')) > 20);
  await assertEdgesFollow(); await noOverflow(); await assertLabelsClear(); await capture('force-universe-desktop');
  await page.locator('.universe-workspace').screenshot({ path: 'qa/force-universe-preview.png' });

  let point = await nodePoint(fixture.nodes[0].id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(id => document.querySelector('.universe-scene')?.dataset.activeId === id, fixture.nodes[0].id);
  await assertLabelsClear(fixture.nodes[0].id);
  await capture('force-universe-hover-label', false);
  // 名称开关控制悬停提示；移开鼠标后，点击固定的档案仍保留，名称收起。
  await page.getByRole('switch', { name: '星球名称' }).uncheck();
  point = await nodePoint(fixture.nodes[0].id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(() => [...document.querySelectorAll('.universe-node-label')].every(label => label.style.display === 'none'));
  await assertLabelsClear();
  await page.getByRole('switch', { name: '星球名称' }).check();
  point = await nodePoint(fixture.nodes[0].id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(id => document.querySelector('.universe-scene')?.dataset.activeId === id, fixture.nodes[0].id);
  await assertLabelsClear(fixture.nodes[0].id);
  assert.equal(await scene.getAttribute('data-highlighted-links'), '6');
  await page.mouse.click(point.x, point.y); await page.mouse.move(2, 2);
  await page.getByRole('region', { name: '选中星球摘要' }).waitFor();
  assert.equal(await page.locator('.u-selection-overlay h3').innerText(), 'React');
  assert.ok((await page.locator('.u-selection-overlay p').innerText()).includes('声明式界面'));
  assert.equal(await scene.getAttribute('data-active-id'), fixture.nodes[0].id);
  // 重复点击不会把高亮色误存成原始色，且浮层按钮不触发画布拾取。
  await page.mouse.click(point.x, point.y); await page.mouse.move(2, 2);
  assert.equal(await page.locator('.u-node-item[aria-pressed="true"]').count(), 1);
  await assertLabelsClear(); await capture('force-universe-selected');
  await page.getByRole('button', { name: '关闭星球浮层' }).click();
  await page.waitForFunction(() => !document.querySelector('.u-selection-overlay'));
  const listNode = page.locator('.u-node-item').filter({ hasText: 'useState' });
  await listNode.focus(); await page.keyboard.press('Enter');
  await page.locator('.u-active-profile').getByRole('heading', { name: 'useState', exact: true }).waitFor();
  await page.locator('.u-active-profile').getByRole('link', { name: '打开知识笔记' }).click();
  await page.waitForURL(`**/kp/edit/${fixture.nodes[1].id}`);
  assert.equal(await page.getByLabel('知识点标题').inputValue(), 'useState');
  await page.getByRole('link', { name: '知识宇宙', exact: true }).click(); await ready(); await settled();
  // 空白点击清除选择；拖拽旋转不选中。
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
  const rootPoint = await nodePoint(fixture.nodes[0].id);
  await page.mouse.click(rootPoint.x, rootPoint.y);
  await page.getByRole('region', { name: '选中星球摘要' }).waitFor();
  const box = await scene.boundingBox();
  await page.mouse.click(box.x + 25, box.y + box.height / 2);
  await page.waitForFunction(() => !document.querySelector('.u-node-item[aria-pressed="true"]'));
  const camera = await scene.getAttribute('data-camera');
  await page.mouse.move(box.x + 80, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + box.height / 2 + 40, { steps: 10 }); await page.mouse.up();
  await page.waitForFunction(old => document.querySelector('.universe-scene')?.dataset.camera !== old, camera);
  assert.equal(await page.locator('.u-node-item[aria-pressed="true"]').count(), 0);
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
  await page.getByRole('switch', { name: '关联航线' }).uncheck();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.visibleLinks === '0');
  await page.getByRole('switch', { name: '关联航线' }).check();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.visibleLinks === '11');
  // 名称碰撞检查跟随视角，而不是只在默认视角正确。
  for (let i = 0; i < 3; i++) {
    const area = await scene.boundingBox();
    await page.mouse.move(area.x + 80, area.y + area.height / 2); await page.mouse.down();
    await page.mouse.move(area.x + 170 + i * 20, area.y + area.height / 2 + 35, { steps: 8 }); await page.mouse.up();
    await page.mouse.move(2, 2);
    await assertLabelsClear();
    await scene.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const target = await scene.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return [...element.querySelectorAll('.universe-node-label')].map(label => ({ x: rect.left + Number(label.dataset.screenX), y: rect.top + Number(label.dataset.screenY) }))
        .find(point => point.x > Math.max(rect.left, 0) + 20 && point.x < Math.min(rect.right, innerWidth) - 20 && point.y > Math.max(rect.top, 0) + 20 && point.y < Math.min(rect.bottom, innerHeight) - 20);
    });
    assert.ok(target, '视角中应有可悬停的星球');
    await page.mouse.move(target.x, target.y);
    await page.waitForFunction(() => Boolean(document.querySelector('.universe-scene')?.dataset.activeId));
    await assertLabelsClear(await scene.getAttribute('data-active-id'));
    await page.mouse.move(2, 2);
  }
  await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
  await page.getByLabel('筛选星球状态').selectOption('1'); await ready();
  assert.equal(await page.locator('.universe-node-list button').count(), 2);
  await page.getByLabel('筛选星球状态').selectOption('all'); await ready();
  await page.getByLabel('搜索宇宙知识点').fill('missing');
  await page.getByRole('heading', { name: '没有找到这颗星球' }).waitFor();
  await page.getByRole('button', { name: '清除筛选' }).click(); await ready();

  // 系统减少动态效果时直接得到稳定力导向结果，重新布局仍可用。
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '重新布局', exact: true }).click(); await settled();
  assert.equal(await page.getByRole('button', { name: '暂停布局' }).isDisabled(), true);
  assert.equal(await page.getByRole('switch', { name: '自动旋转' }).isDisabled(), true);
  await page.getByRole('button', { name: '全屏探索' }).click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.universe-scene canvas').getBoundingClientRect();
    const viewport = document.querySelector('.universe-viewport').getBoundingClientRect();
    return Math.abs(canvas.width - viewport.width) < 1 && Math.abs(canvas.height - viewport.height) < 1;
  });
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.waitForFunction(() => !document.fullscreenElement);
  for (const [width, height] of [[1920, 1080], [1024, 900], [768, 1024], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height }); await ready();
    await page.getByRole('button', { name: '重置视角', exact: true }).last().click();
    await page.mouse.move(2, 2);
    await noOverflow(); await assertLabelsClear(); await capture(`force-universe-${width}`);
    const nav = await page.getByRole('navigation', { name: '主导航' }).boundingBox();
    if (width < 850) for (const link of await page.getByRole('navigation', { name: '主导航' }).getByRole('link').all()) {
      const item = await link.boundingBox(); assert.ok(item.x >= nav.x && item.x + item.width <= nav.x + nav.width + 1);
    }
  }
  // 无鼠标的手机仍可点按获得名称；用真正的触摸事件验证。
  await scene.scrollIntoViewIfNeeded();
  const touchPoint = await nodePoint(fixture.nodes[0].id);
  await page.touchscreen.tap(touchPoint.x, touchPoint.y);
  await page.getByRole('region', { name: '选中星球摘要' }).waitFor();
  await page.waitForFunction(id => [...document.querySelectorAll('.universe-node-label')].some(label => label.dataset.nodeId === id && label.style.display !== 'none'), fixture.nodes[0].id, { timeout: 3000 });
  await assertLabelsClear(fixture.nodes[0].id);
  await capture('force-universe-touch-label', false);
  await page.getByRole('button', { name: '关闭星球浮层' }).click();
  await page.waitForFunction(() => !document.querySelector('.u-selection-overlay'));
  await page.waitForFunction(() => [...document.querySelectorAll('.universe-node-label')].every(label => label.style.display === 'none'));
  await assertLabelsClear();
  responseMode = 'long-titles'; await page.getByRole('button', { name: '刷新图谱' }).click(); await ready(); await settled();
  await scene.scrollIntoViewIfNeeded();
  const longTitlePoint = await nodePoint(fixture.nodes[0].id);
  await page.mouse.move(longTitlePoint.x, longTitlePoint.y);
  await page.waitForFunction(id => document.querySelector('.universe-scene')?.dataset.activeId === id, fixture.nodes[0].id);
  await assertLabelsClear(fixture.nodes[0].id); await capture('force-universe-long-labels-mobile', false);
  responseMode = 'failed'; await page.getByRole('button', { name: '刷新图谱' }).click();
  await page.getByRole('alert').waitFor(); await capture('force-universe-error');
  responseMode = 'single'; await page.getByRole('button', { name: '重新加载' }).click(); await ready(); await settled();
  assert.equal(await page.locator('.universe-node-label').count(), 1); await capture('force-universe-single');
  responseMode = 'empty'; await page.getByRole('button', { name: '刷新图谱' }).click();
  await page.getByRole('heading', { name: '点亮你的第一颗星球' }).waitFor(); await capture('force-universe-empty');
  await page.getByRole('button', { name: '先探索课程示例' }).click(); await ready(); await settled();
  assert.equal(await page.locator('.universe-node-list button').count(), 9);
  assert.ok((await page.locator('.u-demo-banner').innerText()).includes('不会保存'));
  await page.locator('.u-node-item').first().click();
  assert.equal(await page.locator('.u-selection-overlay a').count(), 0, '示例不能进入真实笔记');
  await page.getByRole('button', { name: '返回我的星图' }).click();
  await page.getByRole('heading', { name: '点亮你的第一颗星球' }).waitFor();
  responseMode = 'unsafe'; await page.getByRole('button', { name: '刷新图谱' }).click(); await ready();
  await page.locator('.u-node-item').click();
  assert.equal(await page.locator('.u-selection-overlay img, .u-selection-overlay script, .u-active-profile img, .u-active-profile script').count(), 0);
  assert.equal(await page.evaluate(() => Boolean(window.UNSAFE)), false);
  await page.evaluate(() => document.querySelector('.universe-scene canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.getByRole('heading', { name: '继续探索，换一种方式' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '重新布局', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: '重新开启 3D' }).click(); await ready();
  assert.equal(await scene.locator('canvas').count(), 1);
  assert.equal(await page.locator('.universe-webgl-error').count(), 0);
  responseMode = 'normal';
  await page.getByRole('link', { name: '回看第十三课基础场景' }).click(); await ready();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.forceDimensions === '');
  assert.equal(await scene.getAttribute('data-force-dimensions'), '', '基础场景继续保留静态布局');
  await page.getByRole('link', { name: '知识宇宙', exact: true }).click(); await ready();
  await page.waitForFunction(() => document.querySelector('.universe-scene')?.dataset.forceDimensions === '3');
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) { return type.startsWith('webgl') ? null : original.call(this, type, ...args); };
  });
  await page.reload(); await page.getByRole('heading', { name: '继续探索，换一种方式' }).waitFor();
  await page.locator('.u-node-item').first().click();
  await page.locator('.u-active-profile').getByRole('link', { name: '打开知识笔记' }).waitFor();
  await capture('force-universe-no-webgl');
  responseMode = 'expired'; await page.getByRole('button', { name: '刷新图谱' }).click(); await page.waitForURL('**/login');
  assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
  await page.goto(`${base}/knowledge-universe`); await page.waitForURL('**/login');
  assert.equal(mutationRequests, 0); assert.ok(graphRequests >= 6); assert.deepEqual(errors, []);
  assert.equal(consoleErrors.some(message => /THREE.WebGLProgram|Shader Error|TypeError|ReferenceError/.test(message)), false);
  console.log('第十四课浏览器验收通过：真实三维力模拟、移动端点同步、暂停/继续/收敛/重新布局、筛选与质量保留布局、Raycaster/重复点击/取消/键盘/摘要浮层、笔记入口、拖拽、显示开关、减少动态效果、全屏、1920/1440/1024/768/390/320px、空图/孤立节点/错误重试、示例隔离、文本安全、WebGL 恢复与降级、原第十三课入口、JWT 保护；无数据库写入。');
} finally {
  await browser?.close();
  if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close();
}
