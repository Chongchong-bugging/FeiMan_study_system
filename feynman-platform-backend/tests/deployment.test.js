const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = require('../index');

test('第十五课健康状态、API 404 和生产 SPA 路由', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 503); assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await health.json(), { service: 'feynman-platform-15th', database: 'unavailable' });
  for (const route of ['/api', '/api/missing', '/assets/missing.js']) {
    const response = await fetch(`${origin}${route}`);
    assert.equal(response.status, 404); assert.match(response.headers.get('content-type'), /json/);
  }
  if (fs.existsSync(path.resolve(__dirname, '../../feynman-platform-frontend/dist/index.html'))) {
    const page = await fetch(`${origin}/login`);
    assert.equal(page.status, 200); assert.match(await page.text(), /<div id="root">/);
    const manifest = await fetch(`${origin}/manifest.webmanifest`);
    assert.equal(manifest.status, 200); assert.equal((await manifest.json()).name, '费曼学习平台');
  }
});
